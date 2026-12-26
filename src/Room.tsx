import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { GameView, LogEntry, Member, RoomView, Seat, Settings, Team } from '../shared/types.ts';
import { LABEL, other, TEAMS } from '../shared/types.ts';
import { signalProblem } from '../shared/engine.ts';
import { PACKS, parseCustomWords, pool } from '../shared/words.ts';
import { Avatar, Choice, Link, plural, share, signed, useCountdown, useRoom, useSession, type Send } from './lib.tsx';
import { TileCard } from './Tile.tsx';
import { RulesBody } from './Home.tsx';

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

function PartyPill({ room }: { room: RoomView }) {
  return <button type="button" className="pill" onClick={() => share(`${location.origin}/r/${room.code}`, 'Join my Fogbound party')} aria-label={`Invite to party ${room.code}`}>
    <b className="code">{room.code}</b> Invite
  </button>;
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  return <div className="sheet-backdrop" onClick={onClose}>
    <div className="sheet glass" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
      <div className="sheet-head"><h3>{title}</h3><button type="button" className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
      {children}
    </div>
  </div>;
}

// ---------- lobby ----------

/** Why the host can't start yet, or null. Mirrors the server's own check. */
function notReady(room: RoomView): string | null {
  const seats = room.members.flatMap((m) => (m.seat ? [m.seat] : []));
  const has = (t: Team, r: Seat['role']) => seats.some((s) => s.team === t && s.role === r);
  const full = TEAMS.filter((t) => has(t, 'keeper') && has(t, 'crew'));
  const empty = TEAMS.filter((t) => !seats.some((s) => s.team === t));
  if (full.length === 0 || full.length + empty.length < 2) return 'Each team needs a Spymaster and at least one Operative. Only two or three of you? Leave one team empty and race the ghost team.';
  const n = pool(room.settings.packs, room.settings.customWords).length;
  return n < room.settings.size ? `This board needs ${room.settings.size} words and you have ${n}. Pick a pack or add words.` : null;
}

function Lobby({ room, send }: { room: RoomView; send: Send }) {
  const host = room.hostId === room.you;
  const problem = notReady(room);
  const me = room.members.find((m) => m.id === room.you)!;
  const ghost = !problem && TEAMS.find((t) => !room.members.some((m) => m.seat?.team === t));
  const watching = room.members.filter((m) => !m.seat);
  return <div className="lobby">
    <header className="room-top">
      <div className="room-top-left"><PartyPill room={room} /><Link className="pill" to="/">Home</Link></div>
      <div className="room-top-right"><Link className="pill" to="/rules">How to play</Link></div>
    </header>
    <div className="spectators">
      {watching.length > 0 ? <>
        <span className="spec-label">Spectators</span>
        {watching.map((m) => <span key={m.id} className={`spec ${m.online ? '' : 'away'}`}>
          <Avatar seed={m.id} size="sm" /><span className="plate">{m.name}{m.id === room.you && ' (you)'}</span>
          {host && m.id !== room.you && <button type="button" className="x" onClick={() => confirm(`Remove ${m.name} from this party?`) && send({ type: 'kick', userId: m.id })} aria-label={`Remove ${m.name}`}>×</button>}
        </span>)}
      </> : <span className="spec-label quiet">Pick a role below to take a seat</span>}
      {me.seat && <button type="button" className="link leave-seat" onClick={() => send({ type: 'stand' })}>Leave my seat</button>}
    </div>
    <div className="lobby-grid">
      <TeamColumn team="tangerine" room={room} send={send} host={host} me={me} />
      <SettingsPanel room={room} send={send} host={host} />
      <TeamColumn team="teal" room={room} send={send} host={host} me={me} />
    </div>
    <div className="startbar">
      {host ? <button type="button" className="primary big" disabled={!!problem} onClick={() => send({ type: 'start' })}>{ghost ? 'Race the ghost team' : 'Start game'}</button>
        : <div className="waiting-note"><strong>{problem ? 'Getting ready' : `Waiting for ${nameOf(room, room.hostId)} to start`}</strong></div>}
      {problem && <p className="note-msg" role="status">{problem}</p>}
      {!problem && ghost && <p className="note-msg">Nobody is on {LABEL[ghost]}, so a ghost team will play it. This game won’t be rated.</p>}
    </div>
    <div className="lobby-foot"><Chat room={room} send={send} /></div>
  </div>;
}

