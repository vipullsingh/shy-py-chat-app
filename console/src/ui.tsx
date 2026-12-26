import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { ApiError, type List } from './api';

export const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

/** Time left until a deadline, e.g. "3h left" or "2d overdue". */
export function due(iso?: string | null): { text: string; late: boolean } {
  if (!iso) return { text: '—', late: false };
  const mins = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  const abs = Math.abs(mins);
  const span = abs >= 2880 ? `${Math.round(abs / 1440)}d` : abs >= 120 ? `${Math.round(abs / 60)}h` : `${abs}m`;
  return { text: mins < 0 ? `${span} overdue` : `${span} left`, late: mins < 0 };
}

export const Due = ({ at }: { at?: string | null }) => {
  const d = due(at);
  return <span className={d.late ? 'tag danger' : 'tag'}>{d.text}</span>;
};

export const label = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).replace(/_/g, ' ') : s);
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

export function ErrorBox({ error }: { error: unknown }) {
  return error ? (
    <div className="error" role="alert">
      {errorText(error)}
    </div>
  ) : null;
}

/** Loads a paged list and keeps "load more", reload and error state in one place. */
export function useList<T>(load: (cursor?: string | null) => Promise<List<T>>, deps: unknown[]) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fetchPage = useCallback(load, deps);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPage();
      setItems(res.items);
      setNext(res.nextCursor);
      return res;
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [fetchPage]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const more = async () => {
    if (!next) return;
    setLoading(true);
    try {
      const res = await fetchPage(next);
      setItems((old) => [...old, ...res.items]);
      setNext(res.nextCursor);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };
  return { items, next, loading, error, reload, more };
}

export function ListFoot({ list, empty }: { list: { items: unknown[]; next: string | null; loading: boolean; error: unknown; more: () => void }; empty: string }) {
  return (
    <>
      <ErrorBox error={list.error} />
      {!list.loading && !list.error && list.items.length === 0 && <div className="empty">{empty}</div>}
      {list.loading && <div className="empty">Loading…</div>}
      {list.next && !list.loading && (
        <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
          <button onClick={list.more}>Load more</button>
        </div>
      )}
    </>
  );
}

/** Sensitive evidence stays blurred until the moderator chooses to open it (PRD: moderator console). */
export function Veil({ children, what }: { children: ReactNode; what: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={open ? 'veil' : 'veil closed'}>
      <div className="inner" aria-hidden={!open}>
        {children}
      </div>
      {!open && (
        <div className="open">
          <button onClick={() => setOpen(true)}>Show {what}</button>
        </div>
      )}
    </div>
  );
}

export function Chips<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="row" role="group">
      {options.map(([v, text]) => (
        <button key={String(v)} className={v === value ? 'chip on' : 'chip'} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}
