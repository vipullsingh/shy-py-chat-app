import { useEffect, useState } from 'react';

import { type Action, api, type CaseView, type Evidence, type EvidenceMessage, mediaUrl } from '../api';
import { Due, ErrorBox, label, Veil, when } from '../ui';
import { ReporterWeight } from './Queue';

const actions: [Action, string, string][] = [
  ['dismiss', 'Dismiss', 'No rule was broken. Nothing happens to the account.'],
  ['warn', 'Warn', 'The person sees the rule and the reason. No feature is limited.'],
  ['remove_content', 'Remove content', 'Takes the reported content down and warns the person.'],
  ['limit', 'Limit features', 'Turns off calls, posting or messages for up to 30 days.'],
  ['suspend', 'Suspend', 'Locks the account for 1 to 365 days.'],
  ['ban', 'Ban', 'Closes the account for good. The person can appeal.'],
];
const features = ['calls', 'posting', 'messages'];
const removable = ['topic', 'comment', 'message', 'club_message', 'gift_note', 'photo'];

export function CasePage({ id }: { id: string }) {
  const [data, setData] = useState<CaseView | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = () => {
    setError(null);
    api.caseView(id).then(setData, setError);
  };
  useEffect(load, [id]);

  if (error && !data) {
    return (
      <>
        <a href="#/queue">← Back to the queue</a>
        <ErrorBox error={error} />
      </>
    );
  }
  if (!data) return <div className="empty">Loading…</div>;
  const r = data.report;
  const open = r.status === 'open';
  return (
    <>
      <a href="#/queue">← Back to the queue</a>
      <div className="head" style={{ marginTop: 12 }}>
        <div>
          <h1>
            {label(r.reason)} · {label(r.target.type)}
          </h1>
          <p className="muted">
            Received {when(r.createdAt)} · {r.reportCount} open {r.reportCount === 1 ? 'report' : 'reports'} on this
          </p>
        </div>
        <div className="row">
          <span className={r.priority === 1 ? 'tag danger' : 'tag'}>Priority {r.priority}</span>
          {open ? <Due at={r.dueAt} /> : <span className="tag good">Closed: {label(r.decision ?? r.status)}</span>}
        </div>
      </div>
      <div className="cols">
        <div>
          <section className="card">
            <h2>Evidence</h2>
            {r.details && (
              <>
                <h3>What the reporter wrote</h3>
                <p className="quote">{r.details}</p>
              </>
            )}
            <h3 style={{ marginTop: 16 }}>Reported content</h3>
            <EvidenceView evidence={r.evidence} current={data.content} targetUser={r.targetUser?.id} />
          </section>
          <section className="card">
            <h2>Account history</h2>
            {r.targetUser ? (
              <p>
                <strong>{r.targetUser.nickname}</strong> <span className="tag">{r.targetUser.status}</span>{' '}
                <span className="muted small">Joined {when(r.targetUser.createdAt)}</span>
              </p>
            ) : (
              <p className="muted">This account no longer exists.</p>
            )}
            <h3 style={{ marginTop: 16 }}>Earlier actions</h3>
            {data.history.restrictions.length === 0 && <p className="muted">None.</p>}
            {data.history.restrictions.map((x) => (
              <p key={x.id}>
                <span className={x.active ? 'tag danger' : 'tag'}>{label(x.level)}</span> {x.rule}{' '}
                <span className="muted small">
                  {when(x.startsAt)}
                  {x.endsAt ? ` to ${when(x.endsAt)}` : ''} · appeal: {label(x.appeal.status)}
                </span>
              </p>
            ))}
            <h3 style={{ marginTop: 16 }}>Other reports about this account</h3>
            {data.history.reports.length === 0 && <p className="muted">None.</p>}
            {data.history.reports.map((h) => (
              <p key={h.id}>
                <a href={`#/case/${h.id}`}>
                  {label(h.reason)} · {label(h.target.type)}
                </a>{' '}
                <span className="tag">{label(h.decision ?? h.status)}</span> <span className="muted small">{when(h.createdAt)}</span>
              </p>
            ))}
          </section>
        </div>
        <div>
          <section className="card">
            <h2>Reported by</h2>
            {r.system ? (
              <p>An automatic check raised this. A person has not reported it.</p>
            ) : (
              <p>
                A member. <ReporterWeight weight={r.reporter?.weight} />{' '}
                <span className="muted small">
                  ({r.reporter?.actioned} acted on, {r.reporter?.dismissed} dismissed)
                </span>
              </p>
            )}
            <p className="muted small">The reported person is never told who reported them.</p>
          </section>
          {open ? (
            <Decide data={data} onDone={load} />
          ) : (
            <section className="card">
              <h2>Decision</h2>
              <p>
                {label(r.decision ?? r.status)} · {when(r.closedAt)}
              </p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function Decide({ data, onDone }: { data: CaseView; onDone: () => void }) {
  const [action, setAction] = useState<Action>('dismiss');
  const [templateKey, setTemplateKey] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [days, setDays] = useState(7);
  const [note, setNote] = useState('');
  const [removeContent, setRemoveContent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const punitive = action !== 'dismiss';
  const timed = action === 'limit' || action === 'suspend';
  const canRemove = removable.includes(data.report.target.type);
  const template = data.templates.find((t) => t.key === templateKey);
  const ready = !punitive || (!!templateKey && (action !== 'limit' || chosen.length > 0));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.act(data.report.id, {
        action,
        note: note.trim() || undefined,
        templateKey: punitive ? templateKey : undefined,
        features: action === 'limit' ? chosen : undefined,
        days: timed ? days : undefined,
        removeContent: punitive && action !== 'remove_content' && canRemove ? removeContent : undefined,
      });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2>Decide</h2>
      {actions
        .filter(([key]) => key !== 'remove_content' || canRemove)
        .map(([key, text, hint]) => (
          <label key={key} className="check" style={{ alignItems: 'flex-start' }}>
            <input type="radio" name="action" checked={action === key} onChange={() => setAction(key)} style={{ marginTop: 5 }} />
            <span>
              <strong>{text}</strong>
              <span className="muted small" style={{ display: 'block' }}>
                {hint}
              </span>
            </span>
          </label>
        ))}
      {punitive && (
        <>
          <label htmlFor="tpl">Reason the person will see</label>
          <select id="tpl" value={templateKey} onChange={(e) => setTemplateKey(e.target.value)} required>
            <option value="">Choose a rule…</option>
            {data.templates.map((t) => (
              <option key={t.key} value={t.key}>
                {t.rule}
              </option>
            ))}
          </select>
          {template && (
            <p className="quote small" style={{ marginTop: 8 }}>
              {template.en}
              <br />
              <span lang="hi">{template.hi}</span>
            </p>
          )}
        </>
      )}
      {action === 'limit' && (
        <>
          <label>Features to turn off</label>
          {features.map((f) => (
            <label key={f} className="check">
              <input type="checkbox" checked={chosen.includes(f)} onChange={(e) => setChosen(e.target.checked ? [...chosen, f] : chosen.filter((x) => x !== f))} />
              {f[0].toUpperCase() + f.slice(1)}
            </label>
          ))}
        </>
      )}
      {timed && (
        <>
          <label htmlFor="days">Days ({action === 'limit' ? '1 to 30' : '1 to 365'})</label>
          <input id="days" type="number" min={1} max={action === 'limit' ? 30 : 365} value={days} onChange={(e) => setDays(Number(e.target.value))} required />
        </>
      )}
      {punitive && action !== 'remove_content' && canRemove && (
        <label className="check" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={removeContent} onChange={(e) => setRemoveContent(e.target.checked)} />
          Also remove the reported content
        </label>
      )}
      <label htmlFor="note">Note for other staff (the person never sees this)</label>
      <textarea id="note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      <ErrorBox error={error} />
      <div className="row" style={{ marginTop: 16 }}>
        <button className="primary" disabled={busy || !ready}>
          Close case
        </button>
      </div>
    </form>
  );
}

function EvidenceView({ evidence, current, targetUser }: { evidence: Evidence | null; current: string | null; targetUser?: string }) {
  const e = evidence ?? {};
  const single = e.message;
  const text = single?.text ?? e.note ?? null;
  const nothing = !e.url && !e.messages?.length && !single && !e.note && !e.callType && !e.name && current === null;
  if (nothing) return <p className="muted">Nothing was captured for this kind of report. Use the account history.</p>;
  return (
    <>
      {e.name && <p>Club: {e.name}</p>}
      {e.callType && (
        <p>
          {label(e.callType)} call · started {when(e.connectedAt ?? e.createdAt)} · ended {when(e.endedAt)}.{' '}
          <span className="muted">Calls are not recorded.</span>
        </p>
      )}
      {e.url && <Shot url={e.url} what={e.avatar ? 'profile picture' : 'photo'} />}
      {text !== null && (
        <Veil what="text">
          <p className="quote">{text}</p>
        </Veil>
      )}
      {single?.mediaUrl && <Shot url={single.mediaUrl} what="attachment" />}
      {e.messages && e.messages.length > 0 && (
        <Veil what={`the last ${e.messages.length} messages`}>
          {e.messages.map((m) => (
            <Message key={m.id} m={m} reported={m.id === e.reportedMessageId} theirs={m.senderId !== targetUser} />
          ))}
        </Veil>
      )}
      {current !== null && text === null && !e.messages && (
        <Veil what="text">
          <p className="quote">{current}</p>
        </Veil>
      )}
      {current === null && (text !== null || e.messages) && <p className="muted small">The content has since been removed or deleted. This is the copy taken when it was reported.</p>}
    </>
  );
}

function Message({ m, reported, theirs }: { m: EvidenceMessage; reported: boolean; theirs: boolean }) {
  return (
    <div className={`msg${theirs ? ' theirs' : ''}${reported ? ' flag' : ''}`}>
      <div className="small muted">
        {theirs ? 'Other person' : 'Reported person'} · {when(m.createdAt)}
        {reported ? ' · reported message' : ''}
      </div>
      {m.text ?? <em>{label(m.kind)}</em>}
      {m.mediaUrl && <Shot url={m.mediaUrl} what="attachment" />}
    </div>
  );
}

function Shot({ url, what }: { url: string; what: string }) {
  return (
    <Veil what={what}>
      <img className="shot" src={mediaUrl(url)} alt={`Reported ${what}`} />
    </Veil>
  );
}
