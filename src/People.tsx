import { useEffect, useState } from 'react';
import type { HeadToHead, HistoryRow, Player } from '../shared/types.ts';
import { LABEL } from '../shared/types.ts';
import { api, Avatar, Choice, copy, go, Link, Note, percent, plural, share, signed, toast, useAction, useLoad, useMe, useSession } from './lib.tsx';

interface Brief { username: string; name: string }
const Who = ({ p }: { p: Brief }) => <span className="row" style={{ alignItems: 'center', gap: '.55rem' }}><Avatar seed={p.username} size="sm" /><span><strong>{p.name}</strong><br /><small>@{p.username}</small></span></span>;

export function Friends() {
  const me = useMe();
  const { refresh } = useSession();
  const { data, error, reload } = useLoad<{ friends: Player[]; incoming: Brief[]; outgoing: Brief[] }>('/friends');
  const [name, setName] = useState('');
  const [busy, act] = useAction();
  const ask = (username: string) => act(async () => {
    const r = await api<{ relation: string; name: string }>('/friends', { username });
    toast(r.relation === 'friends' ? `You and ${r.name} are friends` : `Request sent to ${r.name}`);
    setName(''); reload(); refresh();
  });
  const drop = (username: string) => act(async () => { await api('/friends/remove', { username }); reload(); refresh(); });
  return <main className="page mid">
    <h1>Friends</h1>
    <form className="row" onSubmit={(e) => { e.preventDefault(); ask(name); }}>
      <label className="grow">Add by username<input value={name} onChange={(e) => setName(e.target.value)} required autoCapitalize="none" autoComplete="off" spellCheck={false} /></label>
      <button className="primary" disabled={busy}>Send request</button>
    </form>
    <p>Or <button className="link" onClick={() => share(`${location.origin}/add/${me.username}`, 'Be my friend on Fogbound')}>share your friend link</button> and anyone who opens it can add you.</p>
    {error && <p className="error">{error}</p>}
    {data && data.incoming.length > 0 && <><h2>Waiting for your answer</h2><ul className="list">{data.incoming.map((p) => <li key={p.username}><Who p={p} />
      <span className="row"><button className="primary" disabled={busy} onClick={() => ask(p.username)}>Accept</button><button disabled={busy} onClick={() => drop(p.username)}>Decline</button></span></li>)}</ul></>}
    {data && <><h2>Your friends</h2>{data.friends.length ? <ul className="list">{data.friends.map((p) => <li key={p.id}><Who p={p} />
      <span className="row"><Link className="button" to={`/u/${p.username}`}>Compare</Link></span></li>)}</ul>
      : <Note>No friends yet. Add someone above and you’ll share a leaderboard.</Note>}</>}
    {data && data.outgoing.length > 0 && <><h2>Sent</h2><ul className="list">{data.outgoing.map((p) => <li key={p.username}><Who p={p} />
      <button disabled={busy} onClick={() => drop(p.username)}>Cancel request</button></li>)}</ul></>}
  </main>;
}

export function AddFriend({ username }: { username: string }) {
  const { refresh } = useSession();
  const { data, error, reload } = useLoad<{ player: Brief; relation: string }>(`/players/${encodeURIComponent(username)}`);
  const [busy, act] = useAction();
  const r = data?.relation;
  useEffect(() => { if (r === 'friends' || r === 'self') { history.replaceState(null, '', r === 'self' ? '/friends' : `/u/${username}`); go(location.pathname); } }, [r, username]);
  return <main className="page narrow">
    {error && <><h1>Nobody here</h1><p>{error}</p></>}
    {data && <><h1>Add {data.player.name}?</h1><p>Friends share a leaderboard and can see each other’s results.</p>
      {r === 'outgoing' ? <Note>Request sent. You’ll be friends as soon as {data.player.name} accepts.</Note>
        : <button className="primary" disabled={busy} onClick={() => act(async () => { await api('/friends', { username }); reload(); refresh(); })}>{r === 'incoming' ? 'Accept request' : 'Send friend request'}</button>}</>}
  </main>;
}

// ---------- leaderboard ----------

type Kind = 'overall' | 'keeper' | 'crew';
const perSignal = (p: Player) => (p.keeper.signals ? (p.keeper.found / p.keeper.signals).toFixed(1) : '–');

