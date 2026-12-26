import type { EndReason, Game, GameResult, GameView, Seat, Settings, Team, Tile } from './types.ts';
import { other, TEAMS } from './types.ts';

/** A rule was broken; the message is shown to the player as is. */
export class RuleError extends Error {}

export type Random = () => number;

export function shuffle<T>(items: readonly T[], rand: Random = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The team that goes first has one more word to find. */
const LAYOUT = {
  25: { first: 9, second: 8, reef: 1 },
  16: { first: 6, second: 5, reef: 1 },
} as const;

export function newGame(opts: {
  id: string; words: string[]; roster: Record<string, Seat>;
  settings: Pick<Settings, 'size' | 'timer' | 'rated' | 'lift'>;
  now: number; rand?: Random;
}): Game {
  const { id, words, roster, settings, now, rand = Math.random } = opts;
  if (words.length !== settings.size) throw new RuleError('Not enough words for this board.');
  const ghost = ghostTeam(roster);
  // An automatic team never opens, so real players always get the first turn.
  const first = ghost ? other(ghost) : TEAMS[Math.floor(rand() * 2)];
  const n = LAYOUT[settings.size];
  const key: Tile[] = [
    ...Array<Tile>(n.first).fill(first),
    ...Array<Tile>(n.second).fill(other(first)),
    ...Array<Tile>(n.reef).fill('reef'),
  ];
  while (key.length < settings.size) key.push('fog');
  return {
    id, words, roster, first, ghost,
    size: settings.size,
    key: shuffle(key, rand),
    revealed: Array(settings.size).fill(false),
    turn: first,
    phase: 'signal',
    signal: null,
    guessesLeft: null,
    guessedThisTurn: 0,
    log: [],
    winner: null,
    reason: null,
    liftUsed: { tangerine: false, teal: false },
    rated: settings.rated && !ghost,
    timer: settings.timer,
    lift: settings.lift,
    endsAt: settings.timer ? now + settings.timer * 1000 : null,
  };
}

const complete = (seats: Seat[], team: Team) =>
  seats.some((s) => s.team === team && s.role === 'keeper') &&
  seats.some((s) => s.team === team && s.role === 'crew');

/** The empty side in a one-team game, or null when both sides are filled. Throws if nobody can play. */
export function ghostTeam(roster: Record<string, Seat>): Team | null {
  const seats = Object.values(roster);
  const ready = TEAMS.filter((t) => complete(seats, t));
  if (ready.length === 2) return null;
  if (ready.length === 1) {
    const rest = other(ready[0]);
    if (!seats.some((s) => s.team === rest)) return rest;
  }
  throw new RuleError('Each team needs a Spymaster and at least one Operative.');
}

export const left = (g: Pick<Game, 'key' | 'revealed'>, team: Team) =>
  g.key.filter((t, i) => t === team && !g.revealed[i]).length;

function actor(g: Game, userId: string, role: Seat['role'], phase: Game['phase']): Seat {
  if (g.phase === 'over') throw new RuleError('This game is over.');
  const seat = g.roster[userId];
  if (!seat) throw new RuleError('You are watching this game.');
  if (seat.team !== g.turn) throw new RuleError('It is the other team’s turn.');
  if (seat.role !== role) throw new RuleError(role === 'keeper' ? 'Only the Spymaster can do that.' : 'Only Operatives can do that.');
  if (g.phase !== phase) throw new RuleError(phase === 'guess' ? 'Wait for your clue.' : 'You have already given a clue.');
  return seat;
}

const norm = (w: string) => w.normalize('NFKC').toLocaleUpperCase('en').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const singular = (w: string) => (w.length > 3 ? w.replace(/(?<=[SXZ]|CH|SH)ES$|(?<!S)S$/u, '') : w);

/** Why this clue is not allowed, or null when it is fine. */
export function signalProblem(raw: string, hiddenWords: string[]): string | null {
  const word = raw.trim();
  if (!word) return 'Type a one-word clue.';
  if (/\s/.test(word)) return 'A clue is one word, with no spaces.';
  if (word.length > 30) return 'That clue is too long.';
  const s = norm(word);
  if (!s) return 'A clue needs letters or numbers.';
  for (const w of hiddenWords) {
    const b = norm(w);
    const same = singular(s) === singular(b);
    const nested = Math.min(s.length, b.length) >= 4 && (s.includes(b) || b.includes(s));
    if (same || nested) return `Too close to “${w}”, which is still on the board.`;
  }
  return null;
}

export function sendSignal(g: Game, userId: string, raw: string, count: number | null, now: number) {
  const { team } = actor(g, userId, 'keeper', 'signal');
  const problem = signalProblem(raw, g.words.filter((_, i) => !g.revealed[i]));
  if (problem) throw new RuleError(problem);
  if (count !== null && (!Number.isInteger(count) || count < 0 || count > 9)) throw new RuleError('Pick a number from 0 to 9.');
  const word = raw.trim().toLocaleUpperCase('en');
  g.signal = { word, count };
  g.phase = 'guess';
  // One extra guess on top of the number; 0 and unlimited have no cap.
  g.guessesLeft = count ? count + 1 : null;
  g.guessedThisTurn = 0;
  g.log.push({ t: 'signal', team, by: userId, word, count });
  resetClock(g, now);
}

export function guess(g: Game, userId: string, i: number, now: number, rand?: Random) {
  const { team } = actor(g, userId, 'crew', 'guess');
  if (!Number.isInteger(i) || i < 0 || i >= g.size) throw new RuleError('That word is not on the board.');
  if (g.revealed[i]) throw new RuleError('That word is already revealed.');
  const tile = g.key[i];
  g.revealed[i] = true;
  g.guessedThisTurn++;
  g.log.push({ t: 'guess', team, by: userId, i, tile });
  if (tile === 'reef') return finish(g, other(team), 'reef');
  for (const t of TEAMS) if (left(g, t) === 0) return finish(g, t, 'found');
  if (tile !== team) return endTurn(g, now, rand);
  if (g.guessesLeft !== null && --g.guessesLeft === 0) endTurn(g, now, rand);
}

export function pass(g: Game, userId: string, now: number, rand?: Random) {
  const { team } = actor(g, userId, 'crew', 'guess');
  if (g.guessedThisTurn === 0) throw new RuleError('Guess at least one word before ending the turn.');
  g.log.push({ t: 'pass', team, by: userId });
  endTurn(g, now, rand);
}

export function liftFog(g: Game, userId: string, i: number) {
  if (!g.lift) throw new RuleError('Clearing bystander words is switched off for this game.');
  const { team } = actor(g, userId, 'keeper', 'signal');
  if (g.liftUsed[team]) throw new RuleError('You have already cleared a word this game.');
  if (g.key[i] !== 'fog' || g.revealed[i]) throw new RuleError('Pick a hidden bystander word.');
  g.liftUsed[team] = true;
  g.revealed[i] = true;
  g.log.push({ t: 'lift', team, by: userId, i });
}

export function timeUp(g: Game, now: number, rand?: Random) {
  if (g.phase === 'over' || g.endsAt === null || now < g.endsAt) return;
  g.log.push({ t: 'pass', team: g.turn, by: null });
  endTurn(g, now, rand);
}

export function finish(g: Game, winner: Team | null, reason: EndReason) {
  g.phase = 'over';
  g.winner = winner;
  g.reason = reason;
  g.endsAt = null;
}

export function resetClock(g: Game, now: number) {
  g.endsAt = g.timer && g.phase !== 'over' ? now + g.timer * 1000 : null;
}

function endTurn(g: Game, now: number, rand: Random = Math.random) {
  g.turn = other(g.turn);
  g.phase = 'signal';
  g.signal = null;
  g.guessesLeft = null;
  g.guessedThisTurn = 0;
  if (g.turn === g.ghost) {
    // The ghost team reveals one of its own words, then play returns.
    const own = g.key.flatMap((t, i) => (t === g.ghost && !g.revealed[i] ? [i] : []));
    const i = own[Math.floor(rand() * own.length)];
    g.revealed[i] = true;
    g.log.push({ t: 'ghost', team: g.turn, i });
    if (own.length === 1) return finish(g, g.turn, 'found');
    g.turn = other(g.turn);
  }
  resetClock(g, now);
}

/** Hide everything this player must not know. Only seated Spymasters see the key before the end. */
export function viewFor(g: Game, userId: string): GameView {
  const seesAll = g.phase === 'over' || g.roster[userId]?.role === 'keeper';
  return {
    ...g,
    key: g.key.map((t, i) => (seesAll || g.revealed[i] ? t : null)),
    left: { tangerine: left(g, 'tangerine'), teal: left(g, 'teal') },
  };
}

/** Per-player tallies for the record books. Null for a game that was called off. */
export function resultOf(g: Game, at: number): GameResult | null {
  if (!g.winner || !g.reason) return null;
  return {
    id: g.id, at, winner: g.winner, reason: g.reason, rated: g.rated, size: g.size,
    players: Object.entries(g.roster).map(([id, seat]) => {
      const guesses = g.log.filter((e) => e.t === 'guess' && e.by === id) as { tile: Tile }[];
      const keeper = seat.role === 'keeper';
      return {
        id, seat,
        signals: g.log.filter((e) => e.t === 'signal' && e.by === id).length,
        found: keeper ? g.log.filter((e) => e.t === 'guess' && e.team === seat.team && e.tile === seat.team).length : 0,
        guesses: guesses.length,
        hits: guesses.filter((e) => e.tile === seat.team).length,
      };
    }),
  };
}
