import type {
  BookmarkItem,
  BookmarkRootRole,
  DiscoveredGist,
  GitHubConnectionResult,
  SyncData,
  SyncErrorCode
} from '../types';

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';
const BOOKMARKS_FILENAME = 'bookmarks.json';
export const GITHUB_REQUEST_TIMEOUT_MS = 15_000;
export const SYNC_DATA_VERSION = '3.0';

export interface FetchGistConditionalResult {
  notModified: boolean;
  data: SyncData | null;
  etag?: string;
  revision?: string;
}

export interface CreateGistResult {
  id: string;
  etag?: string;
  revision?: string;
}

export interface UpdateGistResult {
  etag?: string;
  revision?: string;
}

export class GistError extends Error {
  code: SyncErrorCode;
  status?: number;
  detail?: string;
  retryAfterMinutes?: number;

  constructor(
    code: SyncErrorCode,
    message: string,
    options?: {
      status?: number;
      detail?: string;
      retryAfterMinutes?: number;
    }
  ) {
    super(message);
    this.name = 'GistError';
    this.code = code;
    this.status = options?.status;
    this.detail = options?.detail;
    this.retryAfterMinutes = options?.retryAfterMinutes;
  }
}

export function isAuthFailureCode(code?: SyncErrorCode): boolean {
  return code === 'AUTH_EXPIRED' || code === 'PERMISSION_DENIED';
}

export function isConfigFailureCode(code?: SyncErrorCode): boolean {
  return (
    isAuthFailureCode(code) ||
    code === 'NOT_FOUND' ||
    code === 'MISSING_TOKEN' ||
    code === 'MISSING_GIST'
  );
}

export function isTransientFailureCode(code?: SyncErrorCode): boolean {
  return code === 'NETWORK_ERROR' || code === 'RATE_LIMITED';
}

export function getGistHtmlUrl(gistId: string): string {
  return `https://gist.github.com/${encodeURIComponent(gistId.trim())}`;
}

function buildGitHubHeaders(
  token: string,
  options?: { includeJsonContentType?: boolean; ifNoneMatch?: string }
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION
  };
  if (options?.includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (options?.ifNoneMatch) {
    headers['If-None-Match'] = options.ifNoneMatch;
  }
  return headers;
}

function parseGitHubApiMessage(bodyText: string): string {
  if (!bodyText.trim()) return '';
  try {
    const parsed = JSON.parse(bodyText) as { message?: unknown };
    return typeof parsed.message === 'string' ? parsed.message : '';
  } catch {
    return bodyText.trim().slice(0, 160);
  }
}

function parseRetryAfterMinutes(headers: Headers): number | undefined {
  const retryAfter = headers.get('retry-after')?.trim();
  if (retryAfter) {
    if (/^\d+$/.test(retryAfter)) {
      const seconds = Number.parseInt(retryAfter, 10);
      if (Number.isFinite(seconds) && seconds > 0) {
        return Math.max(1, Math.ceil(seconds / 60));
      }
    } else {
      const retryDateMs = Date.parse(retryAfter);
      if (Number.isFinite(retryDateMs)) {
        const diffMs = retryDateMs - Date.now();
        if (diffMs > 0) {
          return Math.max(1, Math.ceil(diffMs / 60_000));
        }
      }
    }
  }

  const reset = headers.get('x-ratelimit-reset')?.trim();
  if (reset) {
    const resetEpochSeconds = Number.parseInt(reset, 10);
    if (Number.isFinite(resetEpochSeconds) && resetEpochSeconds > 0) {
      const diffMs = resetEpochSeconds * 1000 - Date.now();
      return Math.max(1, Math.ceil(diffMs / 60_000));
    }
  }

  return undefined;
}

export function classifyGitHubResponseError(
  status: number,
  headers: Headers,
  bodyText: string,
  operation: string
): GistError {
  const apiMessage = parseGitHubApiMessage(bodyText);
  const detail = apiMessage || `HTTP ${status}`;

  if (status === 401) {
    return new GistError('AUTH_EXPIRED', `${operation} failed: unauthorized (401)`, {
      status,
      detail
    });
  }

  if (status === 429) {
    return new GistError('RATE_LIMITED', `${operation} failed: rate limited (429)`, {
      status,
      detail,
      retryAfterMinutes: parseRetryAfterMinutes(headers)
    });
  }

  if (status === 403) {
    const remaining = headers.get('x-ratelimit-remaining');
    const isRateLimited = remaining === '0' || /rate limit|secondary rate/i.test(apiMessage);
    if (isRateLimited) {
      return new GistError('RATE_LIMITED', `${operation} failed: rate limited (403)`, {
        status,
        detail,
        retryAfterMinutes: parseRetryAfterMinutes(headers)
      });
    }
    return new GistError('PERMISSION_DENIED', `${operation} failed: forbidden (403)`, {
      status,
      detail
    });
  }

  if (status === 404) {
    return new GistError('NOT_FOUND', `${operation} failed: not found (404)`, {
      status,
      detail
    });
  }

  if (status === 422) {
    return new GistError('INVALID_DATA', `${operation} failed: invalid payload (422)`, {
      status,
      detail
    });
  }

  if (status >= 500) {
    return new GistError('NETWORK_ERROR', `${operation} failed: GitHub server error (${status})`, {
      status,
      detail
    });
  }

  return new GistError('UNKNOWN', `${operation} failed (${status})`, {
    status,
    detail
  });
}

