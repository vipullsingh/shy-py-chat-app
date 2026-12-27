import { useEffect, useState } from 'react';

import { api, type LimitView } from '../api';
import { ErrorBox } from '../ui';

/** Every limit the server enforces. A stored change applies from the next server restart. */
export function Limits() {
  const [items, setItems] = useState<LimitView[] | null>(null);
  const [pending, setPending] = useState(0);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<unknown>(null);

  const take = (res: { items: LimitView[]; pending: number }) => {
    setItems(res.items);
    setPending(res.pending);
  };
  useEffect(() => {
    api.limits().then(take, setError);
  }, []);

  const shown = (items ?? []).filter((l) => l.key.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      <div className="head">
        <div>
          <h1>Limits</h1>
          <p className="muted">
            A change is stored now and applies from the next server restart.{' '}
            {pending > 0 ? <span className="tag hot">{pending} waiting for a restart</span> : <span className="tag good">Nothing waiting</span>}
          </p>
        </div>
        <input type="text" aria-label="Find a limit" placeholder="Find a limit" style={{ width: 220 }} value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <ErrorBox error={error} />
      {items === null && !error ? <p className="muted">Loading…</p> : null}
      {items !== null && (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th scope="col">Limit</th>
                <th scope="col">Running</th>
                <th scope="col">Default</th>
                <th scope="col">Stored</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <LimitRow key={l.key} limit={l} onSaved={take} onError={setError} />
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="muted">No limit matches.</p>}
        </div>
      )}
    </>
  );
}

function LimitRow({ limit: l, onSaved, onError }: { limit: LimitView; onSaved: (res: { items: LimitView[]; pending: number }) => void; onError: (e: unknown) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const value = Number(text);
  const valid = text.trim() !== '' && Number.isFinite(value) && value >= 0;

  const save = async (next: number | null) => {
    setBusy(true);
    onError(null);
    try {
      onSaved(await api.setLimits({ [l.key]: next }));
      setText('');
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr>
      <td className="mono">{l.key}</td>
      <td>{l.value}</td>
      <td className="muted">{l.default}</td>
      <td>{l.stored === null ? <span className="muted">None</span> : <span className={l.pending ? 'tag hot' : 'tag'}>{l.stored}{l.pending ? ' after restart' : ''}</span>}</td>
      <td>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) void save(value);
          }}
        >
          <input type="text" inputMode="decimal" aria-label={`New value for ${l.key}`} style={{ width: 110 }} value={text} onChange={(e) => setText(e.target.value)} />
          <button disabled={busy || !valid}>Store</button>
          {l.stored !== null && (
            <button type="button" className="link" disabled={busy} onClick={() => void save(null)}>
              Clear
            </button>
          )}
        </form>
      </td>
    </tr>
  );
}
