import { useState, type FormEvent } from 'react';
import { api, copy, go, useSession } from './lib.tsx';

type Mode = 'signup' | 'login' | 'recover';

export function Auth({ start, why, home }: { start: Mode; why?: string; home?: boolean }) {
  const { refresh } = useSession();
  const [mode, setMode] = useState<Mode>(start);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const out = await api<{ recovery?: string }>(`/${mode}`, Object.fromEntries(new FormData(e.currentTarget)));
      if (out.recovery) setRecovery(out.recovery); else await done();
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  async function done() { if (home) go('/'); await refresh(); }

  if (recovery) return <main className="page narrow">
    <h1>Save your recovery code</h1>
    <p>We don’t ask for an email, so this code is the only way back in if you forget your password. It is shown once.</p>
    <p className="recovery">{recovery}</p>
    <div className="row">
      <button onClick={() => copy(recovery, 'Recovery code copied')}>Copy code</button>
      <button className="primary" onClick={done}>I’ve saved it</button>
    </div>
  </main>;

  const swap = (m: Mode, text: string) => <button type="button" className="link" onClick={() => { setMode(m); setError(''); }}>{text}</button>;
  return <main className="page narrow">
    <h1>{{ signup: 'Create your account', login: 'Sign in', recover: 'Set a new password' }[mode]}</h1>
    {why && <p>{why}</p>}
    <form className="stack" onSubmit={submit} key={mode}>
      <label>Username
        <input name="username" required minLength={3} maxLength={16} pattern="[A-Za-z0-9_]+" title="Letters, numbers and underscores" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
        {mode === 'signup' && <small>Letters, numbers and underscores. Friends find you by this.</small>}
      </label>
      {mode === 'signup' && <label>Display name
        <input name="name" maxLength={20} autoComplete="nickname" /><small>Optional. This is what people see at the table.</small></label>}
      {mode === 'recover' && <label>Recovery code
        <input name="recovery" required autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX" /></label>}
      <label>{mode === 'recover' ? 'New password' : 'Password'}
        <input name="password" type="password" required minLength={mode === 'login' ? 1 : 8} maxLength={200} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        {mode !== 'login' && <small>At least 8 characters.</small>}
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{{ signup: 'Create account', login: 'Sign in', recover: 'Set new password' }[mode]}</button>
    </form>
    <p className="alt">
      {mode === 'signup' ? <>Already have an account? {swap('login', 'Sign in')}</>
        : <>New here? {swap('signup', 'Create an account')}{mode === 'login' && <><br />Forgot your password? {swap('recover', 'Use your recovery code')}</>}</>}
    </p>
  </main>;
}