function TeamColumn({ team, room, send, host, me }: { team: Team; room: RoomView; send: Send; host: boolean; me: Member }) {
  const seated = (role: Seat['role']) => room.members.filter((m) => m.seat?.team === team && m.seat.role === role);
  const card = (role: Seat['role'], title: string, kind: string) => {
    const people = seated(role);
    const mine = me.seat?.team === team && me.seat.role === role;
    return <div className={`role-card ${kind}`}>
      <h3>{title}</h3>
      <div className="seats">
        {people.map((m) => <div key={m.id} className={`seat filled ${m.online ? '' : 'away'}`}>
          <span className="seat-pic">
            <Avatar seed={m.id} size="lg" />
            {m.id === room.hostId && <span className="crown" title="Host" aria-hidden>★</span>}
          </span>
          <span className="plate">{m.name}{m.id === room.you && ' (you)'}</span>
          {host && m.id !== room.you && <button type="button" className="x" onClick={() => confirm(`Remove ${m.name} from this party?`) && send({ type: 'kick', userId: m.id })} aria-label={`Remove ${m.name}`}>×</button>}
        </div>)}
        {people.length === 0 && <span className="empty-seat" aria-hidden>Open seat</span>}
      </div>
      {!mine && <button type="button" className="join" onClick={() => send({ type: 'sit', team, role })} aria-label={`Join ${LABEL[team]} as ${role === 'crew' ? 'Operative' : 'Spymaster'}`}>Join team</button>}
    </div>;
  };
  return <section className={`team-col ${team}`} aria-label={LABEL[team]}>
    <h2 className="team-head">{LABEL[team]} <small>team</small></h2>
    {card('crew', 'Operatives', 'op')}
    {card('keeper', 'Spymasters', 'spy')}
  </section>;
}

const TIMES: [number, string][] = [[0, 'Off'], [60, '1 min'], [90, '1½ min'], [120, '2 min'], [180, '3 min'], [300, '5 min']];
const timeName = (t: number) => TIMES.find(([v]) => v === t)?.[1] ?? 'Off';
const VIS: Record<Settings['visibility'], string> = { link: 'With the link', friends: 'Friends only', public: 'Anyone' };

