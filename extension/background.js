// Service worker. It is the only part that talks to the Chess Coach app, which listens on this computer only.
const APP = 'http://127.0.0.1:8765';
const HEADERS = { 'Content-Type': 'application/json', 'X-ChessCoach': '1' };

async function call(path, body) {
  try {
    const res = await fetch(APP + path, body ? { method: 'POST', headers: HEADERS, body: JSON.stringify(body) } : { headers: { 'X-ChessCoach': '1' } });
    const data = await res.json().catch(() => ({}));
    return { httpStatus: res.status, ...data };
  } catch {
    return { error: 'app_not_running' };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg?.type === 'hello') return sendResponse(await call('/api/extension/hello'));
    if (msg?.type === 'review') {
      const r = await call('/api/extension/review', { url: msg.url });
      if (r.status === 'ok' && msg.open !== false) await chrome.tabs.create({ url: r.reviewUrl });
      return sendResponse(r);
    }
    sendResponse({ error: 'unknown_message' });
  })();
  return true; // answer asynchronously
});