async function fetchWithTimeout(input: string, init: RequestInit, operation: string): Promise<Response> {
  try {
    return await fetch(input, {
      ...init,
      cache: 'no-store',
      signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS)
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new GistError('NETWORK_ERROR', `${operation} failed: network or timeout error`, {
      detail: message
    });
  }
}

async function readResponseJson<T>(response: Response, operation: string): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    if (err instanceof SyntaxError) {
      throw new GistError('INVALID_DATA', `${operation} returned invalid JSON`, { detail });
    }
    throw new GistError('NETWORK_ERROR', `${operation} failed while reading response`, { detail });
  }
}

async function readResponseText(response: Response, operation: string): Promise<string> {
  try {
    return await response.text();
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new GistError('NETWORK_ERROR', `${operation} failed while reading response`, { detail });
  }
}

function isTrustedGistRawUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === 'gist.githubusercontent.com';
  } catch {
    return false;
  }
}

function normalizeRootRole(value: unknown): BookmarkRootRole | undefined {
  if (value === 'bar' || value === 'other' || value === 'mobile' || value === 'menu') {
    return value;
  }
  return undefined;
}

export function parseSyncDataContent(rawContent: string): SyncData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent.replace(/^\uFEFF/, ''));
  } catch {
    throw new GistError('INVALID_DATA', 'Remote bookmarks.json contains invalid JSON');
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as SyncData).items)) {
    throw new GistError('INVALID_DATA', 'Remote bookmarks.json has an unexpected format');
  }

  const record = parsed as { version?: unknown; updatedAt?: unknown; browser?: unknown; items: unknown[] };
  const sanitizedItems: BookmarkItem[] = [];

  for (let index = 0; index < record.items.length; index += 1) {
    const entry = record.items[index];
    if (!entry || typeof entry !== 'object') {
      throw new GistError('INVALID_DATA', `Remote bookmarks.json contains an invalid entry at index ${index}`);
    }
    const candidate = entry as Partial<BookmarkItem>;
    if (typeof candidate.id !== 'string' || !candidate.id.trim()) {
      throw new GistError('INVALID_DATA', `Remote bookmarks.json entry at index ${index} is missing an id`);
    }
    sanitizedItems.push({
      id: candidate.id,
      parentId: typeof candidate.parentId === 'string' && candidate.parentId ? candidate.parentId : undefined,
      rootRole: normalizeRootRole(candidate.rootRole),
      title: typeof candidate.title === 'string' ? candidate.title : '',
      url: typeof candidate.url === 'string' && candidate.url ? candidate.url : undefined,
      order: typeof candidate.order === 'number' && Number.isFinite(candidate.order) ? candidate.order : index,
      createdAt:
        typeof candidate.createdAt === 'number' && Number.isFinite(candidate.createdAt)
          ? candidate.createdAt
          : 0
    });
  }

  return {
    version: typeof record.version === 'string' ? record.version : '2.0',
    updatedAt: typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) ? record.updatedAt : 0,
    browser: typeof record.browser === 'string' ? record.browser : '',
    items: sanitizedItems
  };
}

export async function createGist(token: string, initialData?: SyncData): Promise<CreateGistResult> {
  const payload: SyncData = initialData ?? {
    version: SYNC_DATA_VERSION,
    updatedAt: Date.now(),
    browser: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    items: []
  };

  const response = await fetchWithTimeout(
    `${GITHUB_API_BASE}/gists`,
    {
      method: 'POST',
      headers: buildGitHubHeaders(token, { includeJsonContentType: true }),
      body: JSON.stringify({
        description: 'Re:Mark Bookmarks',
        public: false,
        files: {
          [BOOKMARKS_FILENAME]: {
            content: JSON.stringify(payload)
          }
        }
      })
    },
    'Gist creation'
  );

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw classifyGitHubResponseError(response.status, response.headers, bodyText, 'Gist creation');
  }

  const gist = await readResponseJson<{
    id?: string;
    updated_at?: string;
    history?: Array<{ version?: string }>;
  }>(response, 'Gist creation');
  if (!gist.id) {
    throw new GistError('INVALID_DATA', 'GitHub did not return a Gist ID');
  }
  const revision = gist.history?.[0]?.version || gist.updated_at || undefined;
  return {
    id: gist.id,
    etag: response.headers.get('etag') ?? undefined,
    ...(revision ? { revision } : {})
  };
}

