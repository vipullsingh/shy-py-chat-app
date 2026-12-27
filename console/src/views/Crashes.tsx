import { api } from '../api';
import { ListFoot, useList, when } from '../ui';

/** Crashes the app reported, one row per kind, most recently seen first. No person is named. */
export function Crashes() {
  const list = useList((cursor) => api.crashes(cursor), []);
  return (
    <>
      <div className="head">
        <div>
          <h1>App crashes</h1>
          <p className="muted">
            Unhandled errors the app reported, grouped by what failed and where. A crash holds no user id; one not seen for 90 days is removed.
          </p>
        </div>
      </div>
      {list.items.length > 0 && (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th scope="col">Crash</th>
                <th scope="col">Count</th>
                <th scope="col">Last seen</th>
                <th scope="col">Last on</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <details>
                      <summary>
                        {c.fatal ? <span className="tag hot">Fatal</span> : <span className="tag">Error</span>} {c.message}
                      </summary>
                      <pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>{c.stack || 'No stack was sent.'}</pre>
                    </details>
                  </td>
                  <td>{c.count}</td>
                  <td>{when(c.lastAt)}</td>
                  <td className="muted">
                    {c.platform || 'unknown'} {c.appVersion}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ListFoot list={list} empty="No crashes reported." />
    </>
  );
}
