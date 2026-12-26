import { StrictMode, useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles.css';
import type { Player } from '../shared/types.ts';
import { api, Avatar, Link, SessionContext, Toasts, usePath, useSession } from './lib.tsx';
import { Auth } from './Auth.tsx';
import { Home, Rules, Welcome } from './Home.tsx';
import { Account, AddFriend, Friends, Leaderboard, Profile } from './People.tsx';
import { RoomPage } from './Room.tsx';

function App() {
  const [session, set] = useState<{ me: Player | null; requests: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    try { set(await api('/me')); setFailed(false); } catch { setFailed(true); }
  }, []);
  useEffect(() => {
    refresh();
    const on = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [refresh]);
  const value = useMemo(() => session && { ...session, refresh }, [session, refresh]);
  if (!value) return failed
    ? <main className="page narrow"><h1>Can’t reach the game</h1><p>Check your internet connection, then try again.</p><button className="primary" onClick={refresh}>Try again</button></main>
    : null;
  return <SessionContext value={value}><Shell /></SessionContext>;
}

function Shell() {
  const { me } = useSession();
  const path = usePath();
  // The lobby and the table bring their own top bar, like a game table should.
  const inRoom = path.startsWith('/r/') && !!me;
  return <>{!inRoom && <Header />}<Page /><Toasts /></>;
}

function Header() {
  const { me, requests } = useSession();
  const path = usePath();
  const tab = (to: string, text: React.ReactNode, n = 0) =>
    <Link to={to} aria-current={path === to ? 'page' : undefined}>{text}{n > 0 && <b className="count" aria-label={`${n} waiting`}>{n}</b>}</Link>;
  return <header className="top">
    <Link to="/" className="brand"><img src="/icon.svg" alt="" width="30" height="30" />Fogbound</Link>
    <nav aria-label="Main">
      {me ? <>{tab('/friends', 'Friends', requests)}{tab('/leaderboard', 'Leaderboard')}{tab('/account', <><Avatar seed={me.id} size="xs" />{me.name}</>)}</>
        : <>{tab('/rules', 'How to play')}{tab('/login', 'Sign in')}</>}
    </nav>
  </header>;
}

function Page() {
  const { me } = useSession();
  const path = usePath();
  const [, first, second = ''] = path.split('/');
  const arg = decodeURIComponent(second);
  if (first === 'rules') return <Rules />;
  if (first === 'r') {
    const code = arg.toUpperCase();
    return me ? <RoomPage key={code} code={code} /> : <Auth start="signup" why={`Party ${code} is waiting. Make an account or sign in to join.`} />;
  }
  if (!me) {
    if (!first) return <Welcome />;
    return <Auth start={first === 'login' ? 'login' : 'signup'} home={first === 'login' || first === 'signup'}
      why={first === 'add' ? `@${arg} wants to be friends. Make an account or sign in to accept.` : undefined} />;
  }
  switch (first) {
    case 'friends': return <Friends />;
    case 'leaderboard': return <Leaderboard />;
    case 'account': return <Account />;
    case 'u': return <Profile key={arg} username={arg} />;
    case 'add': return <AddFriend username={arg} />;
    default: return <Home />;
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