export async function fetchGistConditional(
  token: string,
  gistId: string,
  ifNoneMatch?: string
): Promise<FetchGistConditionalResult> {
  const response = await fetchWithTimeout(
    `${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId.trim())}`,
    {
      method: 'GET',
      headers: buildGitHubHeaders(token, { ifNoneMatch })
    },
    'Gist fetch'
  );

  if (response.status === 304) {
    return {
      notModified: true,
      data: null,
      etag: response.headers.get('etag') ?? ifNoneMatch
    };
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw classifyGitHubResponseError(response.status, response.headers, bodyText, 'Gist fetch');
  }

  const etag = response.headers.get('etag') ?? undefined;
  const gist = await readResponseJson<{
    updated_at?: string;
    history?: Array<{ version?: string }>;
    files?: Record<string, { truncated?: boolean; raw_url?: string; content?: string }>;
  }>(response, 'Gist fetch');
  const gistUpdatedAtMs = gist.updated_at ? Date.parse(gist.updated_at) || 0 : 0;
  const revision = gist.history?.[0]?.version || gist.updated_at || undefined;
  const file = gist.files?.[BOOKMARKS_FILENAME];
  if (!file) {
    return {
      notModified: false,
      data: null,
      etag,
      ...(revision ? { revision } : {})
    };
  }

  const applyGistFallbackTimestamp = (parsed: SyncData): SyncData => {
    if (parsed.updatedAt <= 0 && gistUpdatedAtMs > 0) {
      return { ...parsed, updatedAt: gistUpdatedAtMs };
    }
    return parsed;
  };

  if (file.truncated && file.raw_url) {
    if (!isTrustedGistRawUrl(file.raw_url)) {
      throw new GistError('INVALID_DATA', 'Gist raw content URL is not hosted on gist.githubusercontent.com');
    }
    const rawResponse = await fetchWithTimeout(
      file.raw_url,
      { method: 'GET' },
      'Gist raw content fetch'
    );
    if (!rawResponse.ok) {
      const bodyText = await rawResponse.text().catch(() => '');
      throw classifyGitHubResponseError(
        rawResponse.status,
        rawResponse.headers,
        bodyText,
        'Gist raw content fetch'
      );
    }
    const content = await readResponseText(rawResponse, 'Gist raw content fetch');
    return {
      notModified: false,
      data: applyGistFallbackTimestamp(parseSyncDataContent(content)),
      etag,
      ...(revision ? { revision } : {})
    };
  }

  if (typeof file.content !== 'string') {
    return {
      notModified: false,
      data: null,
      etag,
      ...(revision ? { revision } : {})
    };
  }

  return {
    notModified: false,
    data: applyGistFallbackTimestamp(parseSyncDataContent(file.content)),
    etag,
    ...(revision ? { revision } : {})
  };
}

export async function fetchGist(token: string, gistId: string): Promise<SyncData | null> {
  const result = await fetchGistConditional(token, gistId);
  return result.data;
}

export async function updateGist(token: string, gistId: string, data: SyncData): Promise<UpdateGistResult> {
  const response = await fetchWithTimeout(
    `${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId.trim())}`,
    {
      method: 'PATCH',
      headers: buildGitHubHeaders(token, { includeJsonContentType: true }),
      body: JSON.stringify({
        files: {
          [BOOKMARKS_FILENAME]: {
            content: JSON.stringify(data)
          }
        }
      })
    },
    'Gist update'
  );

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw classifyGitHubResponseError(response.status, response.headers, bodyText, 'Gist update');
  }

  let revision: string | undefined;
  try {
    const gist = (await response.json()) as {
      updated_at?: string;
      history?: Array<{ version?: string }>;
    };
    revision = gist.history?.[0]?.version || gist.updated_at || undefined;
  } catch {}

  return {
    etag: response.headers.get('etag') ?? undefined,
    ...(revision ? { revision } : {})
  };
}

