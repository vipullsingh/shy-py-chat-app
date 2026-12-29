import { useEffect, useState } from 'react';

import { api, isAdmin } from '../api';
import { ErrorBox } from '../ui';

const split = (text: string) => [...new Set(text.split('\n').map((w) => w.trim().toLowerCase()).filter(Boolean))];

export function Wordlist() {
  const [banned, setBanned] = useState('');
  const [watch, setWatch] = useState('');
  const [saved, setSaved] = useState<{ banned: string; watch: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const admin = isAdmin();

  const show = (res: { words: string[]; watch: string[] }) => {
    const next = { banned: res.words.join('\n'), watch: res.watch.join('\n') };
    setBanned(next.banned);
    setWatch(next.watch);
    setSaved(next);
  };
  useEffect(() => {
    api.wordlist().then(show, setError);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      show(await api.saveWordlist(split(banned), split(watch)));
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
          <p className="muted">One word or phrase per line, 2 to 64 characters. A word in both lists is blocked.</p>
        </div>
      </div>
      <form className="card" onSubmit={submit}>
        {saved === null && !error ? (
          <div className="empty">Loading…</div>
        ) : (
          <div className="cols" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div>
              <label htmlFor="words">Blocked words ({split(banned).length}): text with one of these is refused</label>
              <textarea id="words" style={{ minHeight: 380 }} spellCheck={false} readOnly={!admin} value={banned} onChange={(e) => (setBanned(e.target.value), setDone(false))} />
            </div>
            <div>
              <label htmlFor="watch">Watch words ({split(watch).length}): a topic with one of these is held for review</label>
              <textarea id="watch" style={{ minHeight: 380 }} spellCheck={false} readOnly={!admin} value={watch} onChange={(e) => (setWatch(e.target.value), setDone(false))} />
            </div>
          </div>
        )}
        <ErrorBox error={error} />
        {done && (
          <div className="ok" role="status">
            Saved. The new lists are in force now.
          </div>
        )}
        {admin ? (
          <div className="row" style={{ marginTop: 12 }}>
            <button className="primary" disabled={busy || saved === null || (banned === saved.banned && watch === saved.watch)}>
              Save word list
            </button>
          </div>
        ) : (
          <p className="muted small" style={{ marginTop: 12 }}>
            Only an admin can change the word lists.
          </p>
        )}
      </form>
    </>
  );
}
