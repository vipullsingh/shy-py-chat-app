import { useState } from 'react';

import { api, type LegalNotice } from '../api';
import { Chips, Due, ErrorBox, label, ListFoot, useList, when } from '../ui';

const removable = ['topic', 'comment', 'message', 'club_message', 'photo', 'gift_note'];
const targets = [...removable, 'user', 'club'];

/** Court and government orders. Each has its own short deadline, counted from when it was received. */
export function Legal() {
  const [status, setStatus] = useState('open');
  const [overdue, setOverdue] = useState(0);
  const [adding, setAdding] = useState(false);
  const list = useList(
    async (cursor) => {
      const res = await api.legal(status, cursor);
      setOverdue(res.overdue);
      return res;
    },
    [status],
  );
  return (
    <>
      <div className="head">
        <div>
          <h1>Legal notices</h1>
          <p className="muted">
            Court and government orders must be acted on before their deadline.{' '}
            {overdue > 0 ? <span className="tag danger">{overdue} overdue</span> : <span className="tag good">None overdue</span>}
          </p>
        </div>
        <div className="row">
          <Chips
            value={status}
            onChange={setStatus}
            options={[
              ['open', 'Open'],
              ['done', 'Done'],
            ]}
          />
          {!adding && <button onClick={() => setAdding(true)}>Record a notice</button>}
        </div>
      </div>
      {adding && (
        <AddNotice
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            setStatus('open');
            void list.reload();
          }}
        />
      )}
      {list.items.map((n) => (
        <NoticeCard key={n.id} notice={n} onDone={() => void list.reload()} />
      ))}
      <ListFoot list={list} empty={status === 'open' ? 'No open legal notices.' : 'No closed legal notices yet.'} />
    </>
  );
}

function AddNotice({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [reference, setReference] = useState('');
  const [authority, setAuthority] = useState('');
  const [summary, setSummary] = useState('');
  const [targetType, setTargetType] = useState('');
  const [targetId, setTargetId] = useState('');
  const [received, setReceived] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.addLegal({
        reference: reference.trim(),
        authority: authority.trim(),
        summary: summary.trim(),
        ...(targetType && targetId.trim() ? { targetType, targetId: targetId.trim() } : {}),
        ...(received ? { receivedAt: new Date(received).toISOString() } : {}),
      });
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2 style={{ marginTop: 0 }}>Record a notice</h2>
      <label htmlFor="ln-ref">Reference number on the notice</label>
      <input id="ln-ref" type="text" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} required />
      <label htmlFor="ln-auth">Issued by</label>
      <input id="ln-auth" type="text" maxLength={120} value={authority} onChange={(e) => setAuthority(e.target.value)} required />
      <label htmlFor="ln-sum">What it orders</label>
      <textarea id="ln-sum" maxLength={4000} value={summary} onChange={(e) => setSummary(e.target.value)} required />
      <label htmlFor="ln-when">Received at (leave empty if it arrived just now; the deadline counts from this time)</label>
      <input id="ln-when" type="datetime-local" value={received} onChange={(e) => setReceived(e.target.value)} />
      <label htmlFor="ln-type">What it is about (optional)</label>
      <div className="row">
        <select id="ln-type" value={targetType} onChange={(e) => setTargetType(e.target.value)}>
          <option value="">Not one item</option>
          {targets.map((t) => (
            <option key={t} value={t}>
              {label(t)}
            </option>
          ))}
        </select>
        {targetType && (
          <input type="text" aria-label="ID of the item" placeholder="ID of the item" style={{ width: 320 }} value={targetId} onChange={(e) => setTargetId(e.target.value)} required />
        )}
      </div>
      <ErrorBox error={error} />
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={busy}>
          Save and start the clock
        </button>
        <button type="button" className="link" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function NoticeCard({ notice: n, onDone }: { notice: LegalNotice; onDone: () => void }) {
  const [text, setText] = useState('');
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const canRemove = !!n.targetType && removable.includes(n.targetType);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.closeLegal(n.id, text.trim(), remove);
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="head" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>{n.authority}</h2>
        <div className="row">
          <span className="mono">{n.reference}</span>
          <span className="muted small">Received {when(n.receivedAt)}</span>
          {n.status === 'open' && <Due at={n.dueAt} />}
        </div>
      </div>
      <p className="quote">{n.summary}</p>
      {n.targetType && (
        <p className="small muted">
          About: {label(n.targetType)} <span className="mono">{n.targetId}</span>
        </p>
      )}
      {n.status === 'open' ? (
        <>
          <label htmlFor={`ln-${n.id}`}>What was done</label>
          <textarea id={`ln-${n.id}`} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} required />
          {canRemove && (
            <label className="row" style={{ marginTop: 8 }}>
              <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} /> Also remove this {label(n.targetType!).toLowerCase()} now
            </label>
          )}
          <ErrorBox error={error} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="primary" disabled={busy || text.trim().length < 3}>
              Record and close
            </button>
          </div>
        </>
      ) : (
        <>
          <h3 style={{ marginTop: 16 }}>Done · {when(n.closedAt)}</h3>
          <p className="quote">{n.actionTaken}</p>
        </>
      )}
    </form>
  );
}