function SettingsPanel({ room, send, host }: { room: RoomView; send: Send; host: boolean }) {
  const s = room.settings;
  const set = (patch: Partial<Settings>) => send({ type: 'settings', patch });
  const [sheet, setSheet] = useState<null | 'packs' | 'timer'>(null);
  const [words, setWords] = useState(s.customWords.join('\n'));
  const typed = parseCustomWords(words);
  const unsaved = typed.join() !== s.customWords.join();
  const packNames = [...PACKS.filter((p) => s.packs.includes(p.id)).map((p) => p.name), ...(s.customWords.length ? [`${s.customWords.length} of your own`] : [])];
  const summary = packNames.join(', ') || 'Pick some words';
  if (!host) return <section className="settings glass" aria-label="Game settings">
    <h2>Game settings</h2>
    <div className="setting-row static"><span className="setting-label">Board<span className="setting-val">{s.size === 25 ? 'Classic · 25 words' : 'Quick · 16 words'}</span></span></div>
    <div className="setting-row static"><span className="setting-label">Words<span className="setting-val">{summary}</span></span></div>
    <div className="setting-row static"><span className="setting-label">Timer<span className="setting-val">{timeName(s.timer)}</span></span></div>
    <div className="setting-row static"><span className="setting-label">Who can join<span className="setting-val">{VIS[s.visibility]}</span></span></div>
    <div className="setting-row static"><span className="setting-label">Ratings<span className="setting-val">{s.rated ? 'Rated game' : 'Casual game, no rating changes'}</span></span></div>
    {s.lift && <div className="setting-row static"><span className="setting-label">Clear a bystander<span className="setting-val">Each Spymaster may remove one bystander word, once per game</span></span></div>}
    <small className="settings-note">{nameOf(room, room.hostId)} is the host and can change these.</small>
  </section>;
  return <section className="settings glass" aria-label="Game settings">
    <h2>Game settings</h2>
    <div className="segs" role="group" aria-label="Board">
      <button type="button" className="seg" aria-pressed={s.size === 25} onClick={() => set({ size: 25 })}>Classic<small>25 words</small></button>
      <button type="button" className="seg" aria-pressed={s.size === 16} onClick={() => set({ size: 16 })}>Quick<small>16 words</small></button>
    </div>
    <button type="button" className="setting-row as-btn" onClick={() => setSheet('packs')}>
      <span className="ico cards" aria-hidden />
      <span className="setting-label">Word packs<span className="setting-val">{summary}</span></span>
    </button>
    <button type="button" className="setting-row as-btn" onClick={() => setSheet('timer')}>
      <span className="ico clock" aria-hidden />
      <span className="setting-label">Timer<span className="setting-val">{timeName(s.timer)}</span></span>
    </button>
    <div className="setting-row static col">
      <span className="setting-label">Who can join</span>
      <Choice label="Who can join" value={s.visibility} onChange={(visibility) => set({ visibility })} options={[['link', 'Link'], ['friends', 'Friends'], ['public', 'Anyone']]} />
    </div>
    <div className="setting-row static col">
      <span className="setting-label">Ratings</span>
      <Choice label="Ratings" value={+s.rated} onChange={(v) => set({ rated: !!v })} options={[[1, 'Rated'], [0, 'Casual']]} />
    </div>
    <div className="setting-row static col">
      <span className="setting-label">Clear a bystander<span className="setting-val">Each Spymaster may remove one bystander word, once per game</span></span>
      <Choice label="Clear a bystander" value={+s.lift} onChange={(v) => set({ lift: !!v })} options={[[0, 'Off'], [1, 'On']]} />
    </div>
    <div className="outlined-row">
      <button type="button" className="pill soft" disabled={!room.members.some((m) => m.seat)} onClick={() => send({ type: 'reset' })}>Reset teams</button>
      <button type="button" className="pill soft" onClick={() => send({ type: 'shuffle' })}>Randomize teams</button>
    </div>
    <small className="settings-note">This party has its own link. Share the code above to invite more people.</small>
    {sheet === 'packs' && <Sheet title="Word packs" onClose={() => setSheet(null)}>
      <div className="packs">{PACKS.map((p) => { const on = s.packs.includes(p.id); return <button key={p.id} type="button" aria-pressed={on}
        onClick={() => set({ packs: on ? s.packs.filter((x) => x !== p.id) : [...s.packs, p.id] })}><strong>{p.name}</strong><small>{p.about}</small></button>; })}</div>
      <details open={s.customWords.length > 0 || undefined}><summary>Add your own words{s.customWords.length > 0 && ` (${s.customWords.length})`}</summary>
        <label>One per line, or separated by commas<textarea rows={5} value={words} onChange={(e) => setWords(e.target.value)} placeholder={'Grandma\nRoad trip\nThat one café'} /></label>
        <button type="button" disabled={!unsaved} onClick={() => { set({ customWords: typed }); setWords(typed.join('\n')); }}>{unsaved ? `Use ${plural(typed.length, 'word')}` : 'Saved'}</button>
        <small>Turn every pack off to play with only your words.</small></details>
      <div className="sheet-actions"><button type="button" className="primary" onClick={() => setSheet(null)}>Done</button></div>
    </Sheet>}
    {sheet === 'timer' && <Sheet title="Turn timer" onClose={() => setSheet(null)}>
      <div className="seg-grid">{TIMES.map(([t, label]) => <button key={t} type="button" className="seg" aria-pressed={s.timer === t}
        onClick={() => { set({ timer: t }); setSheet(null); }}>{label}</button>)}</div>
      <p className="note">Each phase of a turn gets its own clock. When it runs out, the turn moves on.</p>
    </Sheet>}
  </section>;
}

// ---------- the table ----------

