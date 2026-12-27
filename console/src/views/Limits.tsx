import { useEffect, useState } from 'react';

import { api, type LimitView, type PriceView } from '../api';
import { ErrorBox } from '../ui';

/** Every limit and price list the server enforces. A stored change is in force at once. */
export function Limits() {
  const [items, setItems] = useState<LimitView[] | null>(null);
  const [prices, setPrices] = useState<PriceView[] | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<unknown>(null);

  const take = (res: { items: LimitView[] }) => setItems(res.items);
  useEffect(() => {
    api.limits().then(take, setError);
    api.prices().then((res) => setPrices(res.items), setError);
  }, []);

  const shown = (items ?? []).filter((l) => l.key.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      <div className="head">
        <div>
          <h1>Limits</h1>
          <p className="muted">A change applies at once on this server, and within a minute on any other. No restart is needed.</p>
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
                <th scope="col">Start-up value</th>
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
      <div className="head">
        <div>
          <h2>Prices</h2>
          <p className="muted">
            Each list is replaced whole. Product ids must match the products set up in the App Store and Google Play; the stores charge their own price, the rupee amount here is what
            the app shows. Past purchases are not changed.
          </p>
        </div>
      </div>
      {prices === null && !error ? <p className="muted">Loading…</p> : null}
      {(prices ?? []).map((p) => (
        <PriceList key={p.key} list={p} onSaved={setPrices} onError={setError} />
      ))}
    </>
  );
}

const PRICE_TITLES: Record<string, string> = {
  coinPacks: 'Coin packs',
  plusPlans: 'ShyPy Plus plans',
  promote: 'Topic promotion',
  spendLimits: 'Monthly spending limits offered',
};

const pretty = (rows: unknown[]) => JSON.stringify(rows, null, 2);

function PriceList({ list, onSaved, onError }: { list: PriceView; onSaved: (items: PriceView[]) => void; onError: (e: unknown) => void }) {
  const [text, setText] = useState(pretty(list.value));
  const [busy, setBusy] = useState(false);
  // The server's answer after a save replaces what is in the box.
  useEffect(() => setText(pretty(list.value)), [list.value]);

  let parsed: unknown[] | null = null;
  try {
    const v: unknown = JSON.parse(text);
    if (Array.isArray(v)) parsed = v;
  } catch {
    parsed = null;
  }
  const changed = parsed !== null && pretty(parsed) !== pretty(list.value);

  const save = async (next: unknown[] | null) => {
    setBusy(true);
    onError(null);
    try {
      onSaved((await api.setPrices({ [list.key]: next })).items);
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  const id = `prices-${list.key}`;
  return (
    <div className="card">
      <div className="row">
        <label htmlFor={id}>
          <strong>{PRICE_TITLES[list.key] ?? list.key}</strong> <span className="mono muted">{list.key}</span>
        </label>
        {list.stored ? <span className="tag">Stored by an admin</span> : <span className="tag good">Compiled list</span>}
      </div>
      <textarea id={id} className="mono" rows={Math.min(16, text.split('\n').length + 1)} style={{ width: '100%' }} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      {parsed === null && <p className="muted">This is not a JSON list yet.</p>}
      <div className="row">
        <button disabled={busy || !changed} onClick={() => parsed && void save(parsed)}>
          Store
        </button>
        {list.stored && (
          <button type="button" className="link" disabled={busy} onClick={() => void save(null)}>
            Use the compiled list
          </button>
        )}
      </div>
    </div>
  );
}

function LimitRow({ limit: l, onSaved, onError }: { limit: LimitView; onSaved: (res: { items: LimitView[] }) => void; onError: (e: unknown) => void }) {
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
      <td>{l.stored === null ? <span className="muted">None</span> : <span className="tag">{l.stored}</span>}</td>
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
