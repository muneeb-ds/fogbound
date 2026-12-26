import type { Tile } from '../shared/types.ts';
import { LABEL } from '../shared/types.ts';
import { avatarFor } from './lib.tsx';

export interface TileMark { name: string; seed: string }

/** Each kind of word has its own mark as well as its own colour, so colour is never the only cue. */
export function TileCard({ word, tile, up, onTap, marks = [], mine, onUncover, picking }: {
  word: string; tile: Tile | null; up: boolean; onTap?: () => void;
  marks?: TileMark[]; mine?: boolean; onUncover?: () => void; picking?: boolean;
}) {
  const label = `${word}${tile ? `, ${LABEL[tile]}` : ''}${up ? ', revealed' : ''}${marks.length ? `, marked by ${marks.map((m) => m.name).join(', ')}` : ''}`;
  const trap = up && tile === 'reef';
  return <div className={`tile ${up ? 'up' : 'down'} ${tile ?? 'unknown'} ${mine ? 'mine' : ''} ${picking ? 'picking' : ''}`} style={{ '--len': Math.max(6, Math.round(word.length * 0.9)) } as object}>
    <button type="button" className="face" disabled={!onTap} onClick={onTap} aria-label={label} aria-pressed={onTap && !picking ? !!mine : undefined}>
      {trap && <img className="spot" src="/art/assassin.svg" alt="" draggable={false} />}
      <span className="shade" aria-hidden />
      <span className="word" lang="en">{word}</span>
    </button>
    {marks.length > 0 && <div className="marks" aria-hidden>{marks.slice(0, 2).map((m, i) => <i key={i}><img src={avatarFor(m.seed)} alt="" />{m.name}</i>)}{marks.length > 2 && <i>+{marks.length - 2}</i>}</div>}
    {mine && onUncover && <button type="button" className="uncover" onClick={onUncover} aria-label={`Reveal ${word}`}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M5 12.5l4.4 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>}
  </div>;
}

