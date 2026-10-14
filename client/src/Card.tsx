import { useState } from 'react';
import type { BoardItem } from './api';
import { markPostedToDiscord } from './api';
import { ageAmount, ageTooltip, CHECK_LABEL } from './buckets';
import { useAnnounce } from './announce';
import { SessionRows, type RowOptions } from './SessionRows';

const DOT: Record<BoardItem['checkDot'], string> = {
  fail: '#d64545', pending: '#c98a20', pass: '#3f9142', none: 'transparent',
};

/**
 * Ages are measured against the board's own `fetchedAt`, not the wall clock,
 * so that a card's age agrees with the verdict computed at that same moment —
 * and so the pinned demo board reads the same on every run.
 */
const ago = (iso: string | null, now: number): string => {
  if (iso === null) return '';
  const { n, unit } = ageAmount(iso, now);
  return `${n}${unit[0]}`;
};

export function Card({ item, now, sessionOptions, onChange }: {
  item: BoardItem;
  /** Which session buttons the server offers, and which leads. */
  sessionOptions: RowOptions;
  /** The board's `fetchedAt`, as epoch ms — the reference point for ages. */
  now: number;
  onChange: () => void;
}) {
  const ageText = ageTooltip(item.ageEvent, item.displayTime, now);
  const announce = useAnnounce();
  const [postError, setPostError] = useState<string | null>(null);

  const post = async () => {
    setPostError(null);
    try {
      await markPostedToDiscord(item.repo, item.number, true);
      onChange();
    } catch (error) {
      const text = `Could not mark this as posted to Discord — ${error instanceof Error ? error.message : String(error)}`;
      setPostError(text);
      announce(`Failed: ${text}`);
    }
  };

  return (
    <li className="card">
      <div className="card-head">
        {item.checkDot === 'none' ? (
          <span className="dot" style={{ background: DOT.none }} aria-hidden="true" />
        ) : (
          <span
            className="dot"
            style={{ background: DOT[item.checkDot] }}
            role="img"
            title={CHECK_LABEL[item.checkDot]}
            aria-label={CHECK_LABEL[item.checkDot]}
          />
        )}
        <a href={item.url} target="_blank" rel="noreferrer">
          <span className="repo">{item.repo.split('/')[1] ?? item.repo}</span>{' '}
          {item.role === 'reviewer' && <span className="repo">by {item.author}{' '}</span>}
          #{item.number} {item.title}
        </a>
        {/* `title` alone reaches neither the keyboard nor most screen readers:
            the long form is read out, and shown while keyboard focus is in the
            card. The tooltip sits on the short form only, so it never repeats
            the long form on screen or to a screen reader. */}
        {ageText !== undefined && (
          <span className="age">
            <span className="age-short" aria-hidden="true" title={ageText}>
              {ago(item.displayTime, now)}
            </span>
            <span className="age-long">{ageText}</span>
          </span>
        )}
      </div>

      <ul className="receipts">
        {item.receipts.map((receipt) => <li key={receipt}>{receipt}</li>)}
      </ul>

      {item.verdict !== null && item.verdict.asks.length > 0 && (
        <ul className="asks">
          {item.verdict.asks.map((ask) => <li key={ask}>{ask}</li>)}
        </ul>
      )}

      <SessionRows item={item} options={sessionOptions} onChange={onChange} />

      {item.role === 'author' && (item.bucket === 'not-asked' || item.bucket === 'draft') && (
        <button type="button" onClick={() => void post()}>Mark as posted to Discord</button>
      )}
      {postError !== null && <p className="session-message">{postError}</p>}
    </li>
  );
}
