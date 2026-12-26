import { isDashboardSection } from '@/lib/ui/resume-section';

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== chrome.runtime.id || message?.type !== 'OPEN_DASHBOARD') return;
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
