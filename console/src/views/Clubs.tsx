import { useState } from 'react';

import { type AdminClub, api, isAdmin } from '../api';
import { Chips, ErrorBox, label, ListFoot, useList, when } from '../ui';

/** Every club with its report record. Leaders moderate their own club; removing a club is an admin's decision. */
export function Clubs() {
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const list = useList((cursor) => api.clubs(status, search, cursor), [status, search]);
  return (
    <>
      <div className="head">
        <div>
          <h1>Clubs</h1>
          <p className="muted">Clubs with the most open reports come first.</p>
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q.trim());
          }}
        >
          <input type="text" aria-label="Club name" placeholder="Club name" style={{ width: 200 }} maxLength={64} value={q} onChange={(e) => setQ(e.target.value)} />
          <button>Search</button>
          <Chips
            value={status}
            onChange={setStatus}
            options={[
              ['active', 'Active'],
              ['deleting', 'Being deleted'],
            ]}
          />
        </form>
      </div>
      {list.items.map((c) => (
        <ClubCard key={c.id} club={c} onDone={() => void list.reload()} />
      ))}
      <ListFoot list={list} empty={search ? 'No club has that name.' : 'No clubs here.'} />
    </>
  );
}

function ClubCard({ club: c, onDone }: { club: AdminClub; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.removeClub(c.id, reason.trim());
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="head" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>{c.name}</h2>
        <div className="row">
          {c.openReports > 0 && <span className="tag danger">{c.openReports} open reports</span>}
          {c.upheldReports > 0 && <span className="tag hot">{c.upheldReports} upheld recently</span>}
          {c.liveRoom && <span className="tag">Room is live</span>}
        </div>
      </div>
      <p className="small muted">
        {label(c.category)} · {label(c.access)} · {c.memberCount} members · led by {c.leaderNickname} (last active {when(c.leaderActiveAt)}) · created{' '}
        {when(c.createdAt)}
      </p>
      <p className="small muted">
        Club ID <span className="mono">{c.id}</span>
      </p>
      {c.status === 'active' && isAdmin() && !open && (
        <button type="button" onClick={() => setOpen(true)}>
          Remove this club
        </button>
      )}
      {open && (
        <>
          <label htmlFor={`c-${c.id}`}>Why it is removed (the leader is told this; the club and its room close at once)</label>
          <textarea id={`c-${c.id}`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} required />
          <ErrorBox error={error} />
          <div className="row" style={{ marginTop: 12 }}>
            <button disabled={busy || reason.trim().length < 3}>Remove club</button>
            <button type="button" className="link" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </form>
  );
}
