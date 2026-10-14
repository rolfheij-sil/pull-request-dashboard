import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { AnnounceContext } from './announce';
import { fetchBoard, type Board, type BoardItem } from './api';
import {
  BUCKET_LABEL, BUCKET_ORDER, EXPANDED, REVIEW_BUCKET_LABEL, REVIEW_BUCKET_ORDER, headlineText,
} from './buckets';
import { Card } from './Card';
import type { RowOptions } from './SessionRows';
import { SettingsPanel } from './SettingsPanel';
import { notificationPermission, showNewNotifications } from './notifications';

type Tab = 'mine' | 'others';
const TABS: { id: Tab; label: string }[] = [
  { id: 'mine', label: 'My PRs' },
  { id: 'others', label: "Others' PRs" },
];
const TAB_STORAGE_KEY = 'pr-dashboard.tab';

const readStoredTab = (): Tab => {
  try {
    return localStorage.getItem(TAB_STORAGE_KEY) === 'others' ? 'others' : 'mine';
  } catch {
    return 'mine';
  }
};

const storeTab = (tab: Tab): void => {
  try {
    localStorage.setItem(TAB_STORAGE_KEY, tab);
  } catch {
    // Storage can be blocked; the tab just isn't remembered.
  }
};

function NotificationControl() {
  const [permission, setPermission] = useState(notificationPermission);
  if (permission === null) return null;
  if (permission === 'default') {
    return (
      <button
        type="button"
        className="notify-toggle"
        onClick={() => void Notification.requestPermission().then(setPermission)}
      >
        Enable notifications
      </button>
    );
  }
  return (
    <p className="notify-status">
      {permission === 'granted' ? 'Notifications on' : 'Notifications blocked in browser settings'}
    </p>
  );
}

function BucketSections({ order, labels, items, asOf, sessionOptions, onChange }: {
  order: readonly string[];
  labels: Record<string, string>;
  items: BoardItem[];
  asOf: number;
  sessionOptions: RowOptions;
  onChange: () => void;
}) {
  return (
    <>
      {order.map((bucket) => {
        const inBucket = items.filter((i) => i.bucket === bucket);
        if (inBucket.length === 0) return null;
        const cards = (
          <ul className="cards">
            {inBucket.map((item) => (
              <Card
                key={`${item.repo}#${item.number}`}
                item={item}
                now={asOf}
                sessionOptions={sessionOptions}
                onChange={onChange}
              />
            ))}
          </ul>
        );
        return (
          <section key={bucket}>
            <h2>{labels[bucket]} ({inBucket.length})</h2>
            {EXPANDED.has(bucket) ? cards : (
              <details>
                <summary>
                  {/* The bucket name keeps the control clear when a screen
                      reader lists it away from its heading. */}
                  <span className="when-closed">
                    Show {inBucket.length}<span className="sr-only"> {labels[bucket]}</span>
                  </span>
                  <span className="when-open">
                    Hide<span className="sr-only"> {labels[bucket]}</span>
                  </span>
                </summary>
                {cards}
              </details>
            )}
          </section>
        );
      })}
    </>
  );
}

// Map keeps insertion order, so repos appear in the order the server listed them.
const groupByRepo = <T extends { repo: string }>(items: T[]): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    groups.set(item.repo, [...(groups.get(item.repo) ?? []), item]);
  }
  return groups;
};

