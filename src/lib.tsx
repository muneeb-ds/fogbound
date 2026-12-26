import { createContext, useCallback, useContext, useEffect, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react';
import type { ClientMsg, Player, RoomView, ServerMsg } from '../shared/types.ts';

// ---------- server ----------

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function api<T = Record<string, never>>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, body === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { throw new ApiError(0, 'No connection. Check your internet and try again.'); }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Something broke on our side. Try again.');
  return data as T;
}

/** Load once per key and again on reload(). */
export function useLoad<T>(path: string) {
  const [state, set] = useState<{ path: string; data?: T; error?: string }>({ path });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    api<T>(path).then((data) => live && set({ path, data }), (e: Error) => live && set((s) => ({ ...s, path, error: e.message })));
    return () => { live = false; };
  }, [path, n]);
  const fresh = state.path === path ? state : { path };
  return { data: fresh.data as T | undefined, error: fresh.error as string | undefined, reload: useCallback(() => setN((x) => x + 1), []) };
}

// ---------- session ----------

export interface Session { me: Player | null; requests: number; refresh: () => Promise<void> }
export const SessionContext = createContext<Session>(null!);
export const useSession = () => useContext(SessionContext);
export const useMe = () => useSession().me!;

// ---------- navigation ----------

export function go(to: string) {
  history.pushState(null, '', to);
  dispatchEvent(new PopStateEvent('popstate'));
  scrollTo(0, 0);
}
export function usePath() {
  const [path, set] = useState(location.pathname);
  useEffect(() => {
    const on = () => set(location.pathname);
    addEventListener('popstate', on);
    return () => removeEventListener('popstate', on);
  }, []);
  return path;
}
export function Link({ to, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={to} {...rest} onClick={(e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault(); go(to);
  }} />;
}

// ---------- toasts ----------

let push: (text: string) => void = () => {};
export const toast = (text: string) => push(text);
export function Toasts() {
  const [items, set] = useState<{ id: number; text: string }[]>([]);
  useEffect(() => {
    push = (text) => {
      const id = Math.random();
      set((x) => [...x.filter((i) => i.text !== text), { id, text }].slice(-3));
      setTimeout(() => set((x) => x.filter((i) => i.id !== id)), 4000);
    };
  }, []);
  return <div className="toasts" role="status">{items.map((i) => <div key={i.id}>{i.text}</div>)}</div>;
}

/** Use the phone's share sheet when there is one, otherwise copy. */
export async function share(url: string, title: string) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  await copy(url, 'Link copied');
}
export async function copy(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { prompt('Copy this:', text); }
}

/** Run an action, showing its error as a toast, and ignore repeat clicks while it runs. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const act = async (f: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true; setBusy(true);
    try { await f(); } catch (e) { toast((e as Error).message); } finally { running.current = false; setBusy(false); }
  };
  return [busy, act] as const;
}

// ---------- live room ----------

export type Send = (msg: ClientMsg) => void;
export function useRoom(code: string) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const ws = useRef<WebSocket | null>(null);
  const skew = useRef(0);

  useEffect(() => {
    let stop = false, tries = 0, retry = 0, sock: WebSocket | null = null;
    setRoom(null); setEnded(null);
    const again = () => { clearTimeout(retry); if (!stop) retry = window.setTimeout(connect, Math.min(500 * 2 ** tries++, 8000)); };
    async function connect() {
      try { await api(`/rooms/${code}`); } catch (e) {
        if (stop) return;
        if ((e as ApiError).status === 404 || (e as ApiError).status === 401) return setEnded((e as Error).message);
        return again();
      }
      if (stop) return;
      const s = sock = ws.current = new WebSocket(`${location.origin.replace('http', 'ws')}/api/rooms/${code}/ws`);
      s.onmessage = (e) => {
        if (e.data === 'pong') return;
        const m = JSON.parse(e.data) as ServerMsg;
        if (m.type === 'error') return toast(m.message);
        tries = 0; skew.current = m.room.now - Date.now();
        setConnected(true); setRoom(m.room);
      };
      s.onclose = (e) => {
        if (stop || s !== sock) return;
        setConnected(false);
        if (e.code === 4004) setEnded(e.reason); else again();
      };
    }
    connect();
    const beat = setInterval(() => sock?.readyState === 1 && sock.send('ping'), 25_000);
    // Phones drop sockets in the background; come back at once when the tab does.
    const wake = () => { if (!document.hidden && (!sock || sock.readyState > 1)) { tries = 0; clearTimeout(retry); connect(); } };
    document.addEventListener('visibilitychange', wake);
    return () => { stop = true; clearTimeout(retry); clearInterval(beat); document.removeEventListener('visibilitychange', wake); sock?.close(); };
  }, [code]);

  const send = useCallback<Send>((m) => {
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m)); else toast('Reconnecting. Try again in a moment.');
  }, []);
  return { room, ended, connected, send, skew };
}

/** Seconds until a server time, ticking. */
export function useCountdown(at: number | null, skew: { current: number }) {
  const [, tick] = useState(0);
  useEffect(() => { if (at === null) return; const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t); }, [at]);
  return at === null ? null : Math.max(0, Math.ceil((at - Date.now() - skew.current) / 1000));
}

// ---------- small pieces ----------

const AVATARS = 8;
/** One of our own agent portraits, picked the same way every time for the same id or name. */
export function avatarFor(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  return `/avatars/agent-${(h % AVATARS) + 1}.svg`;
}
export function Avatar({ seed, size = 'md' }: { seed: string; size?: 'xs' | 'sm' | 'md' | 'lg' }) {
  return <img className={`avatar ${size}`} src={avatarFor(seed)} alt="" width={48} height={48} draggable={false} />;
}

export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void;
}) {
  return <div className="choice" role="group" aria-label={label}>
    {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
  </div>;
}
export const Note = ({ children }: { children: ReactNode }) => <p className="note">{children}</p>;
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const percent = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '–');
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
