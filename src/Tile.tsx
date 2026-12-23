import type { Tile } from '../shared/types.ts';
import { LABEL } from '../shared/types.ts';

/** Uncovered words fly a signal flag; each kind has its own pattern, so colour is never the only cue. */
export function TileCard({ word, tile, up, onTap, marks = [], mine, onUncover, picking }: {
  word: string; tile: Tile | null; up: boolean; onTap?: () => void;
  marks?: string[]; mine?: boolean; onUncover?: () => void; picking?: boolean;
}) {
  const label = `${word}${tile ? `, ${LABEL[tile]}` : ''}${up ? ', uncovered' : ''}${marks.length ? `, marked by ${marks.join(', ')}` : ''}`;
  return <div className={`tile ${up ? 'up' : 'down'} ${tile ?? 'unknown'} ${mine ? 'mine' : ''} ${picking ? 'picking' : ''}`} style={{ '--len': Math.max(6, longest(word)) } as object}>
    <button type="button" className="face" disabled={!onTap} onClick={onTap} aria-label={label} aria-pressed={onTap && !picking ? !!mine : undefined}><span lang="en">{word}</span></button>
    {marks.length > 0 && <div className="marks" aria-hidden>{marks.slice(0, 3).map((m, i) => <i key={i}>{m}</i>)}{marks.length > 3 && <i>+{marks.length - 3}</i>}</div>}
    {mine && onUncover && <button type="button" className="uncover" onClick={onUncover} aria-label={`Uncover ${word}`}>Uncover</button>}
  </div>;
}
const longest = (w: string) => Math.max(...w.split(' ').map((p) => p.length));
