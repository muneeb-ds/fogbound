import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { GameView, LogEntry, Member, RoomView, Seat, Settings, Team } from '../shared/types.ts';
import { LABEL, other, TEAMS } from '../shared/types.ts';
import { signalProblem } from '../shared/engine.ts';
import { PACKS, parseCustomWords, pool } from '../shared/words.ts';
import { Choice, Link, plural, share, signed, useCountdown, useRoom, useSession, type Send } from './lib.tsx';
import { TileCard } from './Tile.tsx';

export function RoomPage({ code }: { code: string }) {
  const { room, ended, connected, send, skew } = useRoom(code);
  const { refresh } = useSession();
  const over = room?.game?.phase === 'over';
  const recorded = !!room?.deltas;

  useEffect(() => { if (room) localStorage.setItem('lastParty', code); }, [code, !!room]);
  useEffect(() => { if (recorded) refresh(); }, [recorded, refresh]);

  const turn = room?.game && !over ? room.game.turn : null;
  const myJob = room ? jobNow(room) : null;
  useEffect(() => {
    document.documentElement.dataset.turn = turn ?? '';
    document.title = myJob ? 'Your turn | Fogbound' : 'Fogbound';
    return () => { delete document.documentElement.dataset.turn; document.title = 'Fogbound'; };
  }, [turn, myJob]);

  if (ended) return <main className="page narrow"><h1>This party isn’t open</h1><p>{ended}</p><Link className="button primary" to="/">Back to parties</Link></main>;
  if (!room) return <main className="page narrow"><p role="status">Joining party {code}…</p></main>;
  return <>
    {!connected && <p className="offline" role="status">Connection lost. Reconnecting…</p>}
    {room.game ? <Table room={room} game={room.game} send={send} skew={skew} /> : <Lobby room={room} send={send} />}
  </>;
}

const nameOf = (room: RoomView, id: string) => (id === room.you ? 'You' : room.members.find((m) => m.id === id)?.name ?? 'Someone');

/** What the game is waiting for you to do, if anything. */
function jobNow(room: RoomView): 'signal' | 'guess' | null {
  const g = room.game, seat = g?.roster[room.you];
  if (!g || g.phase === 'over' || seat?.team !== g.turn) return null;
  if (seat.role === 'keeper') return g.phase === 'signal' ? 'signal' : null;
  return g.phase === 'guess' ? 'guess' : null;
}

function Invite({ room }: { room: RoomView }) {
  return <div className="invite"><span>Party <strong>{room.code}</strong></span>
    <button onClick={() => share(`${location.origin}/r/${room.code}`, 'Join my Fogbound party')}>Share link</button></div>;
}

// ---------- lobby ----------

/** Why the host can't start yet, or null. Mirrors the server's own check. */
function notReady(room: RoomView): string | null {
  const seats = room.members.flatMap((m) => (m.seat ? [m.seat] : []));
  const has = (t: Team, r: Seat['role']) => seats.some((s) => s.team === t && s.role === r);
  const full = TEAMS.filter((t) => has(t, 'keeper') && has(t, 'crew'));
  const empty = TEAMS.filter((t) => !seats.some((s) => s.team === t));
  if (full.length === 0 || full.length + empty.length < 2) return 'Each team needs a Keeper and at least one Crew. Leave one team empty to race the ghost ship.';
  const n = pool(room.settings.packs, room.settings.customWords).length;
  return n < room.settings.size ? `This board needs ${room.settings.size} words and you have ${n}. Pick a pack or add words.` : null;
}

