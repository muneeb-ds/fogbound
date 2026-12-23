import { DurableObject } from 'cloudflare:workers';
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import type { Env } from './index.ts';
import type { Delta, GameResult, HeadToHead, HistoryRow, Party, Player, Role, Visibility } from '../shared/types.ts';
import { rate, START_RATING } from '../shared/elo.ts';

type Row = Record<string, SqlStorageValue>;
interface UserRow extends Row {
  id: string; username: string; name: string; pw: string; recovery: string;
  overall: number; overall_w: number; overall_g: number;
  keeper: number; keeper_w: number; keeper_g: number; signals: number; found: number;
  crew: number; crew_w: number; crew_g: number; guesses: number; hits: number;
}
export interface Identity { id: string; username: string; name: string }
export interface Reply { status: number; body: unknown; token?: string | null }

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const DAY = 86_400_000;
const SESSION_LIFE = 90 * DAY;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const id = () => randomBytes(12).toString('base64url');

/** scrypt at OWASP's N=2^14, r=8, p=5 setting: 16 MB, so it fits comfortably in a 128 MB object. */
const derive = (secret: string, salt: Buffer) => new Promise<Buffer>((ok, fail) =>
  scrypt(secret.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 5 }, (e, k) => (e ? fail(e) : ok(k))));
