import { includesWhatsNew, WHATS_NEW_VERSION } from '../../lib/whats-new.js';
import { presentUnreadAnnouncement } from './action-presentation.js';

const KEY = `navigraph_whats_new_${WHATS_NEW_VERSION}`;
const available = includesWhatsNew(chrome.runtime.getManifest().version);
type AnnouncementState = 'unread' | 'read';
let storageOperation = Promise.resolve();

// Startup, the update event and confirmation share the same local state.
function updateState(change: (state: AnnouncementState | undefined) => AnnouncementState | undefined): Promise<void> {
  const operation = storageOperation.then(async () => {
    const value = (await chrome.storage.local.get(KEY))[KEY];
    const current = value === 'unread' || value === 'read' ? value : undefined;
    const next = change(current);
    if (next !== current) await chrome.storage.local.set({ [KEY]: next });
    presentUnreadAnnouncement(next === 'unread');
  });
  storageOperation = operation.catch(() => {});
  return operation;
}

export function restoreAnnouncement(): void {
  if (available) {
    void updateState(state => state).catch(error => console.error('Unable to restore the update announcement', error));
  } else presentUnreadAnnouncement(false);
}

export function announceExtensionUpdate(previousVersion?: string): void {
  if (!available || !previousVersion || includesWhatsNew(previousVersion)) return;
  void updateState(state => state ?? 'unread').catch(error => console.error('Unable to save the update announcement', error));
}

export async function acknowledgeAnnouncement(): Promise<void> {
  if (available) await updateState(() => 'read');
}