function Lobby({ room, send }: { room: RoomView; send: Send }) {
  const host = room.hostId === room.you;
  const problem = notReady(room);
  const me = room.members.find((m) => m.id === room.you)!;
  const ghost = !problem && TEAMS.find((t) => !room.members.some((m) => m.seat?.team === t));
  const watching = room.members.filter((m) => !m.seat);
  const person = (m: Member) => <span key={m.id} className={`person ${m.online ? '' : 'away'}`}>{m.name}{m.id === room.you && ' (you)'}{m.id === room.hostId && <small>host</small>}
    {host && m.id !== room.you && <button className="x" onClick={() => confirm(`Remove ${m.name} from this party?`) && send({ type: 'kick', userId: m.id })} aria-label={`Remove ${m.name}`}>×</button>}</span>;
  return <main className="page lobby">
    <div className="bar"><h1>Pick your side</h1><Invite room={room} /></div>
    <div className="sides">{TEAMS.map((t) => {
      const keeper = room.members.find((m) => m.seat?.team === t && m.seat.role === 'keeper');
      const crew = room.members.filter((m) => m.seat?.team === t && m.seat.role === 'crew');
      return <section key={t} className={`side ${t}`} aria-label={LABEL[t]}>
        <h2>{LABEL[t]}</h2>
        <div className="post"><h3>Keeper <small>sends the signals</small></h3>
          {keeper ? person(keeper) : <button onClick={() => send({ type: 'sit', team: t, role: 'keeper' })}>Be the Keeper</button>}</div>
        <div className="post"><h3>Crew <small>uncovers the words</small></h3>
          {crew.map(person)}
          {!(me.seat?.team === t && me.seat.role === 'crew') && <button onClick={() => send({ type: 'sit', team: t, role: 'crew' })}>Join the Crew</button>}</div>
      </section>;
    })}</div>
    <div className="watching">{watching.length > 0 && <><span>Watching:</span>{watching.map(person)}</>}
      {me.seat && <button className="link" onClick={() => send({ type: 'stand' })}>Leave my seat</button>}</div>
    <div className="startbar">
      {host ? <><button className="primary big" disabled={!!problem} onClick={() => send({ type: 'start' })}>{ghost ? 'Race the ghost ship' : 'Start game'}</button>
        <button className="big" onClick={() => send({ type: 'shuffle' })}>Shuffle teams</button></>
        : <strong>{problem ? 'Getting ready' : `Waiting for ${nameOf(room, room.hostId)} to start`}</strong>}
      {problem ? <span>{problem}</span> : ghost && <span>Nobody is on {LABEL[ghost]}, so a ghost ship will play it. This game won’t be rated.</span>}
    </div>
    <div className="under"><SettingsPanel room={room} send={send} host={host} /><Chat room={room} send={send} /></div>
  </main>;
}

const TIMES: [number, string][] = [[0, 'Off'], [60, '1 min'], [90, '1½ min'], [120, '2 min'], [180, '3 min'], [300, '5 min']];

function SettingsPanel({ room, send, host }: { room: RoomView; send: Send; host: boolean }) {
  const s = room.settings;
  const set = (patch: Partial<Settings>) => send({ type: 'settings', patch });
  const [words, setWords] = useState(s.customWords.join('\n'));
  const typed = parseCustomWords(words);
  const unsaved = typed.join() !== s.customWords.join();
  if (!host) return <section className="settings" aria-label="Game settings">
    <h2>What you’re playing</h2>
    <ul className="plain">
      <li>Words from {[...PACKS.filter((p) => s.packs.includes(p.id)).map((p) => p.name), ...(s.customWords.length ? [`the host’s own list of ${s.customWords.length}`] : [])].join(', ') || 'nowhere yet'}</li>
      <li>{s.size} words on the board</li>
      <li>{s.timer ? `${TIMES.find(([t]) => t === s.timer)![1]} per turn` : 'No turn timer'}</li>
      <li>{s.rated ? 'Rated game' : 'Casual game, no rating changes'}</li>
      {s.lift && <li>Each Keeper may clear one fog word</li>}
    </ul>
    <small>{nameOf(room, room.hostId)} is the host and can change these.</small>
  </section>;
  return <section className="settings" aria-label="Game settings">
    <h2>Words</h2>
    <div className="packs">{PACKS.map((p) => { const on = s.packs.includes(p.id); return <button key={p.id} aria-pressed={on}
      onClick={() => set({ packs: on ? s.packs.filter((x) => x !== p.id) : [...s.packs, p.id] })}><strong>{p.name}</strong><small>{p.about}</small></button>; })}</div>
    <details open={s.customWords.length > 0 || undefined}><summary>Add your own words{s.customWords.length > 0 && ` (${s.customWords.length})`}</summary>
      <label>One per line, or separated by commas<textarea rows={5} value={words} onChange={(e) => setWords(e.target.value)} placeholder={'Grandma\nRoad trip\nThat one café'} /></label>
      <button disabled={!unsaved} onClick={() => { set({ customWords: typed }); setWords(typed.join('\n')); }}>{unsaved ? `Use ${plural(typed.length, 'word')}` : 'Saved'}</button>
      <small>Turn every pack off to play with only your words.</small></details>
    <h2>Game</h2>
    <div className="opts">
      <span>Who can join</span><Choice label="Who can join" value={s.visibility} onChange={(visibility) => set({ visibility })} options={[['link', 'With the link'], ['friends', 'Friends'], ['public', 'Anyone']]} />
      <span>Turn timer</span><Choice label="Turn timer" value={s.timer} onChange={(timer) => set({ timer })} options={TIMES} />
      <span>Board</span><Choice label="Board" value={s.size} onChange={(size) => set({ size })} options={[[25, 'Full, 25 words'], [16, 'Quick, 16 words']]} />
      <span>Ratings</span><Choice label="Ratings" value={+s.rated} onChange={(v) => set({ rated: !!v })} options={[[1, 'Rated'], [0, 'Casual']]} />
      <span>Lift the fog<small>Once per game, each Keeper may clear a fog word</small></span><Choice label="Lift the fog" value={+s.lift} onChange={(v) => set({ lift: !!v })} options={[[0, 'Off'], [1, 'On']]} />
    </div>
  </section>;
}