function Table({ room, game: g, send, skew }: { room: RoomView; game: GameView; send: Send; skew: { current: number } }) {
  const [lifting, setLifting] = useState(false);
  const [rules, setRules] = useState(false);
  const [guide, setGuide] = useState(false);
  const job = jobNow(room), seat = g.roster[room.you];
  const canLift = job === 'signal' && g.lift && !g.liftUsed[g.turn] && g.key.some((t, i) => t === 'fog' && !g.revealed[i]);
  useEffect(() => { if (!canLift) setLifting(false); }, [canLift]);
  useEffect(() => { setGuide(false); setRules(false); }, [g.id]);
  const hasMine = job === 'guess' && Object.entries(room.marks).some(([i, ids]) => !g.revealed[Number(i)] && ids.includes(room.you));

  const tap = (i: number) => {
    if (g.revealed[i]) return undefined;
    if (lifting) return g.key[i] === 'fog' ? () => { send({ type: 'lift', i }); setLifting(false); } : undefined;
    return job === 'guess' ? () => send({ type: 'mark', i }) : undefined;
  };
  return <>
    <main className={`table ${seat?.role === 'keeper' ? 'knows' : ''} ${g.phase === 'over' ? 'over' : ''}`} data-turn={g.phase === 'over' ? 'over' : g.turn}>
      <header className="room-top topbar">
        <div className="room-top-left"><PartyPill room={room} /><Link className="pill" to="/">Home</Link></div>
        <div className="room-top-right">
          {seat && <span className="pill tag">{LABEL[seat.team]} · {LABEL[seat.role]}</span>}
          <button type="button" className="pill" onClick={() => setGuide((v) => !v)} aria-expanded={guide}>Quick guide</button>
          <button type="button" className="pill" onClick={() => setRules(true)}>Rules</button>
        </div>
      </header>
      <TeamPanel team="tangerine" room={room} game={g} />
      <div className="middle">
        {g.phase === 'over' ? <ResultTitle room={room} game={g} /> : <Prompt room={room} game={g} lifting={lifting} hasMine={hasMine} />}
        <div className="board" style={{ '--cols': g.size === 25 ? 5 : 4 } as object}>
          {g.words.map((w, i) => {
            const marks = room.marks[i] ?? [];
            return <TileCard key={`${g.id}${i}`} word={w} tile={g.key[i]} up={g.revealed[i]} onTap={tap(i)} picking={lifting && g.key[i] === 'fog' && !g.revealed[i]}
              marks={marks.map((id) => ({ name: nameOf(room, id), seed: id }))} mine={marks.includes(room.you)} onUncover={job === 'guess' ? () => send({ type: 'guess', i }) : undefined} />;
          })}
        </div>
        {g.phase === 'over' ? <ResultActions room={room} game={g} send={send} /> : <Signal room={room} game={g} send={send} skew={skew} canLift={canLift} lifting={lifting} setLifting={setLifting} />}
        {g.phase !== 'over' && <Leaving room={room} game={g} send={send} skew={skew} />}
      </div>
      <aside className="side"><Log room={room} game={g} /><Chat room={room} send={send} /></aside>
      <TeamPanel team="teal" room={room} game={g} />
    </main>
    {rules && <div className="modal-backdrop" onClick={() => setRules(false)}>
      <div className="modal rules-modal glass" role="dialog" aria-modal="true" aria-label="Rules" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={() => setRules(false)} aria-label="Close rules">×</button>
        <RulesBody />
      </div>
    </div>}
    {guide && <div className="quickguide glass" role="dialog" aria-label="Quick guide">
      <QuickGuide room={room} game={g} onClose={() => setGuide(false)} />
    </div>}
  </>;
}

function TeamPanel({ team, room, game: g }: { team: Team; room: RoomView; game: GameView }) {
  const people = (role: Seat['role']) => Object.entries(g.roster).filter(([, s]) => s.team === team && s.role === role).map(([id]) => {
    const here = room.members.find((m) => m.id === id)?.online;
    return <div key={id} className={`seat ${here ? '' : 'away'}`}>
      <Avatar seed={id} size="md" />
      <span className="plate">{nameOf(room, id)}</span>
      {!here && <small className="away-tag">away</small>}
    </div>;
  });
  return <section className={`panel ${team} ${g.phase !== 'over' && g.turn === team ? 'active' : ''}`} aria-label={LABEL[team]}>
    <div className="panel-head">
      <h2>{LABEL[team]} <small>team</small></h2>
      <b className="left-count" aria-label={`${g.left[team]} words left`}>{g.left[team]}</b>
    </div>
    {g.ghost === team ? <div className="role-card ghost"><h3>Operatives</h3><p>Ghost team</p></div> : <>
      <div className="role-card op"><h3>Operatives</h3><div className="seats">{people('crew')}</div></div>
      <div className="role-card spy"><h3>Spymasters</h3><div className="seats">{people('keeper')}</div></div>
    </>}
  </section>;
}