export function Leaderboard() {
  const me = useMe();
  const { data, error } = useLoad<{ players: Player[] }>('/leaderboard');
  const [kind, setKind] = useState<Kind>('overall');
  const ranked = (k: Kind) => [...(data?.players ?? [])].sort((a, b) =>
    +!!b[k].games - +!!a[k].games || b[k].rating - a[k].rating || b[k].wins - a[k].wins || a.name.localeCompare(b.name));
  const best = (k: Kind) => ranked(k).find((p) => p[k].games);
  const rows = ranked(kind);
  return <main className="page mid">
    <h1>Leaderboard</h1>
    <div className="best">
      {(['keeper', 'crew'] as const).map((k) => { const b = best(k); return <button key={k} className={k} onClick={() => setKind(k)}>
        <span>Best {LABEL[k]}</span><strong>{b ? (b.id === me.id ? 'You' : b.name) : 'Nobody yet'}</strong>{b && <span>Elo {b[k].rating}</span>}</button>; })}
    </div>
    <Choice label="Rank by" value={kind} onChange={setKind} options={[['overall', 'Overall'], ['keeper', 'Spymasters'], ['crew', 'Operatives']]} />
    {error && <p className="error">{error}</p>}
    {data && <table className="ranks">
      <thead><tr><th>Rank</th><th>Player</th><th>Rating</th><th>Won</th><th>Lost</th>
        {kind === 'keeper' && <th>Words per clue</th>}{kind === 'crew' && <th>Right guesses</th>}</tr></thead>
      <tbody>{rows.map((p, i) => <tr key={p.id} className={p.id === me.id ? 'me' : ''}>
        <td>{p[kind].games ? i + 1 : '–'}</td>
        <th scope="row"><Link to={`/u/${p.username}`}>{p.name}</Link></th>
        <td><b>{p[kind].games ? p[kind].rating : 'New'}</b></td><td>{p[kind].wins}</td><td>{p[kind].games - p[kind].wins}</td>
        {kind === 'keeper' && <td>{perSignal(p)}</td>}{kind === 'crew' && <td>{percent(p.crew.hits, p.crew.guesses)}</td>}
      </tr>)}</tbody>
    </table>}
    {data?.players.length === 1 && <Note>It’s only you so far. <Link to="/friends">Add friends</Link> to have someone to beat.</Note>}
  </main>;
}

// ---------- one player, side by side with you ----------

interface ProfileData { player: Player; relation: string; you?: Player; headToHead?: HeadToHead; history?: HistoryRow[] }

