// Tab Vault Background Service Worker
importScripts('../utils/storage.js');

chrome.runtime.onInstalled.addListener(() => {
  console.log('Tab Vault extension installed cleanly.');
});

// Helper function to stash open window tabs
async function stashWindow(windowId, customTitle, customTags) {
  const settings = await CapsuleStorage.getSettings();
  
  let targetWinId = windowId;
  if (!targetWinId) {
    const lastFocusedWin = await chrome.windows.getLastFocused();
    targetWinId = lastFocusedWin ? lastFocusedWin.id : null;
  }

  if (!targetWinId) {
    return { success: false, error: 'Could not determine active window.' };
  }

  const tabs = await chrome.tabs.query({ windowId: targetWinId });
  
  const filteredTabs = tabs.filter(t => {
    if (!t.url || t.url.startsWith('chrome://') || t.url.startsWith('chrome-extension://') || t.url.startsWith('about:')) return false;
    if (t.pinned && !settings.includePinnedTabs) return false;
    return true;
  });

  if (filteredTabs.length === 0) {
    return { success: false, error: 'No valid web pages found to vault in current window.' };
  }

  const title = customTitle || `Workspace (${filteredTabs.length} Tabs)`;
  const savedCapsule = await CapsuleStorage.saveCapsule({
    title,
    tabs: filteredTabs,
    tags: customTags || ['Workspace']
  });

  if (settings.autoCloseOnSave) {
    const tabIdsToClose = filteredTabs.map(t => t.id);
    await chrome.tabs.create({ windowId: targetWinId, active: true });
    await chrome.tabs.remove(tabIdsToClose);
  }

  return { success: true, capsule: savedCapsule };
}

// Global Keyboard Command Listener
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'stash_active_window') {
    try {
      const result = await stashWindow(null, null, ['QuickStash', 'Shortcut']);
      console.log('Keyboard shortcut stash result:', result);
    } catch (err) {
      console.error('Failed to stash window via command:', err);
    }
  }
});

// Listener for messages from Popup and Side Panel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (message.type === 'SNAPSHOT_WINDOW') {
        const result = await stashWindow(message.windowId, message.title, message.tags);
        sendResponse(result);

      } else if (message.type === 'RESTORE_CAPSULE_WINDOW') {
        const { capsuleId } = message;
        const rawCapsules = await CapsuleStorage.getCapsules();
        const capsules = Array.isArray(rawCapsules) ? rawCapsules : [];
        const target = capsules.find(c => c && typeof c === 'object' && c.id === capsuleId);

        if (!target || !Array.isArray(target.tabs) || target.tabs.length === 0) {
          sendResponse({ success: false, error: 'Vault not found or empty.' });
          return;
        }

        const validUrls = target.tabs
          .filter(t => t && typeof t === 'object' && typeof t.url === 'string')
          .map(t => t.url)
          .filter(u => u.startsWith('http://') || u.startsWith('https://'));

        if (validUrls.length === 0) {
          sendResponse({ success: false, error: 'No valid web URLs in this vault.' });
          return;
        }

        try {
          // Attempt opening in a clean new window
          const newWin = await chrome.windows.create({ url: validUrls, focused: true });
          sendResponse({ success: true, windowId: newWin.id });
        } catch (winErr) {
          console.warn('chrome.windows.create failed, falling back to tabs.create:', winErr);
          // Fallback: create tabs in current focused window
          const lastFocusedWin = await chrome.windows.getLastFocused();
          for (const url of validUrls) {
            await chrome.tabs.create({ url, windowId: lastFocusedWin ? lastFocusedWin.id : undefined });
          }
          sendResponse({ success: true });
        }

      } else if (message.type === 'OPEN_SIDE_PANEL') {
        let winId = message.windowId;
        if (!winId) {
          const lastWin = await chrome.windows.getLastFocused();
          winId = lastWin ? lastWin.id : undefined;
        }

        if (winId) {
          await chrome.sidePanel.open({ windowId: winId });
          sendResponse({ success: true });
        } else {
          sendResponse({ success: false, error: 'Window ID not available.' });
        }
      }
    } catch (err) {
      console.error('Service worker error:', err);
      sendResponse({ success: false, error: err.message });
    }
  })();
  return true; // Keep async channel open
});