function Prompt({ room, game: g, lifting, hasMine }: { room: RoomView; game: GameView; lifting: boolean; hasMine: boolean }) {
  const job = jobNow(room), seat = g.roster[room.you], mine = seat?.team === g.turn;
  const ids = (role: Seat['role']) => Object.entries(g.roster).filter(([, s]) => s.team === g.turn && s.role === role).map(([id]) => id);
  const who = (id: string) => <span className="who" key={id}><Avatar seed={id} size="xs" />{nameOf(room, id)}</span>;
  const spies = ids('keeper'), ops = ids('crew');
  let content: ReactNode;
  if (g.phase === 'signal') {
    if (job === 'signal') content = lifting ? 'Pick a bystander word to clear' : 'Give your Operatives a clue';
    else if (mine && seat?.role === 'crew' && spies.length) content = <>Wait for {who(spies[0])} to give you a clue</>;
    else if (spies.length) content = <>Wait for your turn, {who(spies[0])} is giving a clue</>;
    else content = 'Wait for the clue';
  } else if (job === 'guess') content = hasMine ? 'Tap the check to confirm your choice' : 'Tap on cards you think match the clue';
  else if (mine) content = 'Your Operatives are guessing now';
  else if (ops.length) content = <>Wait for your turn, {who(ops[0])} is guessing now</>;
  else content = 'Wait for the guess';
  return <div className="prompt" role="status">{content}</div>;
}

function Signal({ room, game: g, send, skew, canLift, lifting, setLifting }: {
  room: RoomView; game: GameView; send: Send; skew: { current: number }; canLift: boolean; lifting: boolean; setLifting: (v: boolean) => void;
}) {
  const job = jobNow(room), mine = g.roster[room.you]?.team === g.turn;
  const secs = useCountdown(g.endsAt, skew);
  const clock = secs !== null && <span className={`clock ${secs <= 10 ? 'low' : ''}`} role="timer">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>;
  const who = mine ? 'Your' : LABEL[g.turn];
  if (g.phase === 'signal') {
    if (job === 'signal' && lifting) return <div className={`cluebar ${g.turn}`}>
      <span className="clue-wait">Tap a bystander word on the board to clear it.</span>
      <button type="button" className="pill soft" onClick={() => setLifting(false)}>Never mind</button>
      {clock}
    </div>;
    if (job === 'signal') return <div className={`cluebar ${g.turn}`}>
      <SignalForm key={g.log.length} game={g} send={send} canLift={canLift} onLift={() => setLifting(true)} />
      {clock}
    </div>;
    return <div className={`cluebar ${g.turn} waiting`}>
      <span className="clue-wait" role="status">{mine ? 'Your Operatives are waiting for your clue…' : `Waiting for the ${LABEL[g.turn]} team…`}</span>
      {clock}
    </div>;
  }
  const s = g.signal!;
  return <div className={`cluebar ${g.turn} guess`}>
    <span className="sr" role="status">{who} clue is {s.word}, {s.count ?? 'unlimited'}</span>
    <div className="clue-display"><strong>{s.word}</strong></div>
    <b className="clue-num" title={s.count === null ? 'Unlimited' : undefined}>{s.count ?? '∞'}</b>
    <span className="clue-hint">{job === 'guess' ? (g.guessesLeft === null ? 'Guess as many as you like' : `${plural(g.guessesLeft, 'guess', 'guesses')} left`) : mine ? 'Your team is guessing' : `${who} team is guessing`}</span>
    {job === 'guess' && <button type="button" className="pill soft" disabled={g.guessedThisTurn === 0} title={g.guessedThisTurn ? undefined : 'Guess at least one word first'} onClick={() => send({ type: 'pass' })}>End turn</button>}
    {clock}
  </div>;
}