export function Profile({ username }: { username: string }) {
  const { data, error, reload } = useLoad<ProfileData>(`/players/${encodeURIComponent(username)}`);
  const [busy, act] = useAction();
  if (error) return <main className="page narrow"><h1>Not found</h1><p>{error}</p></main>;
  if (!data) return null;
  const { player: p, you, headToHead: h, history, relation } = data;
  if (!history) return <main className="page narrow"><h1>{p.name}</h1><p>Only friends can see each other’s results.</p><Link className="button primary" to={`/add/${username}`}>Add as friend</Link></main>;
  return <main className="page mid">
    <h1>{relation === 'self' ? 'Your results' : `You and ${p.name}`}</h1>
    {you && h ? <>
      <p className="lead">{verdict('Spymaster', you.keeper, p.keeper, p.name)} {verdict('Operative', you.crew, p.crew, p.name)}</p>
      <Versus you={you} them={p} />
      <h2>When you’ve met</h2>
      <ul className="plain">
        <li>{record(h.against, `Against each other, you’ve won`, 'You haven’t played against each other in a rated game.')}</li>
        {h.keeperDuel.games > 0 && <li>{record(h.keeperDuel, 'Spymaster against Spymaster, you’ve won', '')}</li>}
        {h.crewDuel.games > 0 && <li>{record(h.crewDuel, 'Operative against Operative, you’ve won', '')}</li>}
        <li>{record(h.together, 'On the same team, you’ve won', 'You haven’t been on the same team in a rated game.')}</li>
      </ul>
    </> : <Solo p={p} />}
    <h2>{relation === 'self' ? 'Your last games' : `${p.name}’s last games`}</h2>
    {history.length ? <ul className="list history">{history.map((g) => <li key={g.gameId}>
      <div><strong>{g.won ? 'Won' : 'Lost'} as {LABEL[g.role]}</strong>
        <small>{g.teammates.length ? `With ${g.teammates.join(', ')}` : ''}{g.opponents.length ? ` against ${g.opponents.join(', ')}` : ' against the ghost team'}</small></div>
      <div className="right"><b className={g.delta > 0 ? 'gain' : ''}>{g.rated ? signed(g.delta) : 'Casual'}</b><small>{new Date(g.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</small></div>
    </li>)}</ul> : <Note>No finished games yet.</Note>}
    {relation === 'friends' && <p><button className="link" disabled={busy} onClick={() => confirm(`Remove ${p.name} from your friends?`) && act(async () => { await api('/friends/remove', { username }); reload(); })}>Remove friend</button></p>}
  </main>;
}

const record = (r: { games: number; wins: number }, lead: string, none: string) => (r.games ? `${lead} ${r.wins} of ${r.games}.` : none);

function verdict(role: string, you: { rating: number; games: number }, them: { rating: number; games: number }, name: string) {
  if (!you.games || !them.games) return `No verdict on ${role} yet: ${!you.games && !them.games ? 'neither of you has' : !you.games ? 'you haven’t' : `${name} hasn’t`} played it in a rated game.`;
  const d = you.rating - them.rating;
  if (!d) return `You’re level as ${role}.`;
  return d > 0 ? `You’re the better ${role} by ${plural(d, 'point')}.` : `${name} is the better ${role} by ${plural(-d, 'point')}.`;
}

function Versus({ you, them }: { you: Player; them: Player }) {
  const rows: [string, string | number, string | number, number][] = [
    ['Overall rating', you.overall.rating, them.overall.rating, you.overall.rating - them.overall.rating],
    ['Spymaster rating', you.keeper.rating, them.keeper.rating, you.keeper.rating - them.keeper.rating],
    ['Spymaster wins', you.keeper.wins, them.keeper.wins, you.keeper.wins - them.keeper.wins],
    ['Words per clue', perSignal(you), perSignal(them), (parseFloat(perSignal(you)) || 0) - (parseFloat(perSignal(them)) || 0)],
    ['Operative rating', you.crew.rating, them.crew.rating, you.crew.rating - them.crew.rating],
    ['Operative wins', you.crew.wins, them.crew.wins, you.crew.wins - them.crew.wins],
    ['Right guesses', percent(you.crew.hits, you.crew.guesses), percent(them.crew.hits, them.crew.guesses),
      you.crew.hits / (you.crew.guesses || 1) - them.crew.hits / (them.crew.guesses || 1)],
  ];
  return <table className="versus"><thead><tr><th>You</th><td /><th>{them.name}</th></tr></thead>
    <tbody>{rows.map(([name, a, b, d]) => <tr key={name}><td className={d > 0 ? 'ahead' : ''}>{a}</td><th scope="row">{name}</th><td className={d < 0 ? 'ahead' : ''}>{b}</td></tr>)}</tbody></table>;
}

function Solo({ p }: { p: Player }) {
  return <dl className="ratings">
    <div><dt>Overall</dt><dd>{p.overall.rating}</dd><small>{p.overall.wins} won, {p.overall.games - p.overall.wins} lost</small></div>
    <div><dt>Spymaster</dt><dd>{p.keeper.rating}</dd><small>{p.keeper.wins} won, {p.keeper.games - p.keeper.wins} lost<br />{perSignal(p)} words per clue</small></div>
    <div><dt>Operative</dt><dd>{p.crew.rating}</dd><small>{p.crew.wins} won, {p.crew.games - p.crew.wins} lost<br />{percent(p.crew.hits, p.crew.guesses)} right guesses</small></div>
  </dl>;
}

// ---------- account ----------

export function Account() {
  const me = useMe();
  const { refresh } = useSession();
  const [busy, act] = useAction();
  return <main className="page narrow">
    <h1>{me.name}</h1>
    <p>Your username is <strong>@{me.username}</strong>. <button className="link" onClick={() => copy(`${location.origin}/add/${me.username}`, 'Friend link copied')}>Copy friend link</button></p>
    <p><Link to={`/u/${me.username}`}>See your results</Link></p>
    <h2>Display name</h2>
    <form className="row" onSubmit={(e) => { e.preventDefault(); const name = new FormData(e.currentTarget).get('name'); act(async () => { await api('/me/name', { name }); await refresh(); toast('Name saved'); }); }}>
      <input className="grow" name="name" aria-label="Display name" defaultValue={me.name} required maxLength={20} /><button disabled={busy}>Save name</button>
    </form>
    <h2>Password</h2>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; act(async () => { await api('/me/password', Object.fromEntries(new FormData(f))); f.reset(); toast('Password changed. Other devices are signed out.'); }); }}>
      <input type="text" name="username" autoComplete="username" value={me.username} readOnly hidden />
      <label>Current password<input name="current" type="password" required autoComplete="current-password" /></label>
      <label>New password<input name="next" type="password" required minLength={8} autoComplete="new-password" /></label>
      <button disabled={busy}>Change password</button>
    </form>
    <h2>Leaving?</h2>
    <button disabled={busy} onClick={() => act(async () => { await api('/logout', {}); go('/'); await refresh(); })}>Sign out</button>
  </main>;
}
