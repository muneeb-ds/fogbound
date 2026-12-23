// Plays real games through a running server: npm run dev, then npm run test:e2e
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const run = Math.random().toString(36).slice(2, 7);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  cookie = '';
  async api(method, path, body, origin = BASE) {
    const res = await fetch(`${BASE}/api${path}`, {
      method, headers: { origin, cookie: this.cookie, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: res.status, ...(await res.json()) };
  }
  async join(code) {
    this.errors = [];
    this.ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/rooms/${code}/ws`, { headers: { origin: BASE, cookie: this.cookie } });
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'state') this.room = m.room; else this.errors.push(m.message); };
    this.ws.onclose = (e) => { this.closed = e.code; };
    await until(() => this.room || this.closed, 'join');
  }
  send(type, rest = {}) { this.ws.send(JSON.stringify({ type, ...rest })); }
}
async function until(f, what) {
  for (let i = 0; i < 200; i++) { if (f()) return; await sleep(25); }
  throw new Error(`Timed out: ${what}`);
}

const names = ['ana', 'ben', 'cy', 'dee', 'eve'];
const c = Object.fromEntries(names.map((n) => [n, new Client()]));
const user = (n) => `${n}_${run}`;

// accounts
const recoveries = {};
for (const n of names) {
  const r = await c[n].api('POST', '/signup', { username: user(n), name: n.toUpperCase(), password: 'correct horse' });
  assert.equal(r.status, 200, r.error); recoveries[n] = r.recovery;
}
assert.equal((await new Client().api('POST', '/signup', { username: user('ana').toUpperCase(), password: 'correct horse' })).status, 409);
assert.equal((await new Client().api('POST', '/login', { username: user('ana'), password: 'wrong wrong' })).status, 401);
assert.equal((await new Client().api('GET', '/leaderboard')).status, 401);
assert.equal((await c.ana.api('POST', '/me/name', { name: 'x' }, 'https://evil.example')).status, 403);
const rec = new Client();
assert.equal((await rec.api('POST', '/recover', { username: user('eve'), recovery: recoveries.eve.toLowerCase(), password: 'brand new pw' })).status, 200);
assert.equal((await c.eve.api('GET', '/leaderboard')).status, 401, 'old session ends');
assert.equal((await new Client().api('POST', '/recover', { username: user('eve'), recovery: recoveries.eve, password: 'brand new pw' })).status, 401);
c.eve = rec;

// friends
assert.equal((await c.ana.api('POST', '/friends', { username: user('ben') })).relation, 'outgoing');
assert.equal((await c.ana.api('GET', `/players/${user('ben')}`)).player.overall, undefined, 'no stats before accepting');
assert.equal((await c.ben.api('GET', '/me')).requests, 1);
assert.equal((await c.ben.api('POST', '/friends', { username: user('ana') })).relation, 'friends');

// room
const { code } = await c.ana.api('POST', '/rooms', { visibility: 'friends' });
assert.equal((await c.ana.api('GET', '/rooms/ZZZZZ')).status, 404);
for (const n of names) await c[n].join(code);
await until(() => c.ana.room.members.length === 5, 'five members');
await sleep(150);
assert.ok((await c.ben.api('GET', '/parties')).parties.some((p) => p.code === code && p.players === 5));
assert.ok(!(await c.cy.api('GET', '/parties')).parties.some((p) => p.code === code), 'friends-only party hidden from strangers');

c.ben.send('start'); await until(() => c.ben.errors.length, 'only host starts');
c.ana.send('settings', { patch: { packs: ['everyday', 'nope'], size: 16, timer: 7 } });
await until(() => c.eve.room.settings.size === 16, 'settings');
assert.deepEqual(c.eve.room.settings.packs, ['everyday']);
assert.equal(c.eve.room.settings.timer, 0);
c.ana.send('settings', { patch: { size: 25 } });
c.ana.send('sit', { team: 'teal', role: 'keeper' }); c.ben.send('sit', { team: 'tangerine', role: 'keeper' });
c.cy.send('sit', { team: 'teal', role: 'crew' }); c.dee.send('sit', { team: 'tangerine', role: 'crew' });
await until(() => c.ana.room.members.filter((m) => m.seat).length === 4, 'seats');
c.eve.send('sit', { team: 'teal', role: 'keeper' }); await until(() => c.eve.errors.length, 'one keeper');

const keepers = { teal: c.ana, tangerine: c.ben }, crews = { teal: c.cy, tangerine: c.dee };
async function play(winner) {
  c.ana.send('start');
  await until(() => c.ana.room.game?.phase === 'signal', 'game starts');
  const key = c.ana.room.game.key;
  await until(() => c.eve.room.game?.phase === 'signal', 'spectator sees game');
  for (const n of ['cy', 'dee', 'eve']) assert.ok(c[n].room.game.key.every((k) => k === null), `${n} must not see the key`);
  while (c.ana.room.game.phase !== 'over') {
    const g = c.ana.room.game, t = g.turn;
    keepers[t].send('signal', { word: 'qqzz' + g.log.length, count: 0 });
    await until(() => crews[t].room.game.phase === 'guess', 'signal lands');
    // The winner finds three words a turn; the loser rows into fog.
    for (let n = 0; n < (t === winner ? 3 : 1) && c.ana.room.game.phase === 'guess'; n++) {
      const now = c.ana.room.game, before = now.log.length;
      const pick = key.findIndex((k, i) => k === (t === winner ? winner : 'fog') && !now.revealed[i]);
      crews[t].send('mark', { i: pick });
      await until(() => c.eve.room.marks[pick], 'mark shows');
      crews[t].send('guess', { i: pick });
      await until(() => c.ana.room.game.log.length > before && crews[t].room.game.log.length > before, 'guess lands');
    }
    if (c.ana.room.game.phase === 'guess') { crews[t].send('pass'); await until(() => c.ana.room.game.turn !== t, 'pass'); }
    await sleep(5);
  }
  await until(() => c.eve.room.deltas, 'ratings arrive');
  assert.equal(c.ana.room.game.winner, winner);
}
try { await play('teal'); } catch (e) { console.log(names.map((n) => [n, c[n].errors])); throw e; }

const board = await c.ana.api('GET', '/leaderboard');
const get = (n) => board.players.find((p) => p.username === user(n));
assert.equal(board.players.length, 2);
assert.equal(get('ana').keeper.rating, 1016); assert.equal(get('ana').crew.games, 0);
assert.equal(get('ben').keeper.rating, 984); assert.equal(get('ana').keeper.found, 9 - (c.ana.room.game.first === 'teal' ? 0 : 1));
const h = await c.ana.api('GET', `/players/${user('ben')}`);
assert.deepEqual(h.headToHead, { against: { games: 1, wins: 1 }, keeperDuel: { games: 1, wins: 1 }, crewDuel: { games: 0, wins: 0 }, together: { games: 0, wins: 0 } });
assert.equal(h.history[0].won, false);

// calling off needs both sides, and changes no rating
c.ana.send('start'); await until(() => c.ana.room.game.phase === 'signal', 'rematch');
c.ana.send('callOff'); await until(() => c.dee.room.callOff === 'teal', 'asked');
c.cy.send('callOff'); await sleep(100); assert.equal(c.ana.room.game.phase, 'signal');
c.dee.send('callOff'); await until(() => c.ana.room.game.phase === 'over', 'agreed');
assert.equal(c.ana.room.game.winner, null);

// conceding
c.ana.send('start'); await until(() => c.ana.room.game.phase === 'signal', 'third');
c.cy.send('concede'); await until(() => c.cy.errors.some((e) => /Clue-giver can concede/.test(e)), 'crew cannot concede');
c.ana.send('chat', { text: 'psst' }); await until(() => c.ana.errors.some((e) => /quiet/.test(e)), 'keeper muted');
c.ana.send('concede'); await until(() => c.ana.room.deltas, 'conceded');
assert.equal(c.ana.room.game.winner, 'tangerine');

// kick
c.ana.send('kick', { userId: c.eve.room.you }); await until(() => c.eve.closed === 4004, 'kicked');
for (const n of names) c[n].ws.close();
await sleep(300);
assert.ok(!(await c.ben.api('GET', '/parties')).parties.some((p) => p.code === code), 'empty party is not listed');
console.log('e2e passed');
process.exit(0);
