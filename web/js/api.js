// Talking to the local server.
export class ApiError extends Error { constructor(msg, status, code) { super(msg); this.status = status; this.code = code; } }
async function call(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method, headers: { 'X-ChessCoach': '1', ...(body !== undefined && typeof body !== 'string' ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
  } catch { throw new ApiError('Lost contact with Chess Coach. Is the black window still open? Start the app again and refresh this page.', 0, 'offline'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || data.message || `Request failed (${res.status})`, res.status, data.code);
  return data;
}
export const api = {
  get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), patch: (u, b) => call('PATCH', u, b), del: (u, b) => call('DELETE', u, b),
  qs: (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== '' && v != null && v !== false) p.set(k, v); const s = p.toString(); return s ? '?' + s : ''; },
};
