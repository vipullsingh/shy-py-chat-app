import { useState } from 'react';

import { api, mediaUrl, type PhotoReason, type ReviewPhoto } from '../api';
import { ErrorBox, label, ListFoot, useList, Veil, when } from '../ui';

const reasons: [PhotoReason, string][] = [
  ['nudity', 'Nudity or sexual content'],
  ['minor', 'Shows a person under 18'],
  ['violence', 'Violence or gore'],
  ['other', 'Breaks another rule'],
];

/** Photos the automated check could not clear. Nobody else sees one until it is approved here. */
export function Photos() {
  const [waiting, setWaiting] = useState(0);
  const list = useList(async (cursor) => {
    const res = await api.photos(cursor);
    setWaiting(res.waiting);
    return res;
  }, []);
  return (
    <>
      <div className="head">
        <div>
          <h1>Photo review</h1>
          <p className="muted">
            Held photos stay hidden from other people until you decide.{' '}
            <span className={waiting > 0 ? 'tag hot' : 'tag good'}>{waiting} waiting</span>
          </p>
        </div>
      </div>
      {list.items.map((p) => (
        <PhotoCard key={p.id} photo={p} onDone={() => void list.reload()} />
      ))}
      <ListFoot list={list} empty="No photos are waiting for review." />
    </>
  );
}

function PhotoCard({ photo: p, onDone }: { photo: ReviewPhoto; onDone: () => void }) {
  const [reason, setReason] = useState<PhotoReason | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(true);
    setError(null);
    try {
      await api.decidePhoto(p.id, decision, decision === 'reject' && reason ? reason : undefined);
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="head" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>
          {label(p.purpose === 'avatar' ? 'profile picture' : p.purpose === 'cover' ? 'club cover' : p.purpose === 'chat' ? 'chat photo' : 'profile photo')}{' '}
          from {p.nickname}
        </h2>
        <span className="muted small">{when(p.createdAt)}</span>
      </div>
      <Veil what="photo">
        <img className="shot" src={mediaUrl(p.url)} alt={`Photo uploaded by ${p.nickname}`} />
      </Veil>
      <label htmlFor={`r-${p.id}`}>Reason, if you reject it (the person is told a photo was removed)</label>
      <select id={`r-${p.id}`} value={reason} onChange={(e) => setReason(e.target.value as PhotoReason | '')}>
        <option value="">Choose a reason</option>
        {reasons.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <ErrorBox error={error} />
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={busy} onClick={() => void decide('approve')}>
          Approve
        </button>
        <button disabled={busy || !reason} onClick={() => void decide('reject')}>
          Reject
        </button>
      </div>
    </div>
  );
}
