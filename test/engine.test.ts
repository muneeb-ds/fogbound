import { describe, expect, it } from 'vitest';
import * as E from '../shared/engine.ts';
import { rate } from '../shared/elo.ts';
import { PACKS, parseCustomWords, pool } from '../shared/words.ts';
import { other, type Game, type Seat, type Tile } from '../shared/types.ts';

const roster: Record<string, Seat> = {
  ak: { team: 'tangerine', role: 'keeper' }, ac: { team: 'tangerine', role: 'crew' },
  bk: { team: 'teal', role: 'keeper' }, bc: { team: 'teal', role: 'crew' },
};
const words = Array.from({ length: 25 }, (_, i) => `W${String.fromCharCode(65 + i)}QJ`);
const make = (over: object = {}, seats = roster) => E.newGame({
  id: 'g', words, roster: seats, now: 0, settings: { size: 25, timer: 0, rated: true, lift: true, ...over },
});
const keeper = (g: Game) => (g.turn === 'teal' ? 'bk' : 'ak');
const crew = (g: Game) => (g.turn === 'teal' ? 'bc' : 'ac');
const find = (g: Game, t: Tile) => g.key.findIndex((k, i) => k === t && !g.revealed[i]);

describe('setup', () => {
  it('deals the right tiles, with one extra for the first team', () => {
    const g = make();
    const n = (t: Tile) => g.key.filter((k) => k === t).length;
    expect([n(g.first), n(other(g.first)), n('reef'), n('fog')]).toEqual([9, 8, 1, 7]);
    const s = E.newGame({ id: 's', words: words.slice(0, 16), roster, now: 0, settings: { size: 16, timer: 0, rated: true, lift: false } });
    expect(s.key.filter((k) => k === s.first).length).toBe(6);
    expect(s.key.length).toBe(16);
  });
  it('needs a full team, and refuses a half-filled one', () => {
    const { bc, ...three } = roster;
    expect(() => make({}, three)).toThrow(E.RuleError);
    expect(() => make({}, {})).toThrow(E.RuleError);
  });
});

describe('secrecy', () => {
  it('hides the key from everyone but Keepers until the end', () => {
    const g = make();
    for (const id of ['ac', 'bc', 'stranger']) expect(E.viewFor(g, id).key.every((k) => k === null)).toBe(true);
    expect(E.viewFor(g, 'bk').key).toEqual(g.key);
    E.finish(g, 'teal', 'concede');
    expect(E.viewFor(g, 'ac').key).toEqual(g.key);
  });
});

describe('turns', () => {
  it('enforces turn, role and phase', () => {
    const g = make();
    expect(() => E.guess(g, crew(g), 0, 0)).toThrow(/clue/);
    expect(() => E.sendSignal(g, crew(g), 'sun', 1, 0)).toThrow(/Clue-giver/);
    expect(() => E.sendSignal(g, g.turn === 'teal' ? 'ak' : 'bk', 'sun', 1, 0)).toThrow(/other team/);
    E.sendSignal(g, keeper(g), 'sun', 1, 0);
    expect(() => E.sendSignal(g, keeper(g), 'sun', 1, 0)).toThrow();
    expect(() => E.guess(g, 'nobody', 0, 0)).toThrow(/watching/);
    expect(() => E.pass(g, crew(g), 0)).toThrow(/at least one/);
    for (const i of [-1, 25, 1.5, NaN]) expect(() => E.guess(g, crew(g), i, 0)).toThrow();
  });
  it('gives one extra guess, then hands over', () => {
    const g = make(); const me = g.turn;
    E.sendSignal(g, keeper(g), 'sun', 1, 0);
    E.guess(g, crew(g), find(g, me), 0);
    expect(g.turn).toBe(me);
    E.guess(g, crew(g), find(g, me), 0);
    expect(g.turn).toBe(other(me));
    expect(g.phase).toBe('signal');
  });
  it('does not cap zero or unlimited signals', () => {
    for (const c of [0, null]) {
      const g = make(); const me = g.turn;
      E.sendSignal(g, keeper(g), 'sun', c, 0);
      for (let n = 0; n < 5; n++) E.guess(g, crew(g), find(g, me), 0);
      expect(g.turn).toBe(me);
    }
  });
  it('ends the turn on fog and on the other team’s word', () => {
    for (const miss of ['fog', 'foe'] as const) {
      const g = make(); const me = g.turn;
      E.sendSignal(g, keeper(g), 'sun', 3, 0);
      E.guess(g, crew(g), find(g, miss === 'fog' ? 'fog' : other(me)), 0);
      expect(g.turn).toBe(other(me));
    }
  });
});