const formatFetchedAt = (iso: string | null): string => {
  if (iso === null) return 'an unknown time';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export function App() {
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>(readStoredTab);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [announcement, setAnnouncement] = useState({ text: '', count: 0 });
  const announce = useCallback((text: string) => {
    setAnnouncement((previous) => ({ text, count: previous.count + 1 }));
  }, []);

  const selectTab = (next: Tab) => {
    setTab(next);
    storeTab(next);
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: Tab = tab === 'mine' ? 'others' : 'mine';
    selectTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  const load = useCallback(async () => {
    try {
      const next = await fetchBoard();
      setBoard(next);
      setFailed(false);
      try {
        showNewNotifications(next).catch(() => {});
      } catch {
        // Showing notifications is best-effort; it must never mark a good board as failed.
      }
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const n = board?.yourCourtCount ?? 0;
    const base = n > 0 ? `(${n}) PR Dashboard` : 'PR Dashboard';
    document.title = failed ? `⚠ ${base}` : base;
  }, [board?.yourCourtCount, failed]);

  if (board === null) return <main><p>{failed ? 'API unreachable.' : 'Loading…'}</p></main>;

  // Cards age against the moment the board was built, so their ages agree with
  // the verdicts computed at that moment. Only a board with no good poll yet
  // has no `fetchedAt`, and it has no cards to age.
  const asOf = board.fetchedAt === null ? Date.now() : Date.parse(board.fetchedAt);
  const sessionOptions: RowOptions = {
    actions: board.sessionActions, primaryAction: board.primaryAction,
  };
  const repos = [...new Set(
    [...board.items, ...board.reviewing].map((item) => item.repo.toLowerCase()),
  )].sort();

  return (
    <AnnounceContext.Provider value={announce}>
    <main>
      {/* A new child each time, so an identical message is read out again. */}
      <div role="status" aria-live="polite" className="visually-hidden">
        <span key={announcement.count}>{announcement.text}</span>
      </div>
      <div className="title-row">
        <h1>{headlineText(board)}</h1>
        <button
          type="button"
          className="gear"
          aria-label="Claude Code session settings"
          title="Claude Code session settings"
          onClick={() => setSettingsOpen(true)}
        >
          ⚙
        </button>
      </div>
      <SettingsPanel
        open={settingsOpen}
        repos={repos}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => void load()}
      />
      {board.sessionsError !== null && (
        <p className="sessions-error">Claude Code sessions unavailable — {board.sessionsError}</p>
      )}

      {failed && (
        <p className="banner">
          Cannot reach the dashboard API — showing last-known data from{' '}
          {formatFetchedAt(board.fetchedAt)}. Will keep retrying every 30s.
        </p>
      )}

      {board.stale && (
        <p className="banner">
          Showing the last good data{board.error === null ? '' : ` — ${board.error}`}
        </p>
      )}

      {/* A fresh board can still carry a warning, e.g. the Others' PRs list not refreshing. */}
      {!board.stale && board.error !== null && <p className="banner">{board.error}</p>}

      <div role="tablist" aria-label="Pull requests" className="tabs">
        {TABS.map(({ id, label }) => {
          const count = id === 'mine' ? board.myCourtCount : board.reviewCourtCount;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              className="tab"
              onClick={() => selectTab(id)}
              onKeyDown={onTabKeyDown}
            >
              {label}
              {count > 0 && <span className="badge">{count}</span>}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id="panel-mine" aria-labelledby="tab-mine" hidden={tab !== 'mine'}>
        <BucketSections
          order={BUCKET_ORDER}
          labels={BUCKET_LABEL}
          items={board.items}
          asOf={asOf}
          sessionOptions={sessionOptions}
          onChange={() => void load()}
        />

        {board.branches.length > 0 && (
          <details>
            <summary>Local branches ({board.branches.length})</summary>
            {/*
              A plain list of local branches, not a claim about unsubmitted work:
              the list is not correlated with PRs, so the only distinction it
              draws is a gone upstream.
            */}
            {[...groupByRepo(board.branches)].map(([repo, branches]) => (
              <section key={repo}>
                <h3>{repo}</h3>
                <ul>
                  {branches.map((b) => (
                    <li key={`${b.repo}/${b.name}`}>
                      {b.name}
                      {b.bucket === 'dead-branch' && ' — upstream gone'}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </details>
        )}
      </div>

      <div role="tabpanel" id="panel-others" aria-labelledby="tab-others" hidden={tab !== 'others'}>
        {board.reviewing.length === 0 ? (
          <p className="empty">
            No open PRs by others that you've reviewed or commented on.
          </p>
        ) : (
          <BucketSections
            order={REVIEW_BUCKET_ORDER}
            labels={REVIEW_BUCKET_LABEL}
            items={board.reviewing}
            asOf={asOf}
            sessionOptions={sessionOptions}
            onChange={() => void load()}
          />
        )}
      </div>

      <footer className="page-footer">
        <NotificationControl />
      </footer>
    </main>
    </AnnounceContext.Provider>
  );
}
