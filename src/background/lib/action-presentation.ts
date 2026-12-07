import { _ } from '../../lib/utils/i18n.js';
import { WHATS_NEW_POPUP } from '../../lib/whats-new.js';
import type { RecordingHealth } from '../../types/recording-health.js';

const manifestIcons = (chrome.runtime.getManifest() as chrome.runtime.ManifestV3).action!.default_icon!;
const originalIcon = Object.fromEntries(Object.entries(manifestIcons).map(([size, path]) => [size, chrome.runtime.getURL(path)]));
const channels = new Map<string, { running: boolean; pending?: () => Promise<void> }>();
let phase: RecordingHealth['phase'] | undefined;
let unread: boolean | undefined;
let showingAnnouncement: boolean | undefined;

// Each Chrome action API keeps one in-flight call and the latest pending update.
function setAction(key: string, operation: () => Promise<void>): void {
  let channel = channels.get(key);
  if (!channel) {
    channel = { running: false };
    channels.set(key, channel);
  }
  channel.pending = operation;
  const drain = () => {
    if (channel.running || !channel.pending) return;
    const next = channel.pending;
    channel.pending = undefined;
    channel.running = true;
    void Promise.resolve().then(next).catch(error => console.error('Unable to update the toolbar', key, error)).finally(() => {
      channel.running = false;
      drain();
    });
  };
  drain();
}

async function setAnnouncementIcon(): Promise<void> {
  const images = await Promise.all(Object.entries(originalIcon).map(async ([size, path]) => {
    const bitmap = await createImageBitmap(await (await fetch(path)).blob());
    const width = bitmap.width;
    const canvas = new OffscreenCanvas(width, bitmap.height);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    ctx.beginPath();
    ctx.arc(width * .80, width * .80, width * .16, 0, 2 * Math.PI);
    ctx.fillStyle = '#ffd16a';
    ctx.fill();
    ctx.lineWidth = width * .065;
    ctx.strokeStyle = '#553915';
    ctx.stroke();
    return [size, ctx.getImageData(0, 0, canvas.width, canvas.height)] as const;
  }));
  await chrome.action.setIcon({ imageData: Object.fromEntries(images) });
}

function presentAction(): void {
  if (!phase) return;
  const warning = phase === 'error' || phase === 'unknown';
  const announcement = unread === true && !warning;
  const title = phase === 'error' ? _('recording_health_error', '记录异常：部分浏览记录可能未保存。')
    : phase === 'unknown' ? _('recording_health_unknown', '暂时无法确认记录状态。')
      : announcement ? _('whats_new_action_title', 'BrowseChart · 有重要更新')
        : phase === 'recovered' ? _('recording_health_recovered', '后续记录已保存；此前可能漏记的记录不会自动补回。') : 'BrowseChart';
  setAction('badge', () => chrome.action.setBadgeText({ text: warning ? '!' : '' }));
  setAction('color', () => chrome.action.setBadgeBackgroundColor({ color: '#b42318' }));
  if (warning || unread !== undefined) setAction('title', () => chrome.action.setTitle({ title }));

  if ((!warning && unread === undefined) || showingAnnouncement === announcement) return;
  showingAnnouncement = announcement;
  setAction('icon', () => announcement ? setAnnouncementIcon() : chrome.action.setIcon({ path: originalIcon }));
  setAction('popup', () => chrome.action.setPopup({ popup: announcement ? WHATS_NEW_POPUP : '' }));
}

export function presentRecordingHealth(next: RecordingHealth['phase']): void {
  phase = next;
  presentAction();
}

export function presentUnreadAnnouncement(next: boolean): void {
  unread = next;
  presentAction();
}
