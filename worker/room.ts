import { DurableObject } from 'cloudflare:workers';
import type { Env } from './index.ts';
import type { Identity } from './directory.ts';
import type { ChatLine, ClientMsg, Delta, Game, GameResult, Member, RoomView, Seat, Settings, Team, Visibility } from '../shared/types.ts';
import { other, TEAMS } from '../shared/types.ts';
import * as E from '../shared/engine.ts';
import { PACK_IDS, parseCustomWords, pool } from '../shared/words.ts';

const AWAY_GRACE = 45_000;
const CLAIM_AFTER = 90_000;
const ROOM_LIFE = 12 * 3_600_000;
const MAX_PEOPLE = 40;
const TIMERS = [0, 60, 90, 120, 180, 300];

interface State {
  code: string;
  hostId: string;
  settings: Settings;
  people: Record<string, { username: string; name: string; seat: Seat | null; awaySince: number | null }>;
  banned: string[];
  game: Game | null;
  marks: Record<number, string[]>;
  chat: ChatLine[];
  callOff: Team | null;
  /** Finished game not yet accepted by the directory. */
  pending: GameResult | null;
  deltas: Record<string, Delta> | null;
  recent: string[];
  emptySince: number | null;
  listed: string;
}

export class Room extends DurableObject<Env> {
  private s: State | null = null;
  private lastChat = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => { this.s = (await ctx.storage.get<State>('state')) ?? null; });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async open(code: string, host: Identity, settings: Settings) {
    this.s = {
      code, hostId: host.id, settings, people: {}, banned: [], game: null, marks: {}, chat: [], callOff: null,
      pending: null, deltas: null, recent: [], emptySince: Date.now(), listed: '',
    };
    await this.save();
  }

  async fetch(req: Request): Promise<Response> {
    const who = JSON.parse(decodeURIComponent(req.headers.get('x-player')!)) as Identity;
    const { 0: client, 1: server } = new WebSocketPair();
    const refuse = (message: string) => {
      server.accept();
      server.send(JSON.stringify({ type: 'error', message }));
      server.close(4004, message);
      return new Response(null, { status: 101, webSocket: client });
    };
    const s = this.s;
    if (!s) return refuse('This party has ended.');
    if (s.banned.includes(who.id)) return refuse('The host removed you from this party.');
    if (!s.people[who.id] && Object.keys(s.people).length >= MAX_PEOPLE) return refuse('This party is full.');

    this.ctx.acceptWebSocket(server, [who.id]);
    server.serializeAttachment(who.id);
    const now = Date.now();
    const wasEmpty = s.emptySince !== null;
    s.people[who.id] = { username: who.username, name: who.name, seat: s.people[who.id]?.seat ?? null, awaySince: null };
    s.emptySince = null;
    // The clock stops while the room is empty, so nobody comes back to a lost turn.
    if (wasEmpty && s.game) E.resetClock(s.game, now);
    await this.changed();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const s = this.s, me = ws.deserializeAttachment() as string;
    if (!s?.people[me] || typeof raw !== 'string') return;
    try {
      if (raw.length > 16_384) throw new E.RuleError('That is too much text.');
      let msg: ClientMsg;
      try { msg = JSON.parse(raw); } catch { throw new E.RuleError('Malformed message.'); }
      this.handle(s, me, msg);
    } catch (e) {
      if (!(e instanceof E.RuleError)) { console.error(e); return; }
      ws.send(JSON.stringify({ type: 'error', message: e.message }));
      // Resend the truth so an optimistic screen corrects itself.
      ws.send(JSON.stringify({ type: 'state', room: this.view(s, me) }));
      return;
    }
    await this.changed();
  }

  async webSocketClose(ws: WebSocket) { await this.gone(ws); }
  async webSocketError(ws: WebSocket) { await this.gone(ws); }

  private async gone(ws: WebSocket) {
    const s = this.s, me = ws.deserializeAttachment() as string;
    if (!s?.people[me] || this.online(me, ws)) return;
    s.people[me].awaySince = Date.now();
    if (!Object.keys(s.people).some((p) => this.online(p, ws))) s.emptySince = Date.now();
    await this.changed(ws);
  }

  private online(id: string, except?: WebSocket) {
    return this.ctx.getWebSockets(id).some((w) => w !== except && w.readyState === WebSocket.OPEN);
  }

  // ---------- actions ----------

  private handle(s: State, me: string, m: ClientMsg) {
    const now = Date.now(), g = s.game;
    const playing = !!g && g.phase !== 'over';
    const host = () => { if (s.hostId !== me) throw new E.RuleError('Only the host can do that.'); };
    const between = () => { if (playing) throw new E.RuleError('Teams and settings are locked while a game is on.'); };
    const live = () => { if (!g || !playing) throw new E.RuleError('No game is running.'); return g; };
    const mySeat = () => { const seat = live().roster[me]; if (!seat) throw new E.RuleError('You are watching this game.'); return seat; };

    switch (m.type) {
      case 'sit': {
        between();
        if (!TEAMS.includes(m.team) || (m.role !== 'keeper' && m.role !== 'crew')) return;
        if (m.role === 'keeper' && Object.entries(s.people).some(([id, p]) => id !== me && p.seat?.team === m.team && p.seat.role === 'keeper')) {
          throw new E.RuleError('That team already has a Spymaster.');
        }
        s.people[me].seat = { team: m.team, role: m.role };
        return;
      }
      case 'stand': between(); s.people[me].seat = null; return;
      case 'reset': {
        host(); between();
        for (const p of Object.values(s.people)) p.seat = null;
        return;
      }
      case 'shuffle': {
        host(); between();
        // Once teams are picked, only those people are mixed; before that, everyone present is.
        const here = Object.keys(s.people).filter((id) => this.online(id));
        const seated = here.filter((id) => s.people[id].seat);
        const ids = E.shuffle(seated.length >= 4 ? seated : here);
        for (const p of Object.values(s.people)) p.seat = null;
        const teams = ids.length < 4 ? [TEAMS[0]] : TEAMS;
        ids.forEach((id, i) => {
          s.people[id].seat = { team: teams[i % teams.length], role: i < teams.length ? 'keeper' : 'crew' };
        });
        return;
      }
      case 'settings': host(); between(); s.settings = cleanSettings(s.settings, m.patch); return;
      case 'start': {
        host(); between();
        const roster = Object.fromEntries(Object.entries(s.people).filter(([, p]) => p.seat).map(([id, p]) => [id, { ...p.seat! }]));
        s.game = E.newGame({ id: crypto.randomUUID(), words: this.deal(s), roster, settings: s.settings, now });
        s.marks = {}; s.callOff = null; s.deltas = null;
        return;
      }
      case 'lobby':
        host(); between();
        s.game = null; s.marks = {}; s.deltas = null;
        return;
      case 'signal': E.sendSignal(live(), me, String(m.word ?? ''), m.count, now); return;
      case 'lift': E.liftFog(live(), me, m.i); return;
      case 'mark': {
        const game = live(), seat = mySeat();
        if (seat.role !== 'crew' || seat.team !== game.turn || game.phase !== 'guess') return;
        if (!Number.isInteger(m.i) || m.i < 0 || m.i >= game.size || game.revealed[m.i]) return;
        const on = s.marks[m.i] ?? [];
        const next = on.includes(me) ? on.filter((x) => x !== me) : [...on, me];
        if (next.length) s.marks[m.i] = next; else delete s.marks[m.i];
        return;
      }
      case 'guess': {
        const turn = live().turn;
        E.guess(g!, me, m.i, now);
        if (g!.turn !== turn) s.marks = {}; else delete s.marks[m.i];
        this.ended(s, now);
        return;
      }
      case 'pass': E.pass(live(), me, now); s.marks = {}; this.ended(s, now); return;
      case 'concede': {
        const game = live(), seat = mySeat();
        const keeper = Object.keys(game.roster).find((id) => game.roster[id].team === seat.team && game.roster[id].role === 'keeper')!;
        if (seat.role !== 'keeper' && this.online(keeper)) throw new E.RuleError('Only your Spymaster can concede while they are here.');
        E.finish(game, other(seat.team), 'concede');
        this.ended(s, now);
        return;
      }
      case 'callOff': {
        const game = live(), { team } = mySeat();
        // Both sides must agree, so nobody can cancel a rated game they are losing.
        if ((s.callOff && s.callOff !== team) || game.ghost || !this.teamHere(game, other(team))) {
          E.finish(game, null, 'calledoff');
          s.callOff = null;
        } else s.callOff = team;
        return;
      }
      case 'keepPlaying': mySeat(); s.callOff = null; return;
      case 'claim': {
        const game = live(), { team } = mySeat();
        const at = this.claimAt(s, game, team);
        if (at === null || now < at) throw new E.RuleError('The other team is still here.');
        E.finish(game, team, 'claim');
        this.ended(s, now);
        return;
      }
      case 'chat': {
        const text = String(m.text ?? '').replace(/\p{C}/gu, ' ').trim().slice(0, 300);
        if (!text) return;
        if (playing && g!.roster[me]?.role === 'keeper') throw new E.RuleError('Spymasters stay quiet until the game ends.');
        // Someone watching could be told the answers elsewhere, so only players talk mid-game.
        if (playing && !g!.roster[me]) throw new E.RuleError('Only players can chat while a game is on.');
        if (now - (this.lastChat.get(me) ?? 0) < 400) throw new E.RuleError('Slow down a little.');
        this.lastChat.set(me, now);
        s.chat = [...s.chat, { by: me, name: s.people[me].name, text, at: now }].slice(-60);
        return;
      }
      case 'kick': {
        host(); between();
        if (m.userId === me || !s.people[m.userId]) return;
        s.banned.push(m.userId);
        delete s.people[m.userId];
        for (const w of this.ctx.getWebSockets(m.userId)) w.close(4004, 'The host removed you from this party.');
        return;
      }
      case 'host': host(); if (s.people[m.userId] && this.online(m.userId)) s.hostId = m.userId; return;
    }
  }

  private ended(s: State, now: number) {
    if (s.game?.phase !== 'over') return;
    s.marks = {}; s.callOff = null;
    s.pending = E.resultOf(s.game, now);
  }

  /** Pick words, avoiding ones this party has just seen while the packs are big enough. */
  private deal(s: State) {
    const all = pool(s.settings.packs, s.settings.customWords), n = s.settings.size;
    if (all.length < n) throw new E.RuleError(`Pick another pack or add words: this board needs ${n}.`);
    const seen = new Set(s.recent);
    const fresh = all.filter((w) => !seen.has(w));
    const words = E.shuffle(fresh.length >= n ? fresh : all).slice(0, n);
    s.recent = [...(fresh.length >= n ? s.recent : []), ...words].slice(-250);
    return words;
  }

  private teamHere(g: Game, team: Team, except?: WebSocket) {
    return Object.entries(g.roster).some(([id, p]) => p.team === team && this.online(id, except));
  }

  private claimAt(s: State, g: Game, team: Team): number | null {
    const foe = other(team);
    if (g.phase === 'over' || g.ghost || this.teamHere(g, foe)) return null;
    const away = Object.keys(g.roster).filter((id) => g.roster[id].team === foe).map((id) => s.people[id]?.awaySince ?? 0);
    return Math.max(...away) + CLAIM_AFTER;
  }

  // ---------- after every change ----------

  private async changed(closing?: WebSocket) {
    const s = this.s!;
    await this.record(s);
    await this.save();
    this.broadcast(s, closing);
    const players = Object.keys(s.people).filter((id) => this.online(id, closing)).length;
    const status = s.game && s.game.phase !== 'over' ? 'playing' as const : 'lobby' as const;
    const listed = `${s.hostId}|${s.settings.visibility}|${status}|${players}`;
    if (listed === s.listed) return;
    try {
      await this.directory().syncRoom(s.code, { hostId: s.hostId, visibility: s.settings.visibility, status, players });
      s.listed = listed;
    } catch (e) { console.error('listing update failed', e); }
  }

  private async record(s: State) {
    if (!s.pending) return;
    try {
      const { id } = s.pending;
      const deltas = await this.directory().recordGame(s.pending);
      if (s.pending?.id === id) { s.pending = null; if (s.game?.id === id) s.deltas = deltas; }
    } catch (e) { console.error('recording failed, will retry', e); }
  }

  private directory() { return this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main')); }

  private async save() {
    const s = this.s!;
    await this.ctx.storage.put('state', s);
    const due: number[] = [];
    if (s.pending) due.push(Date.now() + 10_000);
    if (s.emptySince !== null) due.push(s.emptySince + ROOM_LIFE);
    else {
      if (s.game?.endsAt) due.push(s.game.endsAt);
      for (const [id, p] of Object.entries(s.people)) if (p.awaySince !== null && this.matters(s, id)) due.push(p.awaySince + AWAY_GRACE);
    }
    if (due.length) await this.ctx.storage.setAlarm(Math.max(Math.min(...due), Date.now() + 50));
    else await this.ctx.storage.deleteAlarm();
  }

  /** Is there still something to tidy up for this absent person? */
  private matters(s: State, id: string) {
    const playing = s.game && s.game.phase !== 'over';
    return s.hostId === id || !(playing && s.game!.roster[id]);
  }

  async alarm() {
    const s = this.s, now = Date.now();
    if (!s) return;
    if (s.emptySince !== null && now >= s.emptySince + ROOM_LIFE && !s.pending) {
      await this.directory().closeRoom(s.code);
      await this.ctx.storage.deleteAll();
      this.s = null;
      return;
    }
    if (s.emptySince === null) {
      if (s.game?.endsAt && now >= s.game.endsAt) { E.timeUp(s.game, now); s.marks = {}; this.ended(s, now); }
      const here = Object.keys(s.people).filter((id) => this.online(id));
      for (const [id, p] of Object.entries(s.people)) {
        if (p.awaySince === null || now < p.awaySince + AWAY_GRACE) continue;
        // Prefer handing the party to someone who is seated.
        if (s.hostId === id && here.length) s.hostId = here.find((h) => s.people[h].seat) ?? here[0];
        const inGame = s.game && s.game.phase !== 'over' && s.game.roster[id];
        if (!inGame) delete s.people[id];
      }
    }
    await this.changed();
  }

  private broadcast(s: State, closing?: WebSocket) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === closing || ws.readyState !== WebSocket.OPEN) continue;
      const id = ws.deserializeAttachment() as string;
      if (!s.people[id]) continue;
      try { ws.send(JSON.stringify({ type: 'state', room: this.view(s, id, closing) })); } catch { /* closing */ }
    }
  }

  private view(s: State, me: string, closing?: WebSocket): RoomView {
    const g = s.game;
    const mine = g?.roster[me];
    const members: Member[] = Object.entries(s.people).map(([id, p]) => ({
      id, username: p.username, name: p.name, online: this.online(id, closing), seat: p.seat,
    }));
    return {
      code: s.code, you: me, hostId: s.hostId, settings: s.settings, members,
      game: g && E.viewFor(g, me), marks: s.marks, chat: s.chat, callOff: s.callOff,
      claimAt: g && mine ? this.claimAt(s, g, mine.team) : null,
      deltas: s.deltas, now: Date.now(),
    };
  }
}

function cleanSettings(now: Settings, patch: Partial<Settings>): Settings {
  const next = { ...now };
  if (!patch || typeof patch !== 'object') return next;
  if ((['link', 'friends', 'public'] as Visibility[]).includes(patch.visibility!)) next.visibility = patch.visibility!;
  if (Array.isArray(patch.packs)) next.packs = PACK_IDS.filter((p) => patch.packs!.includes(p));
  if (Array.isArray(patch.customWords)) next.customWords = parseCustomWords(patch.customWords.filter((w) => typeof w === 'string').join('\n'));
  if (TIMERS.includes(patch.timer!)) next.timer = patch.timer!;
  if (patch.size === 16 || patch.size === 25) next.size = patch.size;
  if (typeof patch.rated === 'boolean') next.rated = patch.rated;
  if (typeof patch.lift === 'boolean') next.lift = patch.lift;
  return next;
}
