import { useState } from 'react';

import { api, type Ticket } from '../api';
import { Chips, Due, ErrorBox, ListFoot, useList, when } from '../ui';

export function Tickets() {
  const [kind, setKind] = useState('grievance');
  const [status, setStatus] = useState('open');
  const [overdue, setOverdue] = useState(0);
  const list = useList(
    async (cursor) => {
      const res = await api.tickets(kind, status, cursor);
      setOverdue(res.overdue);
      return res;
    },
    [kind, status],
  );
  return (
    <>
      <div className="head">
        <div>
          <h1>Tickets</h1>
          <p className="muted">
            Grievances must be answered before their deadline.{' '}
            {overdue > 0 ? <span className="tag danger">{overdue} overdue</span> : <span className="tag good">None overdue</span>}
          </p>
        </div>
        <div className="row">
          <Chips
            value={kind}
            onChange={setKind}
            options={[
              ['grievance', 'Grievances'],
              ['contact', 'Contact'],
              ['', 'All'],
            ]}
          />
          <Chips
            value={status}
            onChange={setStatus}
            options={[
              ['open', 'Open'],
              ['closed', 'Answered'],
            ]}
          />
        </div>
      </div>
      {list.items.map((t) => (
        <TicketCard key={t.id} ticket={t} onDone={() => void list.reload()} />
      ))}
      <ListFoot list={list} empty={status === 'open' ? 'No open tickets.' : 'No answered tickets yet.'} />
    </>
  );
}

function TicketCard({ ticket: t, onDone }: { ticket: Ticket; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.replyTicket(t.id, text.trim());
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="head" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>{t.subject || (t.kind === 'grievance' ? 'Grievance' : 'Contact')}</h2>
        <div className="row">
          <span className="mono">{t.ticket}</span>
          <span className="muted small">{when(t.createdAt)}</span>
          {t.status === 'open' && t.dueAt && <Due at={t.dueAt} />}
        </div>
      </div>
      <p className="quote">{t.text}</p>
      {t.email && <p className="small muted">Contact address they gave: {t.email}</p>}
      {t.status === 'open' ? (
        <>
          <label htmlFor={`t-${t.id}`}>Reply (the person gets it in the app, under My requests)</label>
          <textarea id={`t-${t.id}`} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} required />
          <ErrorBox error={error} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="primary" disabled={busy || !text.trim()}>
              Send reply and close
            </button>
          </div>
        </>
      ) : (
        <>
          <h3 style={{ marginTop: 16 }}>Reply · {when(t.repliedAt)}</h3>
          <p className="quote">{t.reply ?? 'Closed without a written reply.'}</p>
        </>
      )}
    </form>
  );
}