export async function discoverRemarkGists(token: string): Promise<DiscoveredGist[]> {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    throw new GistError('MISSING_TOKEN', 'GitHub token is missing');
  }

  const response = await fetchWithTimeout(
    `${GITHUB_API_BASE}/gists?per_page=100`,
    {
      method: 'GET',
      headers: buildGitHubHeaders(trimmedToken)
    },
    'Gist list'
  );

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw classifyGitHubResponseError(response.status, response.headers, bodyText, 'Gist list');
  }

  const rawList = await readResponseJson<
    Array<{
      id?: string;
      description?: string | null;
      public?: boolean;
      updated_at?: string;
      html_url?: string;
      files?: Record<string, { filename?: string }>;
    }>
  >(response, 'Gist list');

  if (!Array.isArray(rawList)) return [];

  const matches: DiscoveredGist[] = [];
  for (const item of rawList) {
    if (!item?.id || !item.files) continue;
    const hasBookmarksFile = Boolean(item.files[BOOKMARKS_FILENAME]);
    if (!hasBookmarksFile) continue;

    matches.push({
      id: item.id,
      description: item.description?.trim() || 'Re:Mark Bookmarks',
      isPublic: Boolean(item.public),
      updatedAt: item.updated_at ? Date.parse(item.updated_at) || 0 : 0,
      filename: BOOKMARKS_FILENAME,
      htmlUrl: item.html_url || getGistHtmlUrl(item.id)
    });
  }

  matches.sort((a, b) => b.updatedAt - a.updatedAt);
  return matches;
}

export async function testGitHubConnection(token: string, gistId?: string): Promise<GitHubConnectionResult> {
  const startedAt = Date.now();
  const trimmedToken = token.trim();
  const trimmedGistId = gistId?.trim() ?? '';

  if (!trimmedToken) {
    return {
      ok: false,
      latencyMs: 0,
      errorCode: 'MISSING_TOKEN'
    };
  }

  try {
    const userPromise = fetchWithTimeout(
      `${GITHUB_API_BASE}/user`,
      {
        method: 'GET',
        headers: buildGitHubHeaders(trimmedToken)
      },
      'GitHub auth check'
    );

    const gistPromise = trimmedGistId
      ? fetchGist(trimmedToken, trimmedGistId).then(
          data => ({ ok: true as const, data }),
          err => ({ ok: false as const, err })
        )
      : null;

    const userResponse = await userPromise;

    if (!userResponse.ok) {
      const bodyText = await userResponse.text().catch(() => '');
      const err = classifyGitHubResponseError(
        userResponse.status,
        userResponse.headers,
        bodyText,
        'GitHub auth check'
      );
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        errorCode: err.code,
        errorDetail: err.detail,
        retryAfterMinutes: err.retryAfterMinutes
      };
    }

    const user = await readResponseJson<{ login?: string }>(userResponse, 'GitHub auth check');
    const scopesHeader = userResponse.headers.get('x-oauth-scopes');
    const hasGistScope =
      scopesHeader === null
        ? null
        : scopesHeader
            .split(',')
            .map(scope => scope.trim().toLowerCase())
            .includes('gist');

    if (hasGistScope === false) {
      return {
        ok: false,
        username: user.login,
        hasGistScope: false,
        latencyMs: Date.now() - startedAt,
        errorCode: 'PERMISSION_DENIED'
      };
    }

    if (!gistPromise) {
      if (hasGistScope === null) {
        const probeResponse = await fetchWithTimeout(
          `${GITHUB_API_BASE}/gists?per_page=1`,
          {
            method: 'GET',
            headers: buildGitHubHeaders(trimmedToken)
          },
          'GitHub Gist permission check'
        );
        if (!probeResponse.ok) {
          const bodyText = await probeResponse.text().catch(() => '');
          const err = classifyGitHubResponseError(
            probeResponse.status,
            probeResponse.headers,
            bodyText,
            'GitHub Gist permission check'
          );
          return {
            ok: false,
            username: user.login,
            hasGistScope: err.code === 'PERMISSION_DENIED' ? false : null,
            latencyMs: Date.now() - startedAt,
            errorCode: err.code,
            errorDetail: err.detail,
            retryAfterMinutes: err.retryAfterMinutes
          };
        }
      }

      return {
        ok: true,
        username: user.login,
        hasGistScope,
        latencyMs: Date.now() - startedAt
      };
    }

    const gistResult = await gistPromise;
    if (!gistResult.ok) {
      throw gistResult.err;
    }

    const gistData = gistResult.data;
    const gistBookmarkCount = gistData?.items.filter(item => Boolean(item.url)).length ?? 0;

    return {
      ok: true,
      username: user.login,
      hasGistScope,
      gistAccessible: true,
      gistBookmarkCount,
      gistUpdatedAt: gistData?.updatedAt,
      latencyMs: Date.now() - startedAt
    };
  } catch (err) {
    const gistErr = err instanceof GistError ? err : new GistError('UNKNOWN', String(err));
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: gistErr.code,
      errorDetail: gistErr.detail,
      retryAfterMinutes: gistErr.retryAfterMinutes
    };
  }
}
