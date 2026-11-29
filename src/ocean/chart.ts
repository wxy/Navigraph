import { _ } from '../lib/utils/i18n.js';
import type { OceanArt } from './art.js';
import { boatDesign, drawBoat } from './boats.js';
import { placeIslands, type Berth } from './coast.js';
import { coursePosition, Waterways, type Course, type Point } from './course.js';
import type { Arrival, Dock, Island, Ship } from './history.js';
import { easeTravel, type ShipPosition, type TimedArrival } from './replay.js';
import { drawSeaLife, placeSeaLife } from './sea-life.js';
import { ShallowWater } from './shallows.js';
import { createWakeBrushes, drawWake } from './wake.js';

interface LabelBox extends Point { width: number; height: number }
type Pose = Point & { angle: number };
const CAST_OFF_DISTANCE = 10;

function makePier({ shore, water, angle }: Berth, main: boolean): HTMLElement {
  const width = Math.hypot(water.x - shore.x, water.y - shore.y) + 2;
  const height = Math.min(main ? 11 : 7, width * .62 + 2);
  const sprite = (main ? 0 : 2) + Number(angle > Math.PI);
  const pier = document.createElement('div');
  pier.className = 'ocean-pier';
  pier.style.left = `${shore.x - 1}px`;
  pier.style.top = `${shore.y - height / 2}px`;
  pier.style.width = `${width}px`;
  pier.style.height = `${height}px`;
  pier.style.transform = `rotate(${angle}rad)`;
  pier.style.backgroundPosition = `${sprite % 2 * 100}% ${Math.floor(sprite / 2) * 100}%`;
  if (!main) pier.style.opacity = '.8';
  return pier;
}