function SignalForm({ game: g, send, canLift, onLift }: { game: GameView; send: Send; canLift: boolean; onLift: () => void }) {
  const [word, setWord] = useState('');
  const [count, setCount] = useState('');
  const [picking, setPicking] = useState(false);
  const problem = word.trim() ? signalProblem(word, g.words.filter((_, i) => !g.revealed[i])) : null;
  const ready = !!word.trim() && count !== '' && !problem;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) send({ type: 'signal', word, count: count === 'all' ? null : Number(count) });
  };
  const pick = (v: string) => { setCount(v); setPicking(false); };
  return <>
    <form className="signalform" onSubmit={submit}>
      {canLift && <button type="button" className="pill soft clue-extra" onClick={onLift} title="Once per game, remove one bystander word">Clear a bystander</button>}
      <input aria-label="Your one-word clue" placeholder="Your clue" value={word} onChange={(e) => setWord(e.target.value)} required maxLength={30} autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus aria-invalid={!!problem} />
      <button type="button" className={`count-btn${count !== '' ? ' set' : ''}`} aria-label="How many words it points to" aria-haspopup="dialog" onClick={() => setPicking(true)}>{count === '' ? '–' : count === 'all' ? '∞' : count}</button>
      <button type="submit" className="send-btn" aria-label="Give clue" disabled={!ready}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden><path d="M12 4l-1.6 1.6 5.6 5.6H4v2.2h12l-5.6 5.6L12 20.6 20.6 12z" fill="currentColor" /></svg></button>
      {problem && <small className="form-alert" role="alert">{problem}</small>}
    </form>
    {picking && <Sheet title="How many words?" onClose={() => setPicking(false)}>
      <div className="num-grid" role="group" aria-label="Number of words">
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <button key={n} type="button" aria-pressed={count === String(n)} onClick={() => pick(String(n))}>{n}</button>)}
        <button type="button" aria-pressed={count === 'all'} onClick={() => pick('all')}>∞</button>
      </div>
      <p className="note">0 means none of your words. ∞ means as many as you like.</p>
    </Sheet>}
  </>;
}

function ResultTitle({ room, game: g }: { room: RoomView; game: GameView }) {
  const seat = g.roster[room.you], w = g.winner;
  const title = !w ? 'Game called off' : !seat ? `${LABEL[w]} team wins!` : seat.team === w ? 'Your team wins!' : 'Opposing team wins!';
  return <div className={`result prompt ${w ?? 'none'} ${seat && w ? (seat.team === w ? 'win' : 'loss') : ''}`} role="status">
    <strong className="result-title">{title}</strong>
  </div>;
}

function ResultActions({ room, game: g, send }: { room: RoomView; game: GameView; send: Send }) {
  const seat = g.roster[room.you], host = room.hostId === room.you, d = room.deltas?.[room.you];
  const w = g.winner;
  const loser = w && LABEL[other(w)];
  const last = g.log[g.log.length - 1];
  const how = !w ? 'Nobody wins and no ratings change.' : {
    found: 'Every word found.', reef: `${loser} hit the Assassin${last?.t === 'guess' ? ` on ${g.words[last.i]}` : ''}.`,
    concede: `${loser} conceded.`, claim: `${loser} left the game.`, calledoff: '',
  }[g.reason!];
  return <div className="result-actions-wrap">
    <p className="result-how">{how}{g.rated && d && seat && ` You: ${signed(d.overall)} overall, ${signed(d.role)} as ${LABEL[seat.role]}.`}{w && !g.rated && ' Casual game, so ratings stay put.'}</p>
    {host ? <div className="result-actions"><button type="button" className="primary" onClick={() => send({ type: 'start' })}>Play again</button><button type="button" className="pill" onClick={() => send({ type: 'lobby' })}>Change teams</button></div>
      : <p className="result-wait">Waiting for {nameOf(room, room.hostId)} to start the next one</p>}
  </div>;
}

function QuickGuide({ room, game: g, onClose }: { room: RoomView; game: GameView; onClose: () => void }) {
  const job = jobNow(room);
  const tip = job === 'signal'
    ? { title: 'Give your Operatives a clue', body: 'Type one word, pick a number — how many of your team’s words it points to — then press the green arrow. You can’t say a word that is still on the board, or a form of one.' }
    : job === 'guess'
      ? { title: 'Let your team guess', body: 'Tap a card to mark it for your team, then tap the green check to confirm the guess. One of yours keeps the turn going. A bystander or an enemy word ends it. The Assassin loses the game.' }
      : g.phase === 'guess'
        ? { title: 'Stay quiet and watch', body: 'Your Operatives are guessing. Spymasters can’t chat while a game is on. When the turn ends, the board and the clue bar will tell you what to do next.' }
        : { title: 'Waiting for your turn', body: 'Watch the prompt above the board. If you are the Spymaster, you will get a clue box at the bottom. If you are an Operative, wait for your Spymaster’s clue and then tap the cards you think match it.' };
  return <>
    <div className="qg-head"><h3>{tip.title}</h3><button type="button" className="icon-btn" onClick={onClose} aria-label="Close quick guide">×</button></div>
    <p>{tip.body}</p>
    <div className="qg-actions"><button type="button" className="primary" onClick={onClose}>Got it</button></div>
  </>;
}

