import { GRAPH_PAGE, OCEAN_PAGE } from '../../lib/graph/location.js';
import { Logger } from '../../lib/utils/logger.js';
import { _, _Error } from '../../lib/utils/i18n.js';
import { announceExtensionUpdate, restoreAnnouncement } from './whats-new.js';

const logger = new Logger('EventListeners');

/**
 * 设置扩展事件监听器
 */
export function setupEventListeners(): void {
  // 处理扩展安装或更新
  chrome.runtime.onInstalled.addListener((details) => {
    handleExtensionInstalled(details);
  });
  chrome.runtime.onStartup.addListener(restoreAnnouncement);
  
  // 处理扩展图标点击事件
  chrome.action.onClicked.addListener(() => {
    logger.log(_('icon_clicked', 'BrowseChart 扩展图标被点击'));
    void openNavigraph().catch(error => {
      logger.error(_('open_tab_failed', '打开 BrowseChart 页面失败'), error instanceof Error ? error.message : String(error));
    });
  });
  restoreAnnouncement();
}

/**
 * 处理扩展安装或更新事件
 */
function handleExtensionInstalled(details: chrome.runtime.InstalledDetails): void {
  if (details.reason === 'install') {
    logger.log(_('extension_installed', 'BrowseChart 扩展首次安装'));
    
    // 显示欢迎页面或教程
    chrome.tabs.create({
      url: chrome.runtime.getURL(GRAPH_PAGE),
      active: true
    });
  } else if (details.reason === 'update') {
    logger.log(_('extension_updated', 'BrowseChart 扩展已更新到版本 {0}'), chrome.runtime.getManifest().version);
    announceExtensionUpdate(details.previousVersion);
  }
}

export async function openNavigraph(): Promise<void> {
  const tabs = await chrome.tabs.query({});
  const indexUrl = chrome.runtime.getURL(GRAPH_PAGE);
  const oceanUrl = chrome.runtime.getURL(OCEAN_PAGE);
  const existingTab = tabs.find(tab => {
    const page = tab.url?.split(/[?#]/, 1)[0];
    return page === indexUrl || page === oceanUrl;
  });

  if (existingTab?.id) {
    logger.log(_('tab_exists', 'BrowseChart 页面已打开，切换到该标签页'));
    await chrome.tabs.update(existingTab.id, { active: true });
    if (existingTab.windowId) {
      await chrome.windows.update(existingTab.windowId, { focused: true });
    }
  } else {
    logger.log(_('create_new_tab', '新建 BrowseChart 页面'));
    await chrome.tabs.create({ url: indexUrl });
  }
}
