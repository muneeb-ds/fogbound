// Things that only happen with time: turn timer, host leaving, ghost ship. Takes about 65 seconds.
import assert from 'node:assert/strict';
const BASE = process.env.BASE ?? 'http://localhost:8787';
const run = Math.random().toString(36).slice(2, 7);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function person(n) {
  const r = await fetch(`${BASE}/api/signup`, { method: 'POST', headers: { origin: BASE }, body: JSON.stringify({ username: `${n}_${run}`, password: 'correct horse' }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const p = {
    cookie, errors: [], send: (type, rest) => p.ws.send(JSON.stringify({ type, ...rest })),
    async join(code) {
      p.room = null;
      p.ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/rooms/${code}/ws`, { headers: { origin: BASE, cookie } });
      p.ws.onmessage = (e) => { const m = JSON.parse(e.data); m.type === 'state' ? (p.room = m.room) : p.errors.push(m.message); };
      await until(() => p.room, 'join');
    },
  };
  return p;
}
async function until(f, what, ms = 5000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (f()) return; throw new Error(`Timed out: ${what}`); }
async function party(...people) {
  const { code } = await (await fetch(`${BASE}/api/rooms`, { method: 'POST', headers: { origin: BASE, cookie: people[0].cookie }, body: '{}' })).json();
  for (const p of people) await p.join(code);
  return code;
}

async function timer() {
  const [a, b] = await Promise.all(['ta', 'tb'].map(person));
  await party(a, b);
  a.send('settings', { patch: { timer: 60, lift: true } });
  a.send('sit', { team: 'teal', role: 'keeper' }); b.send('sit', { team: 'teal', role: 'crew' });
  await until(() => a.room.members.every((m) => m.seat), 'seats');
  a.send('start'); await until(() => a.room.game, 'ghost game');
  assert.equal(a.room.game.ghost, 'tangerine'); assert.equal(a.room.game.rated, false);
  a.send('lift', { i: a.room.game.key.indexOf('fog') }); await until(() => a.room.game.liftUsed.teal, 'lift');
  await until(() => a.room.game.log.some((e) => e.t === 'ghost'), 'time runs out and the ghost plays', 63_000);
  assert.equal(a.room.game.turn, 'teal'); assert.equal(a.room.game.left.tangerine, 7);
  b.send('callOff'); await until(() => a.room.game.phase === 'over', 'one-team game stops at once');
}
async function hostLeaves() {
  const [a, b, c] = await Promise.all(['ha', 'hb', 'hc'].map(person));
  const code = await party(a, b, c);
  c.send('sit', { team: 'teal', role: 'crew' });
  a.ws.close(); await until(() => b.room.members.some((m) => !m.online), 'shown as away');
  await a.join(code); assert.equal(a.room.hostId, a.room.you, 'quick return keeps the party');
  a.ws.close();
  await until(() => b.room.hostId === c.room.you, 'party passes to a seated player', 50_000);
  assert.equal(b.room.members.length, 2);
}
await Promise.all([timer(), hostLeaves()]);
console.log('clock test passed');
process.exit(0);
