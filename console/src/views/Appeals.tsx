import { useState } from 'react';

import { api, type Appeal } from '../api';
import { Due, ErrorBox, label, ListFoot, useList, when } from '../ui';

export function Appeals() {
  const [overdue, setOverdue] = useState(0);
  const list = useList(async (cursor) => {
    const res = await api.appeals(cursor);
    setOverdue(res.overdue);
    return res;
  }, []);
  return (
    <>
      <div className="head">
        <div>
          <h1>Appeals</h1>
          <p className="muted">
            Each appeal is decided by someone other than the moderator who took the action.{' '}
            {overdue > 0 ? <span className="tag danger">{overdue} overdue</span> : <span className="tag good">None overdue</span>}
          </p>
        </div>
      </div>
      {list.items.map((a) => (
        <AppealCard key={a.id} appeal={a} onDone={() => void list.reload()} />
      ))}
      <ListFoot list={list} empty="No appeals are waiting." />
    </>
  );
}

function AppealCard({ appeal: a, onDone }: { appeal: Appeal; onDone: () => void }) {
  const [decision, setDecision] = useState<'upheld' | 'overturned' | ''>('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const x = a.restriction;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decision) return;
    setBusy(true);
    setError(null);
    try {
      await api.decideAppeal(a.id, decision, reply.trim());
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="head" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>
          {a.user.nickname} · {label(x.level)}
        </h2>
        <div className="row">
          <span className="muted small">Sent {when(a.createdAt)}</span>
          <Due at={a.dueAt} />
        </div>
      </div>
      <div className="cols">
        <div>
          <h3>What they wrote</h3>
          <p className="quote">{a.text}</p>
        </div>
        <div>
          <h3>The action</h3>
          <p>
            {x.rule}
            <br />
            <span className="muted small">
              {x.reason} · from {when(x.startsAt)}
              {x.endsAt ? ` to ${when(x.endsAt)}` : ', no end date'}
              {x.features.length ? ` · ${x.features.join(', ')}` : ''}
            </span>
          </p>
          {x.content && <p className="quote small">{x.content}</p>}
        </div>
      </div>
      {a.canDecide ? (
        <>
          <label className="check">
            <input type="radio" name={`d-${a.id}`} checked={decision === 'upheld'} onChange={() => setDecision('upheld')} />
            Keep the action in place
          </label>
          <label className="check">
            <input type="radio" name={`d-${a.id}`} checked={decision === 'overturned'} onChange={() => setDecision('overturned')} />
            Overturn it and lift the action
          </label>
          <label htmlFor={`r-${a.id}`}>Reply to the person: give the specific reason</label>
          <textarea id={`r-${a.id}`} value={reply} onChange={(e) => setReply(e.target.value)} required />
          <ErrorBox error={error} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="primary" disabled={busy || !decision || !reply.trim()}>
              Send decision
            </button>
          </div>
        </>
      ) : (
        <p className="muted">You took this action, so another moderator has to decide the appeal.</p>
      )}
    </form>
  );
}