describe('endings', () => {
  it('loses on the reef', () => {
    const g = make(); const me = g.turn;
    E.sendSignal(g, keeper(g), 'sun', 3, 0);
    E.guess(g, crew(g), find(g, 'reef'), 0);
    expect([g.phase, g.winner, g.reason]).toEqual(['over', other(me), 'reef']);
    expect(() => E.guess(g, crew(g), 0, 0)).toThrow(/over/);
  });
  it('wins by finding everything', () => {
    const g = make(); const me = g.turn;
    E.sendSignal(g, keeper(g), 'sun', 0, 0);
    while (g.phase !== 'over') E.guess(g, crew(g), find(g, me), 0);
    expect(g.winner).toBe(me);
    const r = E.resultOf(g, 1)!;
    expect(r.players.find((p) => p.id === (me === 'teal' ? 'bk' : 'ak'))).toMatchObject({ signals: 1, found: 9, guesses: 0 });
    expect(r.players.find((p) => p.id === (me === 'teal' ? 'bc' : 'ac'))).toMatchObject({ guesses: 9, hits: 9 });
  });
  it('gives the win away when you uncover their last word', () => {
    const g = make(); const me = g.turn;
    g.key.forEach((k, i) => { if (k === other(me)) g.revealed[i] = true; });
    g.revealed[g.key.indexOf(other(me))] = false;
    E.sendSignal(g, keeper(g), 'sun', 2, 0);
    E.guess(g, crew(g), find(g, other(me)), 0);
    expect(g.winner).toBe(other(me));
  });
});

describe('ghost ship', () => {
  it('plays the empty side, always lets people open, and is never rated', () => {
    for (let n = 0; n < 20; n++) {
      const g = make({}, { ak: roster.ak, ac: roster.ac });
      expect([g.ghost, g.turn, g.rated]).toEqual(['teal', 'tangerine', false]);
      for (let t = 8; t > 0; t--) {
        expect(E.left(g, 'teal')).toBe(t);
        E.sendSignal(g, 'ak', 'sun', 1, 0);
        E.guess(g, 'ac', find(g, 'fog') < 0 ? find(g, 'tangerine') : find(g, 'fog'), 0);
        if (g.phase === 'guess') E.pass(g, 'ac', 0);
      }
      expect([g.phase, g.winner]).toEqual(['over', 'teal']);
    }
  });
});

describe('clock and fog lifting', () => {
  it('passes the turn when time runs out', () => {
    const g = make({ timer: 60 }); const me = g.turn;
    E.timeUp(g, 59_999); expect(g.turn).toBe(me);
    E.timeUp(g, 60_000); expect(g.turn).toBe(other(me));
    expect(g.endsAt).toBe(120_000);
  });
  it('lifts one fog word per Keeper', () => {
    const g = make();
    expect(() => E.liftFog(g, keeper(g), find(g, 'reef'))).toThrow();
    E.liftFog(g, keeper(g), find(g, 'fog'));
    expect(() => E.liftFog(g, keeper(g), find(g, 'fog'))).toThrow(/already/);
    expect(g.phase).toBe('signal');
  });
});

describe('signals', () => {
  it.each([
    ['', false], ['two words', false], ['!!', false], ['garden', false], ['Gardens', false], ['gardener', false],
    ['boxes', false], ['car-pet', false], ['ocean', true], ['café', true], ['karaoke', true], ['x', true], ['carp', false],
  ])('%s → %s', (w, ok) => {
    expect(E.signalProblem(w, ['GARDEN', 'BOX', 'CARPET', 'KAR']) === null).toBe(ok);
  });
});

describe('ratings', () => {
  const p = (id: string, team: 'teal' | 'tangerine', role: 'keeper' | 'crew', r = 1000) => ({ id, team, role, overall: r, keeper: r, crew: r });
  it('is zero-sum for equal teams', () => {
    const d = rate([p('a', 'teal', 'keeper'), p('b', 'teal', 'crew'), p('c', 'tangerine', 'keeper'), p('d', 'tangerine', 'crew')], 'teal');
    expect(d).toEqual({ a: { overall: 16, role: 16 }, b: { overall: 16, role: 16 }, c: { overall: -16, role: -16 }, d: { overall: -16, role: -16 } });
  });
  it('rewards an upset more, and compares Keepers only with Keepers', () => {
    const d = rate([p('a', 'teal', 'keeper', 800), p('b', 'teal', 'crew'), p('c', 'tangerine', 'keeper', 1200), p('d', 'tangerine', 'crew')], 'teal');
    expect(d.a.role).toBeGreaterThan(25);
    expect(d.b.role).toBe(16);
  });
});

describe('word packs', () => {
  it.each(PACKS.map((x) => [x.name, x] as const))('%s is clean', (_, pack) => {
    const dupes = pack.words.filter((w, i) => pack.words.indexOf(w) !== i);
    expect(dupes).toEqual([]);
    expect(pack.words.length).toBeGreaterThan(110);
    for (const w of pack.words) expect(w).toMatch(/^[A-Z][A-Z -]{1,15}$/);
  });
  it('parses pasted words', () => {
    expect(parseCustomWords('cat, dog\n  big   bird \ncat;' + 'x'.repeat(21))).toEqual(['CAT', 'DOG', 'BIG BIRD']);
    expect(pool([], ['A', 'A', 'B'])).toEqual(['A', 'B']);
  });
});
