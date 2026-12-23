import type { Role, Team } from './types.ts';

export const START_RATING = 1000;
const K = 32;

export interface Rated { id: string; team: Team; role: Role; overall: number; keeper: number; crew: number }

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const change = (mine: number, theirs: number, won: boolean) =>
  Math.round(K * ((won ? 1 : 0) - 1 / (1 + 10 ** ((theirs - mine) / 400))));

/**
 * Overall rating: your team's average against theirs.
 * Role rating: Keepers are measured against the other Keeper, Crew against the other Crew's average,
 * so a Keeper rating says how you do against other Keepers and nothing else.
 */
export function rate(players: Rated[], winner: Team): Record<string, { overall: number; role: number }> {
  const avg = (team: Team, kind: 'overall' | Role) =>
    mean(players.filter((p) => p.team === team && (kind === 'overall' || p.role === kind)).map((p) => p[kind]));
  return Object.fromEntries(players.map((p) => {
    const foe: Team = p.team === 'teal' ? 'tangerine' : 'teal';
    const won = p.team === winner;
    return [p.id, {
      overall: change(avg(p.team, 'overall'), avg(foe, 'overall'), won),
      role: change(avg(p.team, p.role), avg(foe, p.role), won),
    }];
  }));
}