async function hash(secret: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(secret, salt)).toString('base64')}`;
}
async function verify(secret: string, stored: string) {
  const [salt, key] = stored.split('.').map((p) => Buffer.from(p, 'base64'));
  return timingSafeEqual(await derive(secret, salt), key);
}

// No 0/O, 1/I/L: codes get read aloud and typed on phones.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const recoveryCode = () => [code(5), code(5), code(5)].join('-');

const text = (v: unknown) => (typeof v === 'string' ? v : '');
function cleanName(v: unknown) {
  const name = text(v).replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim();
  if (name.length < 1 || name.length > 20) throw new HttpError(400, 'Use a display name of 1 to 20 characters.');
  return name;
}
function cleanPassword(v: unknown) {
  const pw = text(v);
  if (pw.length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
  if (pw.length > 200) throw new HttpError(400, 'That password is too long.');
  return pw;
}

export class Directory extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
        pw TEXT NOT NULL, recovery TEXT NOT NULL, created INTEGER NOT NULL,
        overall INTEGER NOT NULL DEFAULT ${START_RATING}, overall_w INTEGER NOT NULL DEFAULT 0, overall_g INTEGER NOT NULL DEFAULT 0,
        keeper INTEGER NOT NULL DEFAULT ${START_RATING}, keeper_w INTEGER NOT NULL DEFAULT 0, keeper_g INTEGER NOT NULL DEFAULT 0,
        signals INTEGER NOT NULL DEFAULT 0, found INTEGER NOT NULL DEFAULT 0,
        crew INTEGER NOT NULL DEFAULT ${START_RATING}, crew_w INTEGER NOT NULL DEFAULT 0, crew_g INTEGER NOT NULL DEFAULT 0,
        guesses INTEGER NOT NULL DEFAULT 0, hits INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
      -- One row per pair, a < b. Pending until the person who did not ask accepts.
      CREATE TABLE IF NOT EXISTS friends (
        a TEXT NOT NULL, b TEXT NOT NULL, asked_by TEXT NOT NULL, accepted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (a, b)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS friends_b ON friends(b);
      CREATE TABLE IF NOT EXISTS games (
        id TEXT PRIMARY KEY, at INTEGER NOT NULL, winner TEXT NOT NULL, reason TEXT NOT NULL, rated INTEGER NOT NULL, size INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS seats (
        user_id TEXT NOT NULL, at INTEGER NOT NULL, game_id TEXT NOT NULL, team TEXT NOT NULL, role TEXT NOT NULL, won INTEGER NOT NULL,
        d_overall INTEGER NOT NULL, d_role INTEGER NOT NULL, overall_after INTEGER NOT NULL, PRIMARY KEY (user_id, at, game_id)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS seats_game ON seats(game_id);
      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY, host_id TEXT NOT NULL, visibility TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'lobby', players INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, resets INTEGER NOT NULL);
    `);
  }

  private all<T extends Row>(q: string, ...args: SqlStorageValue[]) { return this.sql.exec<T>(q, ...args).toArray(); }
  private one<T extends Row>(q: string, ...args: SqlStorageValue[]): T | undefined { return this.all<T>(q, ...args)[0]; }

  // ---------- called by the worker ----------

  async api(method: string, path: string, body: Record<string, unknown>, token: string | null, ip: string): Promise<Reply> {
    try {
      return await this.route(method, path, body, token, ip);
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.message } };
      throw e;
    }
  }

  enterRoom(token: string | null, roomCode: string): { player: Identity } | { error: string; status: number } {
    const user = this.userFor(token);
    if (!user) return { error: 'Sign in to join.', status: 401 };
    if (!this.one('SELECT code FROM rooms WHERE code = ?', roomCode)) return { error: 'No party has that code.', status: 404 };
    return { player: { id: user.id, username: user.username, name: user.name } };
  }

  createRoom(token: string | null, wanted: unknown): { code: string; player: Identity; visibility: Visibility } | { error: string; status: number } {
    const user = this.userFor(token);
    if (!user) return { error: 'Sign in to start a party.', status: 401 };
    if (!this.allow(`room:${user.id}`, 30, 3_600_000)) return { error: 'You have opened a lot of parties. Try again later.', status: 429 };
    const visibility: Visibility = wanted === 'public' || wanted === 'friends' ? wanted : 'link';
    let c = code(5);
    while (this.one('SELECT code FROM rooms WHERE code = ?', c)) c = code(5);
    this.sql.exec('INSERT INTO rooms (code, host_id, visibility, updated) VALUES (?, ?, ?, ?)', c, user.id, visibility, Date.now());
    return { code: c, player: { id: user.id, username: user.username, name: user.name }, visibility };
  }

  // ---------- called by rooms ----------

  syncRoom(roomCode: string, r: { hostId: string; visibility: Visibility; status: 'lobby' | 'playing'; players: number }) {
    this.sql.exec('UPDATE rooms SET host_id = ?, visibility = ?, status = ?, players = ?, updated = ? WHERE code = ?',
      r.hostId, r.visibility, r.status, r.players, Date.now(), roomCode);
  }

  closeRoom(roomCode: string) { this.sql.exec('DELETE FROM rooms WHERE code = ?', roomCode); }

  /** Safe to call again with the same game: the first call wins and later ones return its numbers. */
  recordGame(g: GameResult): Record<string, Delta> {
    return this.ctx.storage.transactionSync(() => {
      const done = this.all<{ user_id: string; d_overall: number; d_role: number }>(
        'SELECT user_id, d_overall, d_role FROM seats WHERE game_id = ?', g.id);
      if (done.length) return Object.fromEntries(done.map((s) => [s.user_id, { overall: s.d_overall, role: s.d_role }]));

      const rows = new Map(g.players.map((p) => [p.id, this.one<UserRow>('SELECT * FROM users WHERE id = ?', p.id)!]));
      const deltas = g.rated
        ? rate(g.players.map((p) => {
          const u = rows.get(p.id)!;
          return { id: p.id, ...p.seat, overall: u.overall, keeper: u.keeper, crew: u.crew };
        }), g.winner)
        : Object.fromEntries(g.players.map((p) => [p.id, { overall: 0, role: 0 }]));

      this.sql.exec('INSERT INTO games VALUES (?, ?, ?, ?, ?, ?)', g.id, g.at, g.winner, g.reason, +g.rated, g.size);
      for (const p of g.players) {
        const won = +(p.seat.team === g.winner), d = deltas[p.id], role: Role = p.seat.role;
        if (g.rated) {
          this.sql.exec(
            `UPDATE users SET overall = overall + ?, overall_w = overall_w + ?, overall_g = overall_g + 1,
             ${role} = ${role} + ?, ${role}_w = ${role}_w + ?, ${role}_g = ${role}_g + 1,
             signals = signals + ?, found = found + ?, guesses = guesses + ?, hits = hits + ? WHERE id = ?`,
            d.overall, won, d.role, won, p.signals, p.found, p.guesses, p.hits, p.id);
        }
        this.sql.exec('INSERT INTO seats VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          p.id, g.at, g.id, p.seat.team, role, won, d.overall, d.role, rows.get(p.id)!.overall + d.overall);
      }
      return deltas;
    });
  }

  // ---------- routes ----------

  private async route(method: string, path: string, body: Record<string, unknown>, token: string | null, ip: string): Promise<Reply> {
    const ok = (b: unknown = {}): Reply => ({ status: 200, body: b });
    const at = `${method} ${path}`;

    if (at === 'POST /signup') return this.signup(body, ip);
    if (at === 'POST /login') return this.login(body, ip);
    if (at === 'POST /recover') return this.recover(body, ip);
    if (at === 'POST /logout') {
      if (token) this.sql.exec('DELETE FROM sessions WHERE token = ?', sha(token));
      return { status: 200, body: {}, token: null };
    }

    const me = this.userFor(token);
    if (at === 'GET /me') return ok({ me: me ? this.player(me) : null, requests: me ? this.incoming(me.id).length : 0 });
    if (!me) throw new HttpError(401, 'Sign in first.');

    if (at === 'POST /me/name') {
      this.sql.exec('UPDATE users SET name = ? WHERE id = ?', cleanName(body.name), me.id);
      return ok();
    }
    if (at === 'POST /me/password') {
      this.limit(`pw:${me.id}`, 10);
      const next = cleanPassword(body.next);
      if (!(await verify(text(body.current).slice(0, 200), me.pw))) throw new HttpError(403, 'Your current password is not right.');
      this.sql.exec('UPDATE users SET pw = ? WHERE id = ?', await hash(next), me.id);
      this.sql.exec('DELETE FROM sessions WHERE user_id = ? AND token <> ?', me.id, sha(token!));
      return ok();
    }

    if (at === 'GET /friends') return ok({
      friends: this.friendIds(me.id).map((f) => this.player(this.byId(f)!)),
      incoming: this.incoming(me.id).map((f) => this.brief(f)),
      outgoing: this.all<{ x: string }>(
        `SELECT CASE WHEN a = ?1 THEN b ELSE a END AS x FROM friends WHERE (a = ?1 OR b = ?1) AND asked_by = ?1 AND accepted = 0`, me.id,
      ).map((r) => this.brief(r.x)),
    });
    if (at === 'POST /friends') return this.befriend(me, text(body.username));
    if (at === 'POST /friends/remove') {
      const them = this.byName(text(body.username));
      if (them) this.sql.exec('DELETE FROM friends WHERE a = ? AND b = ?', ...pair(me.id, them.id));
      return ok();
    }

    if (at === 'GET /leaderboard') return ok({ players: [me, ...this.friendIds(me.id).map((f) => this.byId(f)!)].map((u) => this.player(u)) });
    if (at === 'GET /parties') return ok({ parties: this.parties(me.id) });

    const room = path.match(/^\/rooms\/([A-Z0-9]{5})$/);
    if (method === 'GET' && room) {
      if (!this.one('SELECT code FROM rooms WHERE code = ?', room[1])) throw new HttpError(404, 'No party has that code.');
      return ok();
    }

    const who = path.match(/^\/players\/([A-Za-z0-9_]{3,16})$/);
    if (method === 'GET' && who) {
      const them = this.byName(who[1]);
      if (!them) throw new HttpError(404, 'Nobody here has that username.');
      const relation = this.relation(me.id, them.id);
      if (relation !== 'self' && relation !== 'friends') return ok({ player: { username: them.username, name: them.name }, relation });
      return ok({
        player: this.player(them), relation, history: this.history(them.id),
        ...(relation === 'friends' ? { you: this.player(me), headToHead: this.headToHead(me.id, them.id) } : {}),
      });
    }
    throw new HttpError(404, 'Not found.');
  }

  // ---------- accounts ----------

  private async signup(body: Record<string, unknown>, ip: string): Promise<Reply> {
    const username = text(body.username).trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) throw new HttpError(400, 'Use 3 to 16 letters, numbers or underscores for your username.');
    const name = text(body.name).trim() ? cleanName(body.name) : username;
    const pw = cleanPassword(body.password);
    if (this.byName(username)) throw new HttpError(409, 'That username is taken.');
    // Loopback only happens on a developer's own machine, where the tests sign up many people.
    if (!['127.0.0.1', '::1', 'local'].includes(ip)) this.limit(`signup:${ip}`, 30);
    const recovery = recoveryCode();
    const [pwHash, recHash] = [await hash(pw), await hash(recovery)];
    // Someone may have taken the name while we were hashing.
    if (this.byName(username)) throw new HttpError(409, 'That username is taken.');
    const userId = id();
    this.sql.exec('INSERT INTO users (id, username, name, pw, recovery, created) VALUES (?, ?, ?, ?, ?, ?)',
      userId, username, name, pwHash, recHash, Date.now());
    return { status: 200, body: { recovery }, token: this.startSession(userId) };
  }

  private async login(body: Record<string, unknown>, ip: string): Promise<Reply> {
    const username = text(body.username).trim();
    this.limit(`login:${ip}`, 60);
    this.limit(`login:${ip}:${username.toLowerCase().slice(0, 40)}`, 10);
    const user = this.byName(username);
    const good = await verify(text(body.password).slice(0, 200), user?.pw ?? DUMMY);
    if (!user || !good) throw new HttpError(401, 'That username and password do not match.');
    return { status: 200, body: {}, token: this.startSession(user.id) };
  }

  private async recover(body: Record<string, unknown>, ip: string): Promise<Reply> {
    this.limit(`recover:${ip}`, 10);
    const pw = cleanPassword(body.password);
    const user = this.byName(text(body.username).trim());
    const typed = text(body.recovery).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15).replace(/(.{5})(?=.)/g, '$1-');
    const good = await verify(typed, user?.recovery ?? DUMMY);
    if (!user || !good) throw new HttpError(401, 'That username and recovery code do not match.');
    // A recovery code works once; hand out a fresh one and sign out everywhere else.
    const next = recoveryCode();
    const [pwHash, recHash] = [await hash(pw), await hash(next)];
    const used = this.sql.exec('UPDATE users SET pw = ?, recovery = ? WHERE id = ? AND recovery = ?', pwHash, recHash, user.id, user.recovery);
    if (!used.rowsWritten) throw new HttpError(401, 'That recovery code has already been used.');
    this.sql.exec('DELETE FROM sessions WHERE user_id = ?', user.id);
    return { status: 200, body: { recovery: next }, token: this.startSession(user.id) };
  }

  private startSession(userId: string) {
    const token = randomBytes(32).toString('base64url'), now = Date.now();
    this.sql.exec('DELETE FROM sessions WHERE user_id = ? AND expires < ?', userId, now);
    this.sql.exec('INSERT INTO sessions VALUES (?, ?, ?)', sha(token), userId, now + SESSION_LIFE);
    return token;
  }

  private userFor(token: string | null) {
    if (!token) return undefined;
    return this.one<UserRow>('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?', sha(token), Date.now());
  }

  private allow(key: string, max: number, windowMs = 900_000) {
    const now = Date.now();
    this.sql.exec('DELETE FROM attempts WHERE key = ? AND resets < ?', key, now);
    const row = this.one<{ n: number }>(
      'INSERT INTO attempts VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET n = n + 1 RETURNING n', key, now + windowMs)!;
    // Sweep other expired counters now and then so the table stays small.
    if (Math.random() < 0.02) this.sql.exec('DELETE FROM attempts WHERE resets < ?', now);
    return row.n <= max;
  }
  private limit(key: string, max: number) {
    if (!this.allow(key, max)) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.');
  }

  // ---------- people ----------

  private byId(userId: string) { return this.one<UserRow>('SELECT * FROM users WHERE id = ?', userId); }
  private byName(username: string) { return this.one<UserRow>('SELECT * FROM users WHERE username = ?', username.replace(/^@/, '')); }
  private brief(userId: string) { const u = this.byId(userId)!; return { username: u.username, name: u.name }; }

  private player(u: UserRow): Player {
    return {
      id: u.id, username: u.username, name: u.name,
      overall: { rating: u.overall, wins: u.overall_w, games: u.overall_g },
      keeper: { rating: u.keeper, wins: u.keeper_w, games: u.keeper_g, signals: u.signals, found: u.found },
      crew: { rating: u.crew, wins: u.crew_w, games: u.crew_g, guesses: u.guesses, hits: u.hits },
    };
  }

  private friendIds(me: string) {
    return this.all<{ x: string }>('SELECT b AS x FROM friends WHERE a = ?1 AND accepted = 1 UNION ALL SELECT a FROM friends WHERE b = ?1 AND accepted = 1', me).map((r) => r.x);
  }
  private incoming(me: string) {
    return this.all<{ x: string }>('SELECT asked_by AS x FROM friends WHERE (a = ?1 OR b = ?1) AND asked_by <> ?1 AND accepted = 0', me).map((r) => r.x);
  }
  private relation(me: string, them: string): 'self' | 'friends' | 'incoming' | 'outgoing' | 'none' {
    if (me === them) return 'self';
    const f = this.one<{ asked_by: string; accepted: number }>('SELECT asked_by, accepted FROM friends WHERE a = ? AND b = ?', ...pair(me, them));
    if (!f) return 'none';
    return f.accepted ? 'friends' : f.asked_by === me ? 'outgoing' : 'incoming';
  }

  /** Ask, or accept if they already asked you. */
  private befriend(me: UserRow, username: string): Reply {
    const them = this.byName(username.trim());
    if (!them) throw new HttpError(404, 'Nobody here has that username. Check the spelling.');
    if (them.id === me.id) throw new HttpError(400, 'That is you.');
    const [a, b] = pair(me.id, them.id);
    const now = this.relation(me.id, them.id);
    if (now === 'none') {
      if (!this.allow(`friend:${me.id}`, 60, 3_600_000)) throw new HttpError(429, 'That is a lot of requests. Try again later.');
      this.sql.exec('INSERT INTO friends (a, b, asked_by) VALUES (?, ?, ?)', a, b, me.id);
    }
    if (now === 'incoming') this.sql.exec('UPDATE friends SET accepted = 1 WHERE a = ? AND b = ?', a, b);
    return { status: 200, body: { relation: this.relation(me.id, them.id), name: them.name } };
  }

  // ---------- records ----------

  private history(userId: string): HistoryRow[] {
    const mine = this.all<{ game_id: string; at: number; team: string; role: string; won: number; d_overall: number; overall_after: number; rated: number; reason: string }>(
      `SELECT s.game_id, s.at, s.team, s.role, s.won, s.d_overall, s.overall_after, g.rated, g.reason
       FROM seats s JOIN games g ON g.id = s.game_id WHERE s.user_id = ? ORDER BY s.at DESC LIMIT 20`, userId);
    return mine.map((s) => {
      const others = this.all<{ name: string; team: string }>(
        'SELECT u.name, s.team FROM seats s JOIN users u ON u.id = s.user_id WHERE s.game_id = ? AND s.user_id <> ?', s.game_id, userId);
      return {
        gameId: s.game_id, at: s.at, team: s.team, role: s.role, won: !!s.won, rated: !!s.rated, reason: s.reason,
        delta: s.d_overall, ratingAfter: s.overall_after,
        teammates: others.filter((o) => o.team === s.team).map((o) => o.name),
        opponents: others.filter((o) => o.team !== s.team).map((o) => o.name),
      } as HistoryRow;
    });
  }

  private headToHead(me: string, them: string): HeadToHead {
    const r = this.one<Record<string, number>>(`
      SELECT
        COUNT(*) FILTER (WHERE m.team <> t.team) AS ag, COUNT(*) FILTER (WHERE m.team <> t.team AND m.won) AS aw,
        COUNT(*) FILTER (WHERE m.team <> t.team AND m.role = 'keeper' AND t.role = 'keeper') AS kg,
        COUNT(*) FILTER (WHERE m.team <> t.team AND m.role = 'keeper' AND t.role = 'keeper' AND m.won) AS kw,
        COUNT(*) FILTER (WHERE m.team <> t.team AND m.role = 'crew' AND t.role = 'crew') AS cg,
        COUNT(*) FILTER (WHERE m.team <> t.team AND m.role = 'crew' AND t.role = 'crew' AND m.won) AS cw,
        COUNT(*) FILTER (WHERE m.team = t.team) AS tg, COUNT(*) FILTER (WHERE m.team = t.team AND m.won) AS tw
      FROM seats m JOIN seats t ON t.game_id = m.game_id AND t.user_id = ?2 JOIN games g ON g.id = m.game_id
      WHERE m.user_id = ?1 AND g.rated = 1`, me, them)!;
    return {
      against: { games: r.ag, wins: r.aw }, keeperDuel: { games: r.kg, wins: r.kw },
      crewDuel: { games: r.cg, wins: r.cw }, together: { games: r.tg, wins: r.tw },
    };
  }

  private parties(me: string): Party[] {
    const friends = new Set([...this.friendIds(me), me]);
    // Rooms report every change; the time limit only guards against one that vanished without saying so.
    return this.all<{ code: string; host_id: string; visibility: string; status: string; players: number }>(
      `SELECT code, host_id, visibility, status, players FROM rooms WHERE players > 0 AND visibility <> 'link' AND updated > ? ORDER BY status, updated DESC LIMIT 200`,
      Date.now() - DAY,
    ).filter((r) => r.visibility === 'public' || friends.has(r.host_id)).slice(0, 50).map((r) => {
      const h = this.brief(r.host_id);
      return {
        code: r.code, host: h.name, hostUsername: h.username, visibility: r.visibility as Visibility,
        status: r.status as Party['status'], players: r.players, friend: friends.has(r.host_id),
      };
    });
  }
}

const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);

/** Compared against when the username is unknown, so both cases take as long. */
const DUMMY = `${Buffer.alloc(16).toString('base64')}.${Buffer.alloc(32).toString('base64')}`;
