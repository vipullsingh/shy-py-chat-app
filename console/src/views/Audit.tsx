import { useState } from 'react';

import { api } from '../api';
import { ListFoot, useList, when } from '../ui';

export function Audit() {
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [applied, setApplied] = useState({ action: '', actor: '' });
  const list = useList((cursor) => api.audit(applied.action, applied.actor, cursor), [applied]);
  return (
    <>
      <div className="head">
        <div>
          <h1>Audit log</h1>
          <p className="muted">Every case opened and every decision, newest first. Entries cannot be changed.</p>
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied({ action: action.trim(), actor: actor.trim() });
          }}
        >
          <input type="text" aria-label="Action" placeholder="Action, e.g. case.ban" style={{ width: 200 }} value={action} onChange={(e) => setAction(e.target.value)} />
          <input type="text" aria-label="Staff ID" placeholder="Staff ID" style={{ width: 200 }} value={actor} onChange={(e) => setActor(e.target.value)} />
          <button>Filter</button>
        </form>
      </div>
      {list.items.length > 0 && (
        <div className="card scroll" style={{ padding: 6 }}>
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>Staff</th>
                <th>On</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{when(e.createdAt)}</td>
                  <td>
                    <span className="tag">{e.action}</span>
                  </td>
                  <td className="nowrap">
                    {e.actorId ? (
                      <button className="link mono" title="Show only this person" onClick={() => (setActor(e.actorId!), setApplied({ action: applied.action, actor: e.actorId! }))}>
                        {e.actorId.slice(0, 8)}
                      </button>
                    ) : (
                      'System'
                    )}
                  </td>
                  <td className="nowrap">
                    {e.target?.type === 'report' ? (
                      <a href={`#/case/${e.target.id}`}>report {e.target.id.slice(0, 8)}</a>
                    ) : e.target ? (
                      `${e.target.type} ${e.target.id.slice(0, 8)}`
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="mono wide">{e.data && Object.keys(e.data as object).length ? JSON.stringify(e.data) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ListFoot list={list} empty="No entries match." />
    </>
  );
}
