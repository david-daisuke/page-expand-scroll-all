const BADGE_CLEAR_DELAY_MS = 2000;
const clearTimers = new Map();

/**
 * Set badge text and colors for a specific tab, optionally clearing after a delay.
 */
async function setBadge(tabId, text, backgroundColor, autoClearMs = 0) {
  if (clearTimers.has(tabId)) {
    clearTimeout(clearTimers.get(tabId));
    clearTimers.delete(tabId);
  }

  try {
    await chrome.action.setBadgeText({ tabId, text });
    if (backgroundColor) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color: backgroundColor });
    }
    if (chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ tabId, color: '#FFFFFF' });
    }
  } catch {
    return;
  }

  if (autoClearMs > 0) {
    const timer = setTimeout(async () => {
      clearTimers.delete(tabId);
      try {
        await chrome.action.setBadgeText({ tabId, text: '' });
      } catch {
        // Tab may have been closed; ignore.
      }
    }, autoClearMs);
    clearTimers.set(tabId, timer);
  }
}

async function runOnTab(tabId, mode = 'toggle') {
  await setBadge(tabId, 'RUN', '#2563EB');

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (requestedMode) => {
        window.__pageExpandScrollAllMode = requestedMode;
      },
      args: [mode]
    });

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js']
    });
  } catch {
    // Restricted pages (e.g. chrome://, Chrome Web Store) cannot be scripted.
    await setBadge(tabId, 'ERR', '#DC2626', BADGE_CLEAR_DELAY_MS);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'expand-all',
      title: '全展開＆スクロールを実行',
      contexts: ['action']
    });
    chrome.contextMenus.create({
      id: 'restore-all',
      title: '元の状態に戻す（折りたたむ）',
      contexts: ['action']
    });
  });
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || typeof tab.id !== 'number') {
    return;
  }
  await runOnTab(tab.id, 'toggle');
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || typeof tab.id !== 'number') {
    return;
  }
  if (info.menuItemId === 'expand-all') {
    await runOnTab(tab.id, 'expand');
  } else if (info.menuItemId === 'restore-all') {
    await runOnTab(tab.id, 'restore');
  }
});

chrome.runtime.onMessage.addListener((message, sender) => {
  const tabId = sender?.tab?.id;
  if (typeof tabId !== 'number' || !message) {
    return;
  }

  if (message.type === 'PAGE_EXPAND_COMPLETE') {
    if (message.action === 'restore') {
      setBadge(tabId, 'UNDO', '#7C3AED', BADGE_CLEAR_DELAY_MS);
    } else if (message.action === 'nothing-to-restore') {
      setBadge(tabId, 'NONE', '#64748B', 1500);
    } else if (message.aborted) {
      setBadge(tabId, 'STOP', '#D97706', BADGE_CLEAR_DELAY_MS);
    } else {
      setBadge(tabId, 'OK', '#16A34A', BADGE_CLEAR_DELAY_MS);
    }
  }
});
