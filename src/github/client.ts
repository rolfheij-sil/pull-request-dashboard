import type { CheckContext, Config, PrInput } from '../types.js';
import { clearTokenCache, getToken } from './token.js';
import { LIST_QUERY } from './query.js';
import { prKey, repoFromUrl } from '../pr-key.js';

interface GqlNode { [key: string]: any }

export function mapPullRequest(node: GqlNode): PrInput {
  return {
    repo: repoFromUrl(node.url),
    number: node.number,
    title: node.title,
    url: node.url,
    author: node.author?.login ?? 'unknown',
    updatedAt: node.updatedAt ?? '',
    isDraft: node.isDraft,
    headOid: node.headRefOid,
    baseRef: node.baseRefName ?? 'main',
    headRefName: node.headRefName ?? null,
    isCrossRepository: node.isCrossRepository === true,
    mergeable: node.mergeable,
    mergeStateStatus: node.mergeStateStatus,
    reviews: (node.reviews?.nodes ?? []).map((r: GqlNode) => ({
      id: r.id,
      author: r.author?.login ?? 'unknown',
      state: r.state,
      submittedAt: r.submittedAt,
      bodyText: r.bodyText ?? '',
      lastEditedAt: r.lastEditedAt ?? null,
    })),
    comments: (node.comments?.nodes ?? []).map((c: GqlNode) => ({
      author: c.author?.login ?? 'unknown',
      createdAt: c.createdAt,
    })),
    commits: (node.commits?.nodes ?? []).map(({ commit }: GqlNode) => ({
      oid: commit.oid,
      committedDate: commit.committedDate,
      authorLogin: commit.author?.user?.login ?? null,
      authorEmail: commit.author?.email ?? null,
      messageHeadline: commit.messageHeadline,
      parentCount: commit.parents?.totalCount ?? 1,
    })),
    threads: (node.reviewThreads?.nodes ?? [])
      .map((t: GqlNode) => {
        const last = t.comments?.nodes?.[0];
        return last
          ? {
              isResolved: t.isResolved,
              startedBy: t.opener?.nodes?.[0]?.author?.login ?? null,
              lastCommentAuthor: last.author?.login ?? 'unknown',
              lastCommentAt: last.createdAt,
            }
          : null;
      })
      .filter((t: unknown): t is NonNullable<typeof t> => t !== null),
    checks: mapChecks(node),
  };
}

function mapChecks(node: GqlNode): CheckContext[] {
  const contexts =
    node.statusCheckRollup?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes ?? [];
  return contexts.map((c: GqlNode) =>
    c.name !== undefined
      ? { name: c.name, status: c.status, conclusion: c.conclusion ?? null }
      : mapStatusContext(c),
  );
}

function mapStatusContext(c: GqlNode): CheckContext {
  const name = c.context;
  switch (c.state) {
    case 'PENDING':
    case 'EXPECTED':
      return { name, status: 'IN_PROGRESS', conclusion: null };
    case 'FAILURE':
    case 'ERROR':
      return { name, status: 'COMPLETED', conclusion: 'FAILURE' };
    case 'SUCCESS':
      return { name, status: 'COMPLETED', conclusion: 'SUCCESS' };
    default:
      return { name, status: 'COMPLETED', conclusion: null };
  }
}

/** Org terms first, then repo terms: `org:a org:b repo:c/d`. */
export const searchScope = (cfg: Config): string => [
  ...(cfg.orgs ?? []).map((org) => `org:${org}`),
  ...(cfg.repos ?? []).map((repo) => `repo:${repo}`),
].join(' ');

/** The most PRs one search returns, as `first:` in LIST_QUERY. */
export const SEARCH_CAP = 50;

const capped = new WeakSet<PrInput[]>();

/**
 * Whether a search came back full and so was probably cut off. Decided from
 * the raw nodes, since unreadable PRs are dropped from the list itself.
 */
