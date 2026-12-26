import { useEffect, useState } from 'react';

import { api } from '../api';
import { ErrorBox } from '../ui';

export function Wordlist() {
  const [text, setText] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api.wordlist().then((res) => {
      const joined = res.words.join('\n');
      setText(joined);
      setSaved(joined);
    }, setError);
  }, []);

  const words = [...new Set(text.split('\n').map((w) => w.trim().toLowerCase()).filter(Boolean))];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const joined = (await api.saveWordlist(words)).words.join('\n');
      setText(joined);
      setSaved(joined);
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="head">
        <div>
          <h1>Word list</h1>
          <p className="muted">Text containing one of these words is refused before it is posted. One word or phrase per line, 2 to 64 characters.</p>
        </div>
      </div>
      <form className="card" onSubmit={submit}>
        {saved === null && !error ? (
          <div className="empty">Loading…</div>
        ) : (
          <>
            <label htmlFor="words">Blocked words ({words.length})</label>
            <textarea id="words" style={{ minHeight: 420 }} spellCheck={false} value={text} onChange={(e) => (setText(e.target.value), setDone(false))} />
          </>
        )}
        <ErrorBox error={error} />
        {done && (
          <div className="ok" role="status">
            Saved. The new list is in force now.
          </div>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <button className="primary" disabled={busy || saved === null || text === saved}>
            Save word list
          </button>
        </div>
      </form>
    </>
  );
}