// ---------- the table ----------

function Table({ room, game: g, send, skew }: { room: RoomView; game: GameView; send: Send; skew: { current: number } }) {
  const [lifting, setLifting] = useState(false);
  const job = jobNow(room), seat = g.roster[room.you];
  const canLift = job === 'signal' && g.lift && !g.liftUsed[g.turn] && g.key.some((t, i) => t === 'fog' && !g.revealed[i]);
  useEffect(() => { if (!canLift) setLifting(false); }, [canLift]);

  const tap = (i: number) => {
    if (g.revealed[i]) return undefined;
    if (lifting) return g.key[i] === 'fog' ? () => { send({ type: 'lift', i }); setLifting(false); } : undefined;
    return job === 'guess' ? () => send({ type: 'mark', i }) : undefined;
  };
  return <main className={`table ${seat?.role === 'keeper' ? 'knows' : ''} ${g.phase === 'over' ? 'over' : ''}`}>
    {TEAMS.map((t) => <TeamPanel key={t} team={t} room={room} game={g} />)}
    <div className="middle">
      {g.phase === 'over' ? <Result room={room} game={g} send={send} />
        : <Signal room={room} game={g} send={send} skew={skew} canLift={canLift} lifting={lifting} setLifting={setLifting} />}
      <div className="board" style={{ '--cols': g.size === 25 ? 5 : 4 } as object}>
        {g.words.map((w, i) => {
          const marks = room.marks[i] ?? [];
          return <TileCard key={`${g.id}${i}`} word={w} tile={g.key[i]} up={g.revealed[i]} onTap={tap(i)} picking={lifting && g.key[i] === 'fog' && !g.revealed[i]}
            marks={marks.map((id) => nameOf(room, id))} mine={marks.includes(room.you)} onUncover={job === 'guess' ? () => send({ type: 'guess', i }) : undefined} />;
        })}
      </div>
      {g.phase !== 'over' && <Leaving room={room} game={g} send={send} skew={skew} />}
    </div>
    <aside className="aside"><Log room={room} game={g} /><Chat room={room} send={send} /><Invite room={room} /></aside>
  </main>;
}

function TeamPanel({ team, room, game: g }: { team: Team; room: RoomView; game: GameView }) {
  const people = (role: Seat['role']) => Object.entries(g.roster).filter(([, s]) => s.team === team && s.role === role).map(([id]) => {
    const here = room.members.find((m) => m.id === id)?.online;
    return <li key={id} className={here ? '' : 'away'}>{nameOf(room, id)}{!here && <small> away</small>}</li>;
  });
  return <section className={`panel ${team} ${g.phase !== 'over' && g.turn === team ? 'active' : ''}`} aria-label={LABEL[team]}>
    <div className="score"><h2>{LABEL[team]}</h2><b aria-label={`${g.left[team]} words left`}>{g.left[team]}</b></div>
    {g.ghost === team ? <p>Ghost ship</p> : <><h3>Keeper</h3><ul>{people('keeper')}</ul><h3>Crew</h3><ul>{people('crew')}</ul></>}
  </section>;
}

