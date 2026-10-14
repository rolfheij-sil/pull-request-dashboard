export type ReviewState =
  | 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING';

export interface Footer {
  /** 'all' when every file is reviewed, else the partial counts. */
  files: 'all' | { reviewed: number; total: number };
  /** 'resolved' when no discussions are open, else the open count. */
  discussions: 'resolved' | { unresolved: number };
  /** Logins named in "(waiting on ...)". Empty when the clause is absent. */
  waitingOn: string[];
  /** True only for the literal "complete!" form. */
  complete: boolean;
}

export interface ReviewInput {
  id: string;
  author: string;
  state: ReviewState;
  submittedAt: string;
  bodyText: string;
  lastEditedAt: string | null;
}

export interface CommentInput { author: string; createdAt: string }

export interface CommitInput {
  oid: string;
  committedDate: string;
  authorLogin: string | null;
  authorEmail: string | null;
  messageHeadline: string;
  parentCount: number;
}

export interface ThreadInput {
  isResolved: boolean;
  /** Login of whoever wrote the thread's first comment; null when not known. */
  startedBy: string | null;
  lastCommentAuthor: string;
  lastCommentAt: string;
}

export interface CheckContext {
  name: string;
  status: string;
  conclusion: string | null;
}

export interface PrInput {
  /** The `owner/name` the PR lives in. Together with `number` it identifies the PR. */
  repo: string;
  number: number;
  title: string;
  url: string;
  /** Login of the PR's author; 'unknown' when GitHub reports none. */
  author: string;
  /** When GitHub last recorded any activity on the PR (ISO 8601). */
  updatedAt: string;
  isDraft: boolean;
  headOid: string;
  /** The branch the PR merges into. */
  baseRef: string;
  /** The PR's head branch name; null or absent when unknown (captured fixtures predate it). */
  headRefName?: string | null;
  /** The PR's head branch is in a fork, so its name says nothing about local branches; absent means false. */
  isCrossRepository?: boolean;
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  mergeStateStatus: string;
  reviews: ReviewInput[];
  comments: CommentInput[];
  commits: CommitInput[];
  threads: ThreadInput[];
  checks: CheckContext[];
}

export interface BranchInput {
  /** `owner/name` of the clone the branch lives in. */
  repo: string;
  name: string;
  upstreamGone: boolean;
  aheadOfMain: number;
  prNumber: number | null;
}

export interface LocalState { discordPostedAt: string | null }

export type Bucket =
  | 'blocked-mechanically'
  | 'needs-your-response'
  | 'ready-to-merge'
  | 'waiting-on-reviewer'
  | 'asked-no-looks'
  | 'not-asked'
  | 'draft'
  | 'review-needs-you'
  | 'review-waiting-on-author'
  | 'review-approved'
  | 'review-quiet'
  | 'unsubmitted-branch'
  | 'dead-branch';

export type EscalationReason =
  | 'commented-no-footer'
  | 'approved-with-blocking-language';

export interface ClaudeVerdict {
  court: 'me' | 'reviewer';
  blockingCount: number;
  asks: string[];
  confidence: 'high' | 'low';
}

export interface Classification {
  bucket: Bucket;
  receipts: string[];
  displayTime: string | null;
  /** What `displayTime` measures, for the age tooltip, e.g. "the approving review". */
  ageEvent: string | null;
  escalate: EscalationReason | null;
  /** Which review the escalation is about. Non-null exactly when escalate is. */
  escalateReviewId: string | null;
  verdict: ClaudeVerdict | null;
}

/** Links board cards to local Claude Code sessions. Absent or `enabled: false` turns the feature off. */
export interface SessionsConfig {
  enabled?: boolean;
  /** Path to the Claude Code CLI. Defaults to `claude`. */
  claudeCommand?: string;
  /** Claude Code's data directory. Defaults to `$CLAUDE_CONFIG_DIR`, then `~/.claude`. */
  claudeDir?: string;
  /** Local clone per `owner/name`; a repo needs an entry here to offer "Start session". */
  repoPaths?: Record<string, string>;
  /** Prompt for a started session. Placeholders: {url} {title} {repo} {number} {author}. */
  startPrompt?: string;
  /**
   * argv that opens a terminal attached to a session. Never run through a shell.
   * Placeholders: {id} {sessionId} {cwd} {name} {claudeCommand}.
   */
  openTerminalCommand?: string[];
}

export interface Config {
  /** Orgs whose repos are all searched. */
  orgs?: string[];
  /**
   * Individual repos to search, as `owner/name`. With `orgs` omitted this is
   * the single-repo (multi-org off) setup. `orgs` and `repos` together must
   * name at least one entry.
   */
  repos?: string[];
  /** Each root's immediate subdirectories are scanned for git clones. */
  localRepoRoots?: string[];
  /** Individual clone paths, for repos outside any root above. */
  localRepoPaths?: string[];
  /**
   * `owner/name` of the repo this dashboard tracked before multi-org support.
   * Used only to carry pre-#5 Discord stamps forward; may be dropped once
   * upgraded.
   */
  homeRepo?: string;
  me: string;
  botLogins: string[];
  pollIntervalMs: number;
  staleAfterHours: number;
  /** Others' PRs with no activity for this many days go quiet. Defaults to 30. */
  quietAfterDays?: number;
  /** Optional Claude Code session linking; the feature is off without it. */
  sessions?: SessionsConfig;
}
