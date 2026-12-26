export const TRANSFER_PREFIX = '#import/';
const READY = 'ready';
const RECEIVED = 'received';

export async function openDocumentReview(file: File) {
  const key = crypto.randomUUID();
  const channel = new BroadcastChannel(key);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const received = new Promise<boolean>((resolve) => {
      channel.onmessage = ({ data }) => {
        if (data === READY) channel.postMessage(file);
        if (data === RECEIVED) resolve(true);
      };
      timer = setTimeout(() => resolve(false), 15000);
    });
    const tab = await chrome.tabs.create({
      active: false,
      url: chrome.runtime.getURL('/dashboard.html') + TRANSFER_PREFIX + key,
    });
    const transferred = await received;
    if (tab.id !== undefined) {
      await chrome.tabs.update(tab.id, transferred ? { active: true } : {
        active: true, url: chrome.runtime.getURL('/dashboard.html#import'),
      });
    }
  } finally {
    clearTimeout(timer);
    channel.close();
  }
}

export function receiveDocument(key: string, onFile: (file: File) => void) {
  const channel = new BroadcastChannel(key);
  const close = () => {
    clearTimeout(timer);
    channel.close();
  };
  const timer = setTimeout(close, 15000);
  channel.onmessage = ({ data }) => {
    if (!(data instanceof File)) return;
    onFile(data);
    channel.postMessage(RECEIVED);
    close();
  };
  channel.postMessage(READY);
  return close;
}
