import { getThemeManager } from '../content/utils/theme-manager.js';
import { sendToBackground } from '../lib/messaging/sender.js';
import { getSettingsService } from '../lib/settings/service.js';
import { I18n, _ } from '../lib/utils/i18n.js';
import { WHATS_NEW_VERSION } from '../lib/whats-new.js';

const popup = new URLSearchParams(location.search).has('popup');
document.documentElement.classList.toggle('popup', popup);
document.getElementById('whats-new-version')!.textContent = `BrowseChart ${WHATS_NEW_VERSION}`;

const button = document.querySelector<HTMLButtonElement>('#whats-new-continue')!;
const status = document.getElementById('whats-new-status')!;
button.addEventListener('click', async () => {
  button.disabled = true;
  status.textContent = '';
  try {
    await sendToBackground('acknowledgeWhatsNew');
    if (popup) window.close();
  } catch (error) {
    console.error('Unable to open BrowseChart from the update announcement', error);
    status.textContent = _('whats_new_continue_failed', '无法打开 BrowseChart，请重试。');
  } finally {
    button.disabled = false;
  }
});

async function initialize(): Promise<void> {
  const settings = getSettingsService();
  await settings.initialize();
  const locale = settings.getSetting('forcedLocale');
  document.documentElement.lang = (!locale || locale === 'system' ? chrome.i18n.getUILanguage() : locale).replace(/_/g, '-');
  await I18n.getInstance().setLocale(locale ?? null);
  await getThemeManager().initialize();
}

void initialize();
