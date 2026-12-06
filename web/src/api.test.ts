import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, hasToken, setToken } from './api';

function respond(status: number, body?: unknown) {
  return vi.fn().mockResolvedValue({
    status, ok: status >= 200 && status < 300,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
    blob: async () => new Blob(['x']),
  });
}

describe('api client', () => {
  beforeEach(() => { setToken(null); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('returns null (not undefined) for 204 so callers can tell success from failure', async () => {
    vi.stubGlobal('fetch', respond(204));
    const r = await api.post('/api/audits/x/publish');
    expect(r).toBeNull();
    expect(r).not.toBeUndefined();
  });

  it('sends the bearer token and JSON body', async () => {
    const f = respond(200, { ok: true });
    vi.stubGlobal('fetch', f);
    setToken('abc');
    await api.post('/api/thing', { a: 1 });
    const [, init] = f.mock.calls[0];
    expect(init.headers.Authorization).toBe('Bearer abc');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{"a":1}');
  });

  it('surfaces server error message and code', async () => {
    vi.stubGlobal('fetch', respond(403, { error: 'Quota used.', code: 'quota_exceeded' }));
    await expect(api.get('/x')).rejects.toMatchObject({ message: 'Quota used.', status: 403, code: 'quota_exceeded' });
  });

  it('uses friendly messages for rate limiting and network failure', async () => {
    vi.stubGlobal('fetch', respond(429, {}));
    await expect(api.get('/x')).rejects.toThrow(/Too many requests/);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
    await expect(api.get('/x')).rejects.toBeInstanceOf(ApiError);
  });

  it('clears the token and broadcasts when the server rejects the session', async () => {
    setToken('stale');
    const seen = vi.fn();
    window.addEventListener('fa-unauthorized', seen);
    vi.stubGlobal('fetch', respond(401, { error: 'x' }));
    await expect(api.get('/x')).rejects.toBeInstanceOf(ApiError);
    expect(hasToken()).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
    window.removeEventListener('fa-unauthorized', seen);
  });

  it('does not treat a missing token 401 (e.g. wrong password) as a session expiry', async () => {
    const seen = vi.fn();
    window.addEventListener('fa-unauthorized', seen);
    vi.stubGlobal('fetch', respond(401, { error: 'Invalid email or password.' }));
    await expect(api.post('/api/auth/login', {})).rejects.toThrow('Invalid email or password.');
    expect(seen).not.toHaveBeenCalled();
    window.removeEventListener('fa-unauthorized', seen);
  });
});
