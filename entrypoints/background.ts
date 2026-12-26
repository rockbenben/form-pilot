import { isDashboardSection } from '@/lib/ui/resume-section';
import { registerFillSessions } from '@/lib/storage/fill-session';

export default defineBackground(() => {
  registerFillSessions();
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === 'OPEN_FILL_PREVIEW' && sender.tab?.active) {
      chrome.action.openPopup({ windowId: sender.tab.windowId })
        .then(() => respond({ ok: true }), () => respond({ ok: false }));
      return true;
    }
    if (message?.type !== 'OPEN_DASHBOARD') return;
    if (!isDashboardSection(message.section)) return;
    const url = chrome.runtime.getURL('/dashboard.html') + '#' + message.section;
    chrome.tabs.create({ url }).catch(() => {});
  });

  chrome.commands?.onCommand.addListener(async (command) => {
    if (command !== 'toggle-toolbar') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null) return;
    chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_TOOLBAR' }).catch(() => {});
  });
});