export const hitSearchCap = (prs: PrInput[]): boolean => capped.has(prs);

/**
 * PRs a search returned. `partial`, when set, says some PRs came back
 * unreadable (a repo the token is not SSO-authorized for, say) and were left
 * out, so the list is incomplete.
 */
export type PrList = PrInput[] & { partial?: string };

interface GqlError { message: string; path?: (string | number)[] }

/** Each search returns at most 50 PRs, so ask for the most recently updated ones. */
async function searchPrs(q: string): Promise<PrList> {
  const { data, errors } = await graphql<{ search: { nodes: (GqlNode | null)[] } | null }>(
    LIST_QUERY, { q: `${q} sort:updated-desc` },
  );
  const nodes = data.search?.nodes;
  const messages = errors.map((e) => e.message).join('; ');
  if (!nodes) throw new Error(messages || 'GitHub returned no search results.');
  // The only error tolerated is one that nulls a whole PR the token may not
  // read. An error deeper in a PR (its reviews, say) would leave that PR
  // looking emptier than it is and misfile it, so it fails the search.
  const wholeNode = (e: GqlError): boolean => e.path?.length === 3
    && e.path[0] === 'search' && e.path[1] === 'nodes'
    && typeof e.path[2] === 'number' && nodes[e.path[2]] === null;
  if (!errors.every(wholeNode)) throw new Error(messages);

  const readable = nodes.filter((n): n is GqlNode => n !== null && n.number !== undefined);
  const prs: PrList = readable.map(mapPullRequest);
  if (nodes.length >= SEARCH_CAP) capped.add(prs);
  const hidden = nodes.length - readable.length;
  if (hidden > 0) {
    prs.partial = `${hidden} PR${hidden === 1 ? '' : 's'} could not be read`
      + (messages ? ` — ${messages}` : '');
  }
  return prs;
}

export function fetchOpenPrs(cfg: Config): Promise<PrList> {
  return searchPrs(`${searchScope(cfg)} is:pr is:open author:${cfg.me}`);
}

/**
 * Open PRs by other people that `me` has reviewed or commented on. GitHub has
 * no single qualifier for "reviewed or commented", so two searches run
 * concurrently and their results are merged by PR identity. If either search
 * fails the whole fetch fails, rather than returning a partial list.
 */
export async function fetchReviewingPrs(cfg: Config): Promise<PrList> {
  const base = `${searchScope(cfg)} is:pr is:open -author:${cfg.me}`;
  const [reviewed, commented] = await Promise.all([
    searchPrs(`${base} reviewed-by:${cfg.me}`),
    searchPrs(`${base} commenter:${cfg.me}`),
  ]);
  const byKey = new Map<string, PrInput>();
  for (const pr of [...reviewed, ...commented]) {
    const key = prKey(pr.repo, pr.number);
    if (!byKey.has(key)) byKey.set(key, pr);
  }
  const merged: PrList = [...byKey.values()];
  const partial = [reviewed.partial, commented.partial].filter(Boolean).join('; ');
  if (partial) merged.partial = partial;
  return merged;
}

/** The query's data and any errors GitHub returned alongside it. */
async function graphql<T>(
  query: string,
  variables: Record<string, unknown>,
  retried = false,
): Promise<{ data: T; errors: GqlError[] }> {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      authorization: `bearer ${getToken()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (response.status === 401 && !retried) {
    clearTokenCache();
    return graphql<T>(query, variables, true);
  }
  if (!response.ok) {
    throw new Error(`GitHub returned ${response.status} ${response.statusText}`);
  }

  const body = (await response.json()) as { data?: T | null; errors?: GqlError[] };
  const errors = body.errors ?? [];
  if (!body.data) {
    throw new Error(errors.map((e) => e.message).join('; ') || 'GitHub returned no data.');
  }
  // The caller decides which errors still leave the data usable.
  return { data: body.data, errors };
}
