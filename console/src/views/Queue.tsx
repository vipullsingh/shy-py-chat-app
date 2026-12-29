import { useState } from 'react';

import { api } from '../api';
import { Chips, Due, label, ListFoot, useList, when } from '../ui';

export function Queue() {
  const [priority, setPriority] = useState(0);
  const [overdue, setOverdue] = useState(0);
  const list = useList(
    async (cursor) => {
      const res = await api.queue(priority, cursor);
      setOverdue(res.overdue);
      return res;
    },
    [priority],
  );
  return (
    <>
      <div className="head">
        <div>
          <h1>Report queue</h1>
          <p className="muted">
            Open reports, most urgent first. Open a case to see the evidence and decide.{' '}
            {overdue > 0 ? <span className="tag danger">{overdue} overdue</span> : <span className="tag good">None overdue</span>}
          </p>
        </div>
        <Chips
          value={priority}
          onChange={setPriority}
          options={[
            [0, 'All'],
            [1, 'Priority 1'],
            [2, 'Priority 2'],
            [3, 'Priority 3'],
          ]}
        />
      </div>
      {list.items.length > 0 && (
        <div className="card scroll" style={{ padding: 6 }}>
          <table>
            <thead>
              <tr>
                <th>Priority</th>
                <th>Reason</th>
                <th>About</th>
                <th>Reports</th>
                <th>Reported by</th>
                <th>Received</th>
                <th>Deadline</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((r) => (
                <tr key={r.id} className="click" tabIndex={0} onClick={() => (window.location.hash = `#/case/${r.id}`)} onKeyDown={(e) => e.key === 'Enter' && (window.location.hash = `#/case/${r.id}`)}>
                  <td>
                    <span className={r.priority === 1 ? 'tag danger' : 'tag'}>P{r.priority}</span>
                  </td>
                  <td>{label(r.reason)}</td>
                  <td>
                    {label(r.target.type)}
                    <div className="small muted">{r.targetUser ? r.targetUser.nickname : 'Account gone'}</div>
                  </td>
                  <td>{r.reportCount}</td>
                  <td>{r.system ? <span className="tag hot">Automatic check</span> : <ReporterWeight weight={r.reporter?.weight} />}</td>
                  <td>{when(r.createdAt)}</td>
                  <td>
                    <Due at={r.dueAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ListFoot list={list} empty="Nothing waiting. The queue is clear." />
    </>
  );
}

/** How often this reporter's past reports led to action. The reporter's identity is never shown to the reported person. */
export function ReporterWeight({ weight }: { weight?: number }) {
  if (weight === undefined) return <>—</>;
  return <span className="small">Accuracy {Math.round(weight * 100)}%</span>;
}