function Signal({ room, game: g, send, skew, canLift, lifting, setLifting }: {
  room: RoomView; game: GameView; send: Send; skew: { current: number }; canLift: boolean; lifting: boolean; setLifting: (v: boolean) => void;
}) {
  const job = jobNow(room), mine = g.roster[room.you]?.team === g.turn;
  const secs = useCountdown(g.endsAt, skew);
  const clock = secs !== null && <span className={`clock ${secs <= 10 ? 'low' : ''}`} role="timer">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>;
  const who = mine ? 'Your' : LABEL[g.turn];
  if (g.phase === 'signal') return <div className={`signalbar ${g.turn}`}>
    {job === 'signal' ? lifting ? <><span>Pick a fog word to clear away.</span><button onClick={() => setLifting(false)}>Never mind</button></>
      : <SignalForm key={g.log.length} game={g} send={send} extra={canLift && <button type="button" onClick={() => setLifting(true)}>Lift fog</button>} />
      : <span role="status">{who} Keeper is thinking of a signal…</span>}
    {clock}
  </div>;
  const s = g.signal!;
  return <div className={`signalbar ${g.turn}`}>
    <span className="sr" role="status">{who} Keeper signals {s.word}, {s.count ?? 'unlimited'}</span>
    <strong className="flash" key={s.word}>{s.word}</strong><b className="num" title={s.count === null ? 'Unlimited' : undefined}>{s.count ?? '∞'}</b>
    <span className="hint">{job === 'guess' ? (g.guessesLeft === null ? 'Guess as many as you like' : `${plural(g.guessesLeft, 'guess', 'guesses')} left`) : `${who} Crew is guessing`}</span>
    {job === 'guess' && <button disabled={g.guessedThisTurn === 0} title={g.guessedThisTurn ? undefined : 'Guess at least one word first'} onClick={() => send({ type: 'pass' })}>End turn</button>}
    {clock}
  </div>;
}

function SignalForm({ game: g, send, extra }: { game: GameView; send: Send; extra: React.ReactNode }) {
  const [word, setWord] = useState('');
  const [count, setCount] = useState('');
  const problem = word.trim() ? signalProblem(word, g.words.filter((_, i) => !g.revealed[i])) : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!problem) send({ type: 'signal', word, count: count === 'all' ? null : Number(count) });
  };
  return <form className="signalform" onSubmit={submit}>
    <input aria-label="Your one-word signal" placeholder="One-word signal" value={word} onChange={(e) => setWord(e.target.value)} required maxLength={30} autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus aria-invalid={!!problem} />
    <select aria-label="How many words it points to" value={count} onChange={(e) => setCount(e.target.value)} required>
      <option value="" disabled>How many?</option>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n}>{n}</option>)}<option value="0">0 (none of ours)</option><option value="all">Unlimited</option>
    </select>
    <button className="primary" disabled={!!problem}>Send signal</button>{extra}
    {problem && <small role="alert">{problem}</small>}
  </form>;
}

function Result({ room, game: g, send }: { room: RoomView; game: GameView; send: Send }) {
  const seat = g.roster[room.you], host = room.hostId === room.you, d = room.deltas?.[room.you];
  const w = g.winner;
  const loser = w && LABEL[other(w)];
  const last = g.log[g.log.length - 1];
  const how = !w ? 'Nobody wins and no ratings change.' : {
    found: 'Every word found.', reef: `${loser} hit the reef${last?.t === 'guess' ? ` on ${g.words[last.i]}` : ''}.`,
    concede: `${loser} conceded.`, claim: `${loser} left the game.`, calledoff: '',
  }[g.reason!];
  return <div className={`signalbar result ${w ?? 'none'}`} role="status">
    <div><strong>{!w ? 'Game called off' : seat ? (seat.team === w ? 'You win!' : `${LABEL[w]} wins`) : `${LABEL[w]} wins`}</strong>
      <span>{how}{g.rated && d && ` You: ${signed(d.overall)} overall, ${signed(d.role)} as ${LABEL[seat.role]}.`}{w && !g.rated && ' Casual game, so ratings stay put.'}</span></div>
    {host ? <span className="row"><button className="primary" onClick={() => send({ type: 'start' })}>Play again</button><button onClick={() => send({ type: 'lobby' })}>Change teams</button></span>
      : <span>Waiting for {nameOf(room, room.hostId)} to start the next one</span>}
  </div>;
}

