export type Team = 'tangerine' | 'teal';
export type Role = 'keeper' | 'crew';
/** What a word hides: a team's word, a bystander one, or the assassin that ends the game. */
export type Tile = Team | 'fog' | 'reef';
export type Visibility = 'link' | 'friends' | 'public';

export const TEAMS: Team[] = ['tangerine', 'teal'];
export const other = (t: Team): Team => (t === 'teal' ? 'tangerine' : 'teal');

/**
 * What players see for each team, role and tile. The keys are stored with finished games,
 * so rename things here and leave the keys alone.
 */
export const LABEL = {
  tangerine: 'Blue',
  teal: 'Red',
  keeper: 'Spymaster',
  crew: 'Operative',
  fog: 'Bystander',
  reef: 'Assassin',
} as const;

export interface Settings {
  visibility: Visibility;
  packs: string[];
  customWords: string[];
  /** Seconds per phase; 0 means no timer. */
  timer: number;
  size: 16 | 25;
  rated: boolean;
  /** House rule: each Spymaster may clear one bystander word per game. */
  lift: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  visibility: 'link',
  packs: ['everyday'],
  customWords: [],
  timer: 0,
  size: 25,
  rated: true,
  lift: false,
};

export interface Seat { team: Team; role: Role }

export type LogEntry =
  | { t: 'signal'; team: Team; by: string; word: string; count: number | null }
  | { t: 'guess'; team: Team; by: string; i: number; tile: Tile }
  | { t: 'pass'; team: Team; by: string | null }
  | { t: 'lift'; team: Team; by: string; i: number }
  | { t: 'ghost'; team: Team; i: number };

export type EndReason = 'found' | 'reef' | 'concede' | 'claim' | 'calledoff';

export interface Game {
  id: string;
  size: 16 | 25;
  words: string[];
  key: Tile[];
  revealed: boolean[];
  first: Team;
  turn: Team;
  phase: 'signal' | 'guess' | 'over';
  /** count null = unlimited */
  signal: { word: string; count: number | null } | null;
  /** null = unlimited */
  guessesLeft: number | null;
  guessedThisTurn: number;
  log: LogEntry[];
  winner: Team | null;
  reason: EndReason | null;
  /** Team with nobody in it, played automatically (small groups). */
  ghost: Team | null;
  liftUsed: Record<Team, boolean>;
  roster: Record<string, Seat>;
  rated: boolean;
  timer: number;
  lift: boolean;
  endsAt: number | null;
}

/** The game as one player may see it: tiles they must not know are null. */
export interface GameView extends Omit<Game, 'key'> {
  key: (Tile | null)[];
  left: Record<Team, number>;
}

export interface Member { id: string; username: string; name: string; online: boolean; seat: Seat | null }
export interface ChatLine { by: string; name: string; text: string; at: number }
export interface Delta { overall: number; role: number }

export interface RoomView {
  code: string;
  you: string;
  hostId: string;
  settings: Settings;
  members: Member[];
  game: GameView | null;
  marks: Record<number, string[]>;
  chat: ChatLine[];
  /** Team that asked to call the game off. */
  callOff: Team | null;
  /** When your team may claim the win because the other side left. */
  claimAt: number | null;
  /** Rating changes, once the finished game has been recorded. */
  deltas: Record<string, Delta> | null;
  now: number;
}

export type ClientMsg =
  | { type: 'sit'; team: Team; role: Role }
  | { type: 'stand' }
  | { type: 'reset' }
  | { type: 'shuffle' }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'start' }
  | { type: 'lobby' }
  | { type: 'signal'; word: string; count: number | null }
  | { type: 'mark'; i: number }
  | { type: 'guess'; i: number }
  | { type: 'pass' }
  | { type: 'lift'; i: number }
  | { type: 'concede' }
  | { type: 'callOff' }
  | { type: 'keepPlaying' }
  | { type: 'claim' }
  | { type: 'chat'; text: string }
  | { type: 'kick'; userId: string }
  | { type: 'host'; userId: string };

export type ServerMsg = { type: 'state'; room: RoomView } | { type: 'error'; message: string };

export interface RoleStats { rating: number; wins: number; games: number }
export interface Player {
  id: string;
  username: string;
  name: string;
  overall: RoleStats;
  keeper: RoleStats & { signals: number; found: number };
  crew: RoleStats & { guesses: number; hits: number };
}
export interface HistoryRow {
  gameId: string; at: number; team: Team; role: Role; won: boolean; rated: boolean;
  reason: EndReason; delta: number; ratingAfter: number; teammates: string[]; opponents: string[];
}
export interface HeadToHead {
  /** Games on opposite sides, and how many of them you won. */
  against: { games: number; wins: number };
  keeperDuel: { games: number; wins: number };
  crewDuel: { games: number; wins: number };
  together: { games: number; wins: number };
}
export interface Party {
  code: string; host: string; hostUsername: string; visibility: Visibility;
  status: 'lobby' | 'playing'; players: number; friend: boolean;
}

/** Sent from a room to the directory when a game finishes. */
export interface GameResult {
  id: string; at: number; winner: Team; reason: EndReason; rated: boolean; size: number;
  players: { id: string; seat: Seat; signals: number; found: number; guesses: number; hits: number }[];
}