function shortestTurn(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function addClock(
  ctx: CanvasRenderingContext2D, point: Point, text: string, gap: number, occupied: LabelBox[], width: number, height: number,
): LabelBox {
  const w = ctx.measureText(text).width + 8;
  const h = 14;
  const candidates = [
    { x: point.x + gap, y: point.y - 13 }, { x: point.x - w - gap, y: point.y - 13 },
    { x: point.x - w / 2, y: point.y - 23 }, { x: point.x - w / 2, y: point.y + 9 },
  ];
  const position = candidates.find(({ x, y }) => x >= 3 && y >= 3 && x + w <= width - 3 && y + h <= height - 3
    && occupied.every(box => x + w < box.x || x > box.x + box.width || y + h < box.y || y > box.y + box.height))
    ?? { x: Math.max(3, Math.min(width - w - 3, candidates[0].x)), y: Math.max(3, Math.min(height - h - 3, candidates[0].y)) };
  const box = { ...position, width: w, height: h };
  occupied.push(box);
  ctx.fillStyle = '#071c29df';
  ctx.beginPath();
  ctx.roundRect(position.x, position.y, w, h, 3);
  ctx.fill();
  ctx.fillStyle = '#e5f1ee';
  ctx.fillText(text, position.x + 4, position.y + 10);
  return box;
}

export class OceanChart {
  private berths = new Map<Dock, Berth>();
  private courses = new Map<string, Course | null>();
  private waterways?: Waterways;
  private seaLife: ReturnType<typeof placeSeaLife>['details'] = [];
  private seaSeed = Math.floor(Math.random() * 2 ** 32);
  private wakeBrushes?: HTMLCanvasElement[];
  private shallows: ShallowWater;
  private islandElements = new Map<Island, { button: HTMLButtonElement; shallow: HTMLImageElement; piers: HTMLElement }>();
  private shipTargets = new Map<Ship, { button: HTMLButtonElement; clockTarget: HTMLElement; arrival: Arrival }>();
  private clocks = new Map<Ship, { second: number; label: string }>();
  private islands: Island[] = [];
  private land: ReturnType<typeof placeIslands> = [];
  private visibleIslands?: Map<Island, number>;
  private selectedIsland?: Island;
  private selectedShip?: Ship;
  private fleet: ShipPosition[] = [];
  private trails: TimedArrival[] = [];
  private time = 0;
  private seaTime = 0;
  private width = 0;
  private height = 0;

  constructor(
    private map: HTMLElement,
    private islandLayer: HTMLElement,
    private shallowLayer: HTMLElement,
    private waterLayer: HTMLCanvasElement,
    private pierLayer: HTMLElement,
    private shipLayer: HTMLCanvasElement,
    private shipTargetLayer: HTMLElement,
    private art: OceanArt,
    private clockFormat: Intl.DateTimeFormat,
    seePort: (island: Island) => void,
    private seeVisit: (arrival: Arrival) => void,
  ) {
    this.shallows = new ShallowWater(art);
    this.islandLayer.addEventListener('click', event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.island');
      if (button) seePort(this.islands[Number(button.dataset.index)]);
    });
    new ResizeObserver(() => this.layout()).observe(map);
  }

  setHistory(islands: Island[], keepLayout = false): void {
    this.islands = islands;
    this.selectedIsland = undefined;
    this.selectedShip = undefined;
    this.visibleIslands = undefined;
    this.fleet = [];
    this.trails = [];
    this.time = this.seaTime = 0;
    this.clocks.clear();
    this.islandElements.clear();
    const islandsFragment = document.createDocumentFragment();
    const shallowsFragment = document.createDocumentFragment();
    const piersFragment = document.createDocumentFragment();
    islands.forEach((island, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'island';
      button.dataset.index = String(index);
      const title = island.name === island.site ? island.site : `${island.name} · ${island.site}`;
      button.setAttribute('aria-label', title);
      button.setAttribute('aria-pressed', 'false');
      button.title = title;
      const art = document.createElement('span');
      art.className = 'island-art';
      const town = document.createElement('span');
      town.className = 'island-town';
      const label = document.createElement('span');
      label.className = 'island-label';
      const name = document.createElement('span');
      name.className = 'island-name';
      name.textContent = island.name;
      label.append(name);
      if (island.name !== island.site) {
        const domain = document.createElement('span');
        domain.className = 'island-domain';
        domain.textContent = island.site;
        label.append(domain);
      }
      button.append(art, town, label);
      const shallow = document.createElement('img');
      shallow.className = 'ocean-shallow-patch';
      shallow.alt = '';
      const piers = document.createElement('div');
      piers.className = 'ocean-island-piers';
      this.islandElements.set(island, { button, shallow, piers });
      islandsFragment.append(button);
      shallowsFragment.append(shallow);
      piersFragment.append(piers);
    });
    this.islandLayer.replaceChildren(islandsFragment);
    this.shallowLayer.replaceChildren(shallowsFragment);
    this.pierLayer.replaceChildren(piersFragment);
    this.layout(keepLayout);
  }

  selectIsland(island?: Island): void {
    if (this.selectedIsland) this.islandElements.get(this.selectedIsland)?.button.setAttribute('aria-pressed', 'false');
    this.selectedIsland = island;
    if (island) this.islandElements.get(island)?.button.setAttribute('aria-pressed', 'true');
    if (this.visibleIslands) {
      this.applyIslandVisibility();
      this.drawShips();
    }
  }

  focusIsland(island: Island): void {
    this.islandElements.get(island)?.button.focus();
  }

  selectShip(ship?: Ship): void {
    if (this.selectedShip === ship) return;
    if (this.selectedShip) this.shipTargets.get(this.selectedShip)?.button.removeAttribute('aria-current');
    this.selectedShip = ship;
    if (ship) this.shipTargets.get(ship)?.button.setAttribute('aria-current', 'true');
    this.drawShips();
  }

  shipButton(ship?: Ship): HTMLButtonElement | undefined {
    return ship && this.shipTargets.get(ship)?.button;
  }

  showFleet(fleet: ShipPosition[], trails: TimedArrival[], time: number, animate: boolean, visibleIslands?: Map<Island, number>): void {
    this.fleet = fleet;
    this.trails = trails;
    this.time = time;
    this.seaTime = animate ? time : 0;
    this.showIslands(visibleIslands);
    this.drawWater();
    this.drawShips();
  }

  private layout(keepLayout = false): void {
    const { clientWidth: width, clientHeight: height } = this.map;
    if (!width || !height) return;
    const previous = keepLayout && width === this.width && height === this.height ? this.land : undefined;
    this.width = width;
    this.height = height;
    const pixels = Math.min(devicePixelRatio, 2);
    for (const canvas of [this.waterLayer, this.shipLayer]) {
      canvas.width = Math.round(width * pixels);
      canvas.height = Math.round(height * pixels);
      canvas.getContext('2d')!.setTransform(pixels, 0, 0, pixels, 0, 0);
    }
    this.land = placeIslands(this.islands, width, height, previous);
    this.berths = new Map(this.land.flatMap(({ berths }) => [...berths]));
    this.courses.clear();
    for (const { island, obstacle, sprite, town, harbor, berths, continent, large, compact, labelWidth } of this.land) {
      const { center, size } = obstacle;
      const { button, shallow, piers } = this.islandElements.get(island)!;
      const style = button.style;
      style.left = center.x + 'px';
      style.top = center.y + 'px';
      style.setProperty('--island-size', size + 'px');
      style.setProperty('--label-width', labelWidth + 'px');
      const columns = large ? 2 : 3;
      const strip = 100 / (columns - 1);
      style.setProperty('--sprite-x', (sprite % columns) * strip + '%');
      style.setProperty('--sprite-y', Math.floor(sprite / columns) * strip + '%');
      style.setProperty('--town-size', town.size + 'px');
      style.setProperty('--town-x', town.point.x - center.x + size / 2 + 'px');
      style.setProperty('--town-y', town.point.y - center.y + size / 2 + 'px');
      style.setProperty('--town-sprite-x', (town.sprite % 2) * 100 + '%');
      style.setProperty('--town-sprite-y', Math.floor(town.sprite / 2) * 100 + '%');
      if (continent) {
        const margin = labelWidth / 2 + 6;
        const labelX = Math.max(margin, Math.min(width - margin, harbor.shore.x));
        const labelY = Math.max(16, harbor.shore.y - town.size * .59);
        style.setProperty('--coast-label-x', labelX - center.x + size / 2 + 'px');
        style.setProperty('--coast-label-y', labelY - center.y + size / 2 + 'px');
      }
      button.classList.toggle('major', large || continent);
      button.classList.toggle('continent', continent);
      button.classList.toggle('compact', compact);
      this.shallows.place(shallow, obstacle, sprite, large, continent);
      const docks = document.createDocumentFragment();
      for (const berth of berths.values()) {
        if (berth !== harbor) docks.append(makePier(berth, false));
      }
      docks.append(makePier(harbor, true));
      piers.replaceChildren(docks);
    }
    const islands = this.land.map(({ obstacle }) => obstacle);
    const { details, reefs } = placeSeaLife(new Waterways(islands, width, height), width, height, this.seaSeed);
    this.waterways = new Waterways([...islands, ...reefs], width, height);
    this.seaLife = details;
    this.applyIslandVisibility();
    this.drawWater();
    this.drawShips();
  }

  private islandOpacity(island: Island): number {
    if (!this.visibleIslands || island.scale !== 'small' || island === this.selectedIsland) return 1;
    return this.visibleIslands.get(island) ?? 0;
  }

  private showIslands(visible?: Map<Island, number>): void {
    const previous = this.visibleIslands;
    if (previous === visible || (previous && visible && previous.size === visible.size
      && [...visible].every(([island, opacity]) => opacity === previous.get(island)))) return;
    this.visibleIslands = visible;
    this.applyIslandVisibility();
  }

  private applyIslandVisibility(): void {
    for (const [island, { button, shallow, piers }] of this.islandElements) {
      const opacity = this.islandOpacity(island);
      const hidden = opacity === 0;
      if (button.hidden !== hidden) button.hidden = shallow.hidden = piers.hidden = hidden;
      if (!hidden) {
        const alpha = String(opacity);
        if (button.style.opacity !== alpha) button.style.opacity = shallow.style.opacity = piers.style.opacity = alpha;
      }
    }
  }

  private courseFor({ dock, ship, previous }: Arrival): Course | null {
    const from = previous!.dock;
    const key = from.id + ':' + dock.id + ':' + ship.number;
    if (this.courses.has(key)) return this.courses.get(key)!;
    const seed = ((Math.imul(from.id, 31) + dock.id) >>> 0) % 997;
    const origin = this.berths.get(from)!;
    const destination = this.berths.get(dock)!;
    const course = this.waterways!.course(
      { ...origin, water: origin.slips.get(ship)! },
      { ...destination, water: destination.slips.get(ship)! },
      seed,
    ) ?? null;
    if (this.courses.size >= 256) this.courses.delete(this.courses.keys().next().value!);
    this.courses.set(key, course);
    return course;
  }

  private drawWater(): void {
    const ctx = this.waterLayer.getContext('2d')!;
    ctx.clearRect(0, 0, this.width, this.height);
    drawSeaLife(ctx, this.art, this.seaLife, this.seaTime);
    for (const { arrival, start, end } of this.trails) {
      const course = this.courseFor(arrival);
      if (course) drawWake(ctx, this.wakeBrushes ??= createWakeBrushes(), course, start, end, this.time);
    }
  }

  private mooredPose(arrival: Arrival): Pose {
    const berth = this.berths.get(arrival.dock)!;
    const approach = arrival.previous ? arrival : arrival.mooredVia;
    const course = approach && this.courseFor(approach);
    const angle = course ? coursePosition(course, 1).angle : berth.angle;
    return { ...berth.slips.get(arrival.ship)!, angle };
  }

  private shipPose({ arrival, fraction }: ShipPosition): Pose {
    if (fraction === undefined) return this.mooredPose(arrival);
    const course = this.courseFor(arrival);
    if (!course) return this.mooredPose(arrival.previous!);
    const progress = easeTravel(fraction);
    const position = coursePosition(course, progress);
    const traveled = progress * course.length;
    const turnDistance = Math.min(CAST_OFF_DISTANCE, course.length * .4);
    if (traveled < turnDistance) {
      const { angle } = this.mooredPose(arrival.previous!);
      // Keep the turn direction consistent when departing opposite the moored heading.
      const forward = coursePosition(course, 0).angle;
      const turn = shortestTurn(forward - angle) + shortestTurn(position.angle - forward);
      position.angle = angle + turn * easeTravel(traveled / turnDistance);
    }
    return position;
  }

  private drawShips(): void {
    const ctx = this.shipLayer.getContext('2d')!;
    ctx.clearRect(0, 0, this.width, this.height);
    const scale = this.width < 600 ? .82 : 1;
    const ships = this.fleet.flatMap(position => {
      const { arrival, timestamp, parked, fraction } = position;
      const underway = fraction !== undefined;
      const opacity = underway ? 1 : position.opacity * this.islandOpacity(arrival.island);
      return opacity ? [{ position: this.shipPose(position), arrival, timestamp, underway, parked, opacity }] : [];
    });
    const priority = ({ underway, parked }: typeof ships[number]) => underway ? 2 : parked ? 0 : 1;
    for (const { position, arrival, parked, opacity } of ships) {
      const { ship } = arrival;
      ctx.globalAlpha = opacity * (parked ? .83 : 1);
      drawBoat(ctx, this.art.boats, position.x, position.y, position.angle, scale, boatDesign(ship.tabId, ship.generation));
    }
    ctx.font = '600 10px system-ui, sans-serif';
    const occupied: LabelBox[] = [];
    const visible = new Set<Ship>();
    for (const vessel of ships.sort((a, b) => priority(b) - priority(a))) {
      const { position, arrival, timestamp, parked, underway, opacity } = vessel;
      const { ship } = arrival;
      const second = Math.floor(timestamp / 1000);
      let clock = this.clocks.get(ship);
      if (clock?.second !== second) {
        clock = { second, label: this.clockFormat.format(timestamp) };
        this.clocks.set(ship, clock);
      }
      ctx.globalAlpha = opacity * (underway ? 1 : parked ? .61 : .76);
      const label = ship === this.selectedShip ? `${ship.name} · ${clock.label}` : clock.label;
      const clockBox = addClock(ctx, position, label, Math.max(12, 14 * scale), occupied, this.width, this.height);
      this.positionShipTarget(arrival, position, clockBox, priority(vessel));
      visible.add(ship);
    }
    ctx.globalAlpha = 1;
    for (const [ship, { button }] of this.shipTargets) {
      if (visible.has(ship)) continue;
      button.remove();
      this.shipTargets.delete(ship);
    }
  }

  private positionShipTarget(arrival: Arrival, position: Point, clockBox: LabelBox, priority: number): void {
    const { ship, island } = arrival;
    let target = this.shipTargets.get(ship);
    const changed = target?.arrival !== arrival;
    if (!target) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ocean-ship-target';
      button.title = ship.name;
      if (this.selectedShip === ship) button.setAttribute('aria-current', 'true');
      const clockTarget = document.createElement('span');
      clockTarget.className = 'ocean-ship-clock';
      clockTarget.style.height = `${clockBox.height}px`;
      button.append(clockTarget);
      const entry = { button, clockTarget, arrival };
      button.addEventListener('click', () => this.seeVisit(entry.arrival));
      this.shipTargetLayer.append(button);
      this.shipTargets.set(ship, entry);
      target = entry;
    }
    const { button, clockTarget } = target;
    if (changed) {
      target.arrival = arrival;
      button.setAttribute('aria-label', `${_('ocean_visit_details', '访问详情')} · ${ship.name} · ${island.name}`);
    }
    const x = Math.round(position.x);
    const y = Math.round(position.y);
    const transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    if (button.style.transform !== transform) button.style.transform = transform;
    const clockTransform = `translate(${Math.floor(clockBox.x) - x}px, ${Math.floor(clockBox.y) - y}px)`;
    if (clockTarget.style.transform !== clockTransform) clockTarget.style.transform = clockTransform;
    const clockWidth = `${Math.ceil(clockBox.width)}px`;
    if (clockTarget.style.width !== clockWidth) clockTarget.style.width = clockWidth;
    const layer = String(priority);
    if (button.style.zIndex !== layer) button.style.zIndex = layer;
  }
}
