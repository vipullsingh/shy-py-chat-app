import { useEffect, useState, useSyncExternalStore } from 'react';

import { api, currentStaff, isAdmin, onSessionChange } from './api';
import { ErrorBox } from './ui';
import { Appeals } from './views/Appeals';
import { Audit } from './views/Audit';
import { CasePage } from './views/Case';
import { Clubs } from './views/Clubs';
import { Crashes } from './views/Crashes';
import { Legal } from './views/Legal';
import { Limits } from './views/Limits';
import { Photos } from './views/Photos';
import { Queue } from './views/Queue';
import { Tickets } from './views/Tickets';
import { Wordlist } from './views/Wordlist';

const pages: [string, string][] = [
  ['queue', 'Report queue'],
  ['appeals', 'Appeals'],
  ['tickets', 'Tickets'],
  ['legal', 'Legal notices'],
  ['photos', 'Photo review'],
  ['clubs', 'Clubs'],
  ['crashes', 'App crashes'],
  ['wordlist', 'Word list'],
  ['limits', 'Limits'],
  ['audit', 'Audit log'],
];

function useHash() {
  return useSyncExternalStore(
    (fn) => {
      window.addEventListener('hashchange', fn);
      return () => window.removeEventListener('hashchange', fn);
    },
    () => window.location.hash.replace(/^#\/?/, '') || 'queue',
  );
}

export function App() {
  const staffId = useSyncExternalStore(onSessionChange, () => currentStaff()?.sub ?? null);
  const route = useHash();
  if (!staffId) return <SignIn />;
  const [page, id] = route.split('/');
  return (
    <div className="shell">
      <nav className="side" aria-label="Console">
        <div className="brand">
          Shy<span>Py</span> console
        </div>
        {pages.filter(([key]) => (key !== 'audit' && key !== 'limits') || isAdmin()).map(([key, text]) => (
          <a key={key} href={`#/${key}`} className={page === key || (key === 'queue' && page === 'case') ? 'nav on' : 'nav'}>
            {text}
          </a>
        ))}
        <div className="spacer" />
        <div className="small muted" style={{ padding: '0 12px 8px' }}>
          Signed in as {currentStaff()?.role}
        </div>
        <button onClick={() => void api.signOut()}>Sign out</button>
      </nav>
      <main className="main">
        {page === 'case' && id ? (
          <CasePage key={id} id={id} />
        ) : page === 'appeals' ? (
          <Appeals />
        ) : page === 'tickets' ? (
          <Tickets />
        ) : page === 'legal' ? (
          <Legal />
        ) : page === 'photos' ? (
          <Photos />
        ) : page === 'clubs' ? (
          <Clubs />
        ) : page === 'wordlist' ? (
          <Wordlist />
        ) : page === 'limits' && isAdmin() ? (
          <Limits />
        ) : page === 'crashes' ? (
          <Crashes />
        ) : page === 'audit' && isAdmin() ? (
          <Audit />
        ) : (
          <Queue />
        )}
      </main>
    </div>
  );
}

function SignIn() {
  const [to, setTo] = useState('');
  const [requestId, setRequestId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    document.title = 'ShyPy console';
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setRefused(false);
    try {
      if (!requestId) {
        const res = await api.startCode(to);
        setRequestId(res.requestId);
        if (res.devCode) setCode(res.devCode); // dev servers return the code; production never does
      } else if (!(await api.verifyCode(requestId, code.trim()))) {
        setRefused(true);
        setRequestId('');
        setCode('');
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="signin">
      <form className="card" onSubmit={submit}>
        <h1>
          Shy<span style={{ color: 'var(--primaryText)' }}>Py</span> console
        </h1>
        <p className="muted">Staff only. Everything you open or decide here is recorded in the audit log.</p>
        {!requestId ? (
          <>
            <label htmlFor="to">Phone number or email of your staff account</label>
            <input id="to" type="text" autoComplete="username" placeholder="+91 98765 43210" value={to} onChange={(e) => setTo(e.target.value)} required />
          </>
        ) : (
          <>
            <label htmlFor="code">Code we sent to {to}</label>
            <input id="code" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required autoFocus />
          </>
        )}
        {refused && (
          <div className="error" role="alert">
            This account does not have staff access. Ask an admin to give it the moderator role.
          </div>
        )}
        <ErrorBox error={error} />
        <div className="row" style={{ marginTop: 16 }}>
          <button className="primary" disabled={busy}>
            {requestId ? 'Sign in' : 'Send code'}
          </button>
          {requestId && (
            <button type="button" className="link" onClick={() => setRequestId('')}>
              Use a different account
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
