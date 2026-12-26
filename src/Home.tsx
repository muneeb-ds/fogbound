import { useEffect, useState } from 'react';
import type { Party, Tile } from '../shared/types.ts';
import { api, go, Link, Note, plural, useAction, useLoad, useMe } from './lib.tsx';
import { TileCard } from './Tile.tsx';

// ---------- signed out: one turn you can play right on the page ----------

const DEMO: [string, Tile][] = [
  ['LADDER', 'fog'], ['PANCAKE', 'teal'], ['VOLCANO', 'tangerine'],
  ['CEREAL', 'teal'], ['MIDNIGHT', 'reef'], ['PIANO', 'fog'],
  ['LOBSTER', 'tangerine'], ['GALAXY', 'fog'], ['TOAST', 'teal'],
];

export function Welcome() {
  const [open, setOpen] = useState<number[]>([]);
  const last = open.length ? DEMO[open[open.length - 1]] : null;
  const found = open.filter((i) => DEMO[i][1] === 'teal').length;
  const over = found === 3 || (last !== null && last[1] !== 'teal');
  const say = !last ? 'Three of these words are yours. Tap one.'
    : found === 3 ? 'All three. That is a whole turn of Fogbound.'
    : last[1] === 'teal' ? `${last[0]} is yours. ${3 - found} to go.`
    : last[1] === 'fog' ? `${last[0]} is a bystander. Your turn would end here.`
    : last[1] === 'reef' ? 'That was the Assassin. Hit it and your team loses at once.'
    : `${last[0]} belongs to Blue. You just helped them.`;
  return <main className="page welcome">
    <section>
      <h1>Say one word. Hope they get it.</h1>
      <p className="lead">Blue and Red share a board of words. Your Spymaster knows which ones are yours, and can only say one word and a number to get you there.</p>
      <div className="row"><Link className="button primary big" to="/signup">Create account</Link><Link className="button" to="/rules">How to play</Link></div>
      <p>Free to play. Add your friends and find out who is the better Spymaster, and who makes the better Operative.</p>
    </section>
    <section aria-label="Try a turn">
      <div className="signalbar teal"><span>Your clue</span><strong>BREAKFAST</strong><b className="num">3</b></div>
      <div className="board demo" style={{ '--cols': 3 } as object}>
        {DEMO.map(([word, tile], i) => <TileCard key={word} word={word} tile={open.includes(i) ? tile : null} up={open.includes(i)}
          onTap={over || open.includes(i) ? undefined : () => setOpen([...open, i])} />)}
      </div>
      <p className="say" role="status">{say} {over && <button className="link" onClick={() => setOpen([])}>Try again</button>}</p>
    </section>
  </main>;
}

// ---------- signed in ----------

export function Home() {
  const me = useMe();
  const [busy, act] = useAction();
  const [code, setCode] = useState('');
  const [resume, setResume] = useState<string | null>(null);
  const { data, error, reload } = useLoad<{ parties: Party[] }>('/parties');

  useEffect(() => { const t = setInterval(() => !document.hidden && reload(), 15_000); return () => clearInterval(t); }, [reload]);
  useEffect(() => {
    const last = localStorage.getItem('lastParty');
    if (last) api(`/rooms/${last}`).then(() => setResume(last), () => localStorage.removeItem('lastParty'));
  }, []);

  const start = (visibility: string) => act(async () => go(`/r/${(await api<{ code: string }>('/rooms', { visibility })).code}`));
  return <main className="page home">
    <section className="launch">
      <h1>Hi, {me.name}</h1>
      <div className="row">
        <button className="primary big" disabled={busy} onClick={() => start('link')}>Start a party</button>
        <button className="big" disabled={busy} onClick={() => start('public')}>Start a public party</button>
      </div>
      <form className="row join" onSubmit={(e) => { e.preventDefault(); act(async () => { await api(`/rooms/${code}`); go(`/r/${code}`); }); }}>
        <label htmlFor="code">Have a code?</label>
        <input id="code" value={code} placeholder="ABCDE" maxLength={5} minLength={5} required pattern="[A-Z0-9]{5}" title="Five letters or numbers" autoComplete="off" spellCheck={false}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
        <button disabled={busy}>Join</button>
      </form>
      {resume && <p><Link to={`/r/${resume}`}>Go back to party {resume}</Link></p>}
    </section>

    <section>
      <h2>Open parties</h2>
      {error && <p className="error">{error}</p>}
      {data && (data.parties.length ? <ul className="list">{data.parties.map((p) => <li key={p.code}>
        <div><strong>{p.host}’s party</strong><small>{plural(p.players, 'person', 'people')} here, {p.status === 'playing' ? 'game under way' : 'picking teams'}{p.friend && p.host !== me.name ? ', hosted by a friend' : ''}</small></div>
        <Link className="button" to={`/r/${p.code}`}>{p.status === 'playing' ? 'Watch' : 'Join'}</Link>
      </li>)}</ul> : <Note>No open parties right now. Start a public one and anyone here can join it.</Note>)}
    </section>

    <section>
      <h2>Your ratings</h2>
      <dl className="ratings">
        {([['Overall', me.overall], ['Spymaster', me.keeper], ['Operative', me.crew]] as const).map(([name, r]) => <div key={name}>
          <dt>{name}</dt><dd>{r.rating}</dd><small>{r.games ? `${plural(r.wins, 'win')} in ${plural(r.games, 'game')}` : 'No rated games yet'}</small>
        </div>)}
      </dl>
      <p><Link to="/leaderboard">See how you rank among friends</Link></p>
      <p><Link to="/rules">How to play</Link></p>
    </section>
  </main>;
}

export function RulesBody() {
  return <div className="prose">
    <h1>How to play</h1>
    <p>Two teams, Blue and Red, look at the same board of words. Each team has one <strong>Spymaster</strong> and one or more <strong>Operatives</strong>. The first team to reveal all of its own words wins.</p>
    <div className="board demo four" style={{ '--cols': 4 } as object}>
      <TileCard word="YOURS" tile="teal" up /><TileCard word="THEIRS" tile="tangerine" up /><TileCard word="BYSTANDER" tile="fog" up /><TileCard word="ASSASSIN" tile="reef" up />
    </div>
    <h2>If you are the Spymaster</h2>
    <p>You can see what every word hides. On your turn, give one word and a number. The number is how many words your clue points to: “breakfast 3” means three of your words have to do with breakfast.</p>
    <p>A clue must be a single word, and can’t be a word still on the board or a form of one. Keep a straight face.</p>
    <h2>If you are an Operative</h2>
    <p>Tap a word to mark it so your teammates see what you are thinking. When you are sure, tap the green check to confirm it.</p>
    <ul>
      <li>One of yours: keep going. You get one more guess than the number.</li>
      <li>A bystander, or one of theirs: your turn ends.</li>
      <li>The Assassin: your team loses on the spot.</li>
    </ul>
    <p>You have to guess at least once, and can end the turn any time after that.</p>
    <h2>Fewer than four people</h2>
    <p>Fill one team and leave the other empty. A ghost team plays the empty side and finds one of its words every turn. Finish before it does. These games don’t change ratings.</p>
    <h2>Ratings</h2>
    <p>Everyone starts at 1000. You have three Elo ratings. Overall compares your team’s average with theirs. Your Spymaster rating only moves against the other Spymaster, and your Operative rating only against the other Operatives, so each one answers a simple question: who is better at this job?</p>
    <p>Beating a stronger side earns more. Conceding counts as a loss. If both teams agree to call a game off, nothing changes.</p>
  </div>;
}

export function Rules() {
  return <main className="page prose"><RulesBody /></main>;
}