function Leaving({ room, game: g, send, skew }: { room: RoomView; game: GameView; send: Send; skew: { current: number } }) {
  const seat = g.roster[room.you];
  const wait = useCountdown(room.claimAt, skew);
  if (!seat) return <p className="leaving">You’re watching. Pick a seat when this game ends.</p>;
  const keeperHere = room.members.some((m) => m.online && g.roster[m.id]?.team === seat.team && g.roster[m.id].role === 'keeper');
  if (room.callOff && room.callOff !== seat.team) return <p className="leaving asked"><span>{LABEL[room.callOff]} wants to call this game off. Ratings won’t change.</span>
    <span className="row"><button type="button" className="pill soft" onClick={() => send({ type: 'callOff' })}>Call it off</button><button type="button" className="pill soft" onClick={() => send({ type: 'keepPlaying' })}>Keep playing</button></span></p>;
  return <p className="leaving">
    {wait !== null && (wait ? <span>The other team has left. You can claim the win in {wait}s.</span> : <button type="button" className="pill soft" onClick={() => send({ type: 'claim' })}>Claim the win</button>)}
    {room.callOff ? <><span>Waiting for the other team to agree to call it off.</span><button type="button" className="link" onClick={() => send({ type: 'keepPlaying' })}>Keep playing</button></>
      : <button type="button" className="link" onClick={() => send({ type: 'callOff' })}>{g.ghost ? 'Stop this game' : 'Ask to call it off'}</button>}
    {(seat.role === 'keeper' || !keeperHere) && <button type="button" className="link" onClick={() => confirm('Concede this game? It counts as a loss.') && send({ type: 'concede' })}>Concede</button>}
  </p>;
}

function Log({ room, game: g }: { room: RoomView; game: GameView }) {
  const end = useRef<HTMLOListElement>(null);
  useEffect(() => { end.current?.scrollTo(0, end.current.scrollHeight); }, [g.log.length]);
  const line = (e: LogEntry) => {
    if (e.t === 'ghost') return <>The ghost team found <b>{g.words[e.i]}</b></>;
    if (e.t === 'pass' && !e.by) return <>{LABEL[e.team]} ran out of time</>;
    const who = nameOf(room, e.by!);
    if (e.t === 'signal') return <>{who} gave <b>{e.word} {e.count ?? '∞'}</b></>;
    if (e.t === 'pass') return <>{who} ended the turn</>;
    if (e.t === 'lift') return <>{who} cleared <b>{g.words[e.i]}</b></>;
    return <>{who} picked <b>{g.words[e.i]}</b> <i className={`chip ${e.tile}`}>{LABEL[e.tile]}</i></>;
  };
  return <section className="log glass"><h2>Game log</h2>
    {g.log.length ? <ol ref={end}>{g.log.map((e, i) => <li key={i} className={`${e.team} ${e.t}`}>{line(e)}</li>)}</ol> : <p className="quiet">{LABEL[g.first]} goes first, with one extra word to find.</p>}</section>;
}

function Chat({ room, send }: { room: RoomView; send: Send }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLUListElement>(null);
  const g = room.game, live = !!g && g.phase !== 'over';
  const muted = live && g.roster[room.you]?.role !== 'crew';
  const latest = room.chat[room.chat.length - 1]?.at;
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [latest]);
  return <section className="chat glass"><h2>Chat</h2>
    <ul ref={box}>{room.chat.length ? room.chat.map((c) => <li key={`${c.at}${c.by}`}><b>{c.name}</b> {c.text}</li>) : <li className="quiet">Everyone at the table can read this.</li>}</ul>
    {muted ? <p className="quiet">{g.roster[room.you] ? 'Spymasters stay quiet until the game ends.' : 'Only players can chat while a game is on.'}</p>
      : <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { send({ type: 'chat', text }); setText(''); } }}>
        <input className="grow" aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} autoComplete="off" /><button type="button" onClick={(e) => { e.preventDefault(); const f = e.currentTarget.form; if (text.trim()) { send({ type: 'chat', text }); setText(''); } f?.querySelector('input')?.focus(); }}>Send</button></form>}
  </section>;
}
