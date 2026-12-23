import type { Directory, Reply } from './directory.ts';
import type { Room } from './room.ts';
import { DEFAULT_SETTINGS } from '../shared/types.ts';

export { Directory } from './directory.ts';
export { Room } from './room.ts';

export interface Env {
  DIRECTORY: DurableObjectNamespace<Directory>;
  ROOM: DurableObjectNamespace<Room>;
}

const COOKIE = 'fogbound';
const MAX_BODY = 32 * 1024;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });

const readToken = (req: Request) =>
  (req.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? null;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api/, '');
    // One directory object holds accounts, friends and results for the whole site.
    const directory = env.DIRECTORY.get(env.DIRECTORY.idFromName('main'));
    const token = readToken(req);
    const socket = path.match(/^\/rooms\/([A-Z0-9]{5})\/ws$/);

    // Cookies travel with cross-site requests, so anything that acts must come from our own pages.
    if (req.method !== 'GET' || socket) {
      let host: string | null = null;
      try { host = new URL(req.headers.get('origin') ?? '').host; } catch { /* missing or malformed */ }
      if (host !== url.host) return json({ error: 'Request blocked: wrong origin.' }, 403);
    }

    try {
      if (socket) {
        if (req.headers.get('upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket.' }, 426);
        const entry = await directory.enterRoom(token, socket[1]);
        if ('error' in entry) return json({ error: entry.error }, entry.status);
        const room = env.ROOM.get(env.ROOM.idFromName(socket[1]));
        const headers = new Headers(req.headers);
        headers.delete('cookie');
        headers.set('x-player', encodeURIComponent(JSON.stringify(entry.player)));
        return await room.fetch(new Request(req.url, { headers }));
      }

      let body: Record<string, unknown> = {};
      if (req.method !== 'GET') {
        const text = await req.text();
        if (text.length > MAX_BODY) return json({ error: 'That is too much data.' }, 413);
        try { body = text ? JSON.parse(text) : {}; } catch { return json({ error: 'Malformed request.' }, 400); }
        if (typeof body !== 'object' || body === null || Array.isArray(body)) return json({ error: 'Malformed request.' }, 400);
      }

      if (req.method === 'POST' && path === '/rooms') {
        const made = await directory.createRoom(token, body.visibility);
        if ('error' in made) return json({ error: made.error }, made.status);
        const room = env.ROOM.get(env.ROOM.idFromName(made.code));
        await room.open(made.code, made.player, { ...DEFAULT_SETTINGS, visibility: made.visibility });
        return json({ code: made.code });
      }

      const ip = req.headers.get('cf-connecting-ip') ?? 'local';
      const out = (await directory.api(req.method, path, body, token, ip)) as Reply;
      const headers: Record<string, string> = {};
      if (out.token !== undefined) {
        const secure = url.protocol === 'https:' ? '; Secure' : '';
        headers['set-cookie'] = `${COOKIE}=${out.token ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${out.token ? 60 * 60 * 24 * 90 : 0}${secure}`;
      }
      return json(out.body, out.status, headers);
    } catch (e) {
      console.error(e);
      return json({ error: 'Something broke on our side. Try again.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
