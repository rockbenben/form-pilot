// entrypoints/background.ts
// Only handles browser commands that require the Service Worker API.
// All extension views and content scripts access chrome.storage.local directly.
export default defineBackground(() => {
  chrome.commands?.onCommand.addListener(async (command) => {
    if (command !== 'toggle-toolbar') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null) return;
    chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_TOOLBAR' }).catch(() => {});
  });
});
