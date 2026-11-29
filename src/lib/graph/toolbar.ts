import type { CalendarSessionSelector } from './CalendarSessionSelector.js';
import { _ } from '../utils/i18n.js';
import { OPEN_OPTIONS_PARAM, OPTIONS_ENTRY_PAGE } from './location.js';

export const graphDateFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

export function formatGraphDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(minutes / 60);
  if (!hours) return _('content_duration_minutes', '{0} 分钟', String(minutes));
  return minutes % 60
    ? _('calendar_duration_hours_minutes', '{0}小时 {1}分钟', String(hours), String(minutes % 60))
    : _('content_duration_hours', '{0} 小时', String(hours));
}

export function setGraphPanelOpen(panel: HTMLElement, trigger: HTMLElement, open: boolean): void {
  const restoreFocus = !open && panel.contains(document.activeElement);
  panel.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
  if (restoreFocus) trigger.focus({ preventScroll: true });
}

export function setupGraphCalendar(selector: CalendarSessionSelector, today: () => void, onOpen: () => void): () => void {
  const panel = document.getElementById('graph-calendar')!;
  const trigger = document.getElementById('graph-date-toggle')!;
  const close = () => {
    setGraphPanelOpen(panel, trigger, false);
    selector.hideSessionList();
  };
  selector.initialize(close);
  trigger.addEventListener('click', () => {
    if (!panel.hidden) close();
    else {
      onOpen();
      setGraphPanelOpen(panel, trigger, true);
    }
  });
  document.getElementById('graph-today')!.addEventListener('click', () => {
    close();
    today();
  });
  document.addEventListener('click', event => {
    const target = event.target as Node;
    if (!panel.hidden && !panel.contains(target) && !trigger.contains(target)) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) close();
  });
  return close;
}

export function setupGraphOptions(): void {
  const button = document.getElementById('graph-options')!;
  button.setAttribute('aria-haspopup', 'dialog');
  const dialog = document.createElement('dialog');
  dialog.className = 'graph-options-dialog';
  dialog.setAttribute('aria-labelledby', 'graph-options-title');
  dialog.innerHTML = `
    <form method="dialog" class="graph-options-heading">
      <h2 id="graph-options-title"></h2>
      <button class="graph-button" type="submit" autofocus></button>
    </form>
    <iframe></iframe>
  `;
  const title = _('graph_toolbar_options', '选项');
  dialog.querySelector('h2')!.textContent = title;
  dialog.querySelector('button')!.textContent = _('content_close', '关闭');
  const frame = dialog.querySelector('iframe')!;
  frame.title = title;
  frame.addEventListener('load', () => {
    // Escape in the settings document does not reach the enclosing dialog.
    frame.contentDocument?.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
        event.preventDefault();
        dialog.close();
      }
    });
  });
  frame.src = chrome.runtime.getURL('options/index.html?embedded=1');

  const showOptions = () => {
    if (dialog.open) return;
    if (!dialog.isConnected) document.body.append(dialog);
    button.focus({ preventScroll: true });
    dialog.showModal();
  };
  button.addEventListener('click', showOptions);

  const entryUrl = chrome.runtime.getURL(OPTIONS_ENTRY_PAGE);
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.action !== 'openGraphOptions' || sender.url !== entryUrl) return;
    showOptions();
    respond(true);
  });

  const url = new URL(location.href);
  if (url.searchParams.get(OPEN_OPTIONS_PARAM) === '1') {
    url.searchParams.delete(OPEN_OPTIONS_PARAM);
    history.replaceState(history.state, '', url);
    showOptions();
  }
}