function Leaving({ room, game: g, send, skew }: { room: RoomView; game: GameView; send: Send; skew: { current: number } }) {
  const seat = g.roster[room.you];
  const wait = useCountdown(room.claimAt, skew);
  if (!seat) return <p className="leaving">You’re watching. Pick a seat when this game ends.</p>;
  const keeperHere = room.members.some((m) => m.online && g.roster[m.id]?.team === seat.team && g.roster[m.id].role === 'keeper');
  if (room.callOff && room.callOff !== seat.team) return <p className="leaving asked"><span>{LABEL[room.callOff]} wants to call this game off. Ratings won’t change.</span>
    <button onClick={() => send({ type: 'callOff' })}>Call it off</button><button onClick={() => send({ type: 'keepPlaying' })}>Keep playing</button></p>;
  return <p className="leaving">
    {wait !== null && (wait ? <span>The other team has left. You can claim the win in {wait}s.</span> : <button onClick={() => send({ type: 'claim' })}>Claim the win</button>)}
    {room.callOff ? <><span>Waiting for the other team to agree to call it off.</span><button className="link" onClick={() => send({ type: 'keepPlaying' })}>Keep playing</button></>
      : <button className="link" onClick={() => send({ type: 'callOff' })}>{g.ghost ? 'Stop this game' : 'Ask to call it off'}</button>}
    {(seat.role === 'keeper' || !keeperHere) && <button className="link" onClick={() => confirm('Concede this game? It counts as a loss.') && send({ type: 'concede' })}>Concede</button>}
  </p>;
}

function Log({ room, game: g }: { room: RoomView; game: GameView }) {
  const end = useRef<HTMLOListElement>(null);
  useEffect(() => { end.current?.scrollTo(0, end.current.scrollHeight); }, [g.log.length]);
  const line = (e: LogEntry) => {
    if (e.t === 'ghost') return <>The ghost ship found <b>{g.words[e.i]}</b></>;
    if (e.t === 'pass' && !e.by) return <>{LABEL[e.team]} ran out of time</>;
    const who = nameOf(room, e.by!);
    if (e.t === 'signal') return <>{who} signalled <b>{e.word} {e.count ?? '∞'}</b></>;
    if (e.t === 'pass') return <>{who} ended the turn</>;
    if (e.t === 'lift') return <>{who} lifted the fog from <b>{g.words[e.i]}</b></>;
    return <>{who} uncovered <b>{g.words[e.i]}</b> <i className={`chip ${e.tile}`}>{LABEL[e.tile]}</i></>;
  };
  return <section className="log"><h2>Ship’s log</h2>
    {g.log.length ? <ol ref={end}>{g.log.map((e, i) => <li key={i} className={`${e.team} ${e.t}`}>{line(e)}</li>)}</ol> : <p>{LABEL[g.first]} goes first, with one extra word to find.</p>}</section>;
}

function Chat({ room, send }: { room: RoomView; send: Send }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLUListElement>(null);
  const g = room.game, live = !!g && g.phase !== 'over';
  const muted = live && g.roster[room.you]?.role !== 'crew';
  const latest = room.chat[room.chat.length - 1]?.at;
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [latest]);
  return <section className="chat"><h2>Chat</h2>
    <ul ref={box}>{room.chat.length ? room.chat.map((c) => <li key={`${c.at}${c.by}`}><b>{c.name}</b> {c.text}</li>) : <li className="quiet">Everyone at the table can read this.</li>}</ul>
    {muted ? <p className="quiet">{g.roster[room.you] ? 'Keepers stay quiet until the game ends.' : 'Only players can chat while a game is on.'}</p>
      : <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { send({ type: 'chat', text }); setText(''); } }}>
        <input className="grow" aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} autoComplete="off" /><button>Send</button></form>}
  </section>;
}
