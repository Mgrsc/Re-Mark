import { afterEach, describe, expect, it } from 'bun:test';
import {
  classifyGitHubResponseError,
  createGist,
  discoverRemarkGists,
  fetchGistConditional,
  GistError,
  isAuthFailureCode,
  isConfigFailureCode,
  parseSyncDataContent,
  testGitHubConnection
} from './gist';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('classifyGitHubResponseError', () => {
  it('classifies 401 as AUTH_EXPIRED with API message detail', () => {
    const err = classifyGitHubResponseError(
      401,
      new Headers(),
      JSON.stringify({ message: 'Bad credentials' }),
      'Gist update'
    );
    expect(err.code).toBe('AUTH_EXPIRED');
    expect(err.detail).toBe('Bad credentials');
  });

  it('distinguishes 403 rate limit from 403 permission denied', () => {
    const resetEpoch = Math.floor(Date.now() / 1000) + 300;
    const rateLimited = classifyGitHubResponseError(
      403,
      new Headers({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetEpoch) }),
      JSON.stringify({ message: 'API rate limit exceeded' }),
      'Gist fetch'
    );
    expect(rateLimited.code).toBe('RATE_LIMITED');
    expect(rateLimited.retryAfterMinutes).toBeGreaterThanOrEqual(4);

    const forbidden = classifyGitHubResponseError(
      403,
      new Headers({ 'x-ratelimit-remaining': '4999' }),
      JSON.stringify({ message: 'Resource not accessible by personal access token' }),
      'Gist update'
    );
    expect(forbidden.code).toBe('PERMISSION_DENIED');
  });

  it('classifies 404, 422, and 502 cleanly and separates NOT_FOUND from auth failures', () => {
    expect(classifyGitHubResponseError(404, new Headers(), '', 'Gist fetch').code).toBe('NOT_FOUND');
    expect(classifyGitHubResponseError(422, new Headers(), '', 'Gist update').code).toBe('INVALID_DATA');
    expect(classifyGitHubResponseError(502, new Headers(), '', 'Gist update').code).toBe('NETWORK_ERROR');
    expect(isAuthFailureCode('AUTH_EXPIRED')).toBe(true);
    expect(isAuthFailureCode('PERMISSION_DENIED')).toBe(true);
    expect(isAuthFailureCode('NOT_FOUND')).toBe(false);
    expect(isConfigFailureCode('NOT_FOUND')).toBe(true);
  });

  it('parses both numeric seconds and RFC 9110 HTTP-date Retry-After headers', () => {
    const numeric = classifyGitHubResponseError(
      429,
      new Headers({ 'retry-after': '125' }),
      '',
      'Gist fetch'
    );
    expect(numeric.code).toBe('RATE_LIMITED');
    expect(numeric.retryAfterMinutes).toBe(3);

    const futureDate = new Date(Date.now() + 240_000).toUTCString();
    const httpDate = classifyGitHubResponseError(
      429,
      new Headers({ 'retry-after': futureDate }),
      '',
      'Gist fetch'
    );
    expect(httpDate.code).toBe('RATE_LIMITED');
    expect(httpDate.retryAfterMinutes).toBeGreaterThanOrEqual(3);
    expect(httpDate.retryAfterMinutes).toBeLessThanOrEqual(5);
  });
});

describe('ETag conditional fetch, atomic create, and Gist discovery', () => {
  it('returns notModified on HTTP 304 and forwards If-None-Match header', async () => {
    let seenHeader: string | null = null;
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenHeader = headers.get('If-None-Match');
      return new Response(null, { status: 304, headers: { etag: 'W/"etag-1"' } });
    }) as unknown as typeof fetch;

    const result = await fetchGistConditional('ghp_valid', 'gist123', 'W/"etag-1"');
    expect(seenHeader as string | null).toBe('W/"etag-1"');
    expect(result).toEqual({
      notModified: true,
      data: null,
      etag: 'W/"etag-1"'
    });
  });

  it('creates a private Gist with initial bookmark payload in a single request', async () => {
    let sentBody = '';
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      sentBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ id: 'new-gist-1' }), {
        status: 201,
        headers: { etag: '"etag-created"' }
      });
    }) as unknown as typeof fetch;

    const created = await createGist('ghp_valid', {
      version: '3.0',
      updatedAt: 12345,
      browser: 'Test',
      items: [{ id: 'n-0', title: 'Bookmarks Bar', rootRole: 'bar', order: 0, createdAt: 0 }]
    });

    expect(created).toEqual({ id: 'new-gist-1', etag: '"etag-created"' });
    expect(sentBody).toContain('Bookmarks Bar');
  });

  it('discovers only gists containing bookmarks.json sorted by updatedAt desc with per_page=100', async () => {
    let seenUrl = '';
    globalThis.fetch = (async (url: string) => {
      seenUrl = url;
      return new Response(
        JSON.stringify([
          {
            id: 'unrelated',
            description: 'Notes',
            public: false,
            updated_at: '2026-06-01T00:00:00Z',
            files: { 'notes.md': { filename: 'notes.md' } }
          },
          {
            id: 'older-remark',
            description: 'Re:Mark Old',
            public: false,
            updated_at: '2026-05-01T00:00:00Z',
            files: { 'bookmarks.json': { filename: 'bookmarks.json' } }
          },
          {
            id: 'newer-remark',
            description: 'Re:Mark Bookmarks',
            public: false,
            updated_at: '2026-07-01T00:00:00Z',
            files: { 'bookmarks.json': { filename: 'bookmarks.json' } }
          }
        ]),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const gists = await discoverRemarkGists('ghp_valid');
    expect(seenUrl).toContain('per_page=100');
    expect(gists.map(g => g.id)).toEqual(['newer-remark', 'older-remark']);
  });
});

describe('testGitHubConnection', () => {
  it('returns MISSING_TOKEN when token is blank', async () => {
    const result = await testGitHubConnection('   ');
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('MISSING_TOKEN');
  });

  it('detects classic token missing gist scope', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ login: 'octocat' }), {
        status: 200,
        headers: { 'x-oauth-scopes': 'repo, read:user' }
      })) as unknown as typeof fetch;

    const result = await testGitHubConnection('ghp_test');
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('PERMISSION_DENIED');
    expect(result.hasGistScope).toBe(false);
  });

  it('verifies user and Gist accessibility when Gist ID is provided', async () => {
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ login: 'octocat' }), {
          status: 200,
          headers: { 'x-oauth-scopes': 'gist' }
        });
      }
      return new Response(
        JSON.stringify({
          files: {
            'bookmarks.json': {
              content: JSON.stringify({
                version: '3.0',
                updatedAt: 1700000000000,
                browser: 'Chrome',
                items: [
                  { id: 'n-0', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
                  { id: 'n-1', parentId: 'n-0', title: 'GitHub', url: 'https://github.com', order: 1, createdAt: 0 }
                ]
              })
            }
          }
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const result = await testGitHubConnection('ghp_valid', 'abc123');
    expect(result.ok).toBe(true);
    expect(result.username).toBe('octocat');
    expect(result.hasGistScope).toBe(true);
    expect(result.gistAccessible).toBe(true);
    expect(result.gistBookmarkCount).toBe(1);
  });

  it('reports AUTH_EXPIRED when GitHub returns 401 even when Gist ID is checked in parallel', async () => {
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      requestedUrls.push(url);
      return new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });
    }) as unknown as typeof fetch;

    const result = await testGitHubConnection('ghp_expired', 'gist-123');
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('AUTH_EXPIRED');
    expect(result.errorDetail).toBe('Bad credentials');
    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls[0]).toContain('/user');
    expect(requestedUrls[1]).toContain('/gists/gist-123');
  });

  it('probes /gists for fine-grained PATs without gistId and detects missing Gists permission', async () => {
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ login: 'octocat' }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: 'Resource not accessible by personal access token' }), {
        status: 403
      });
    }) as unknown as typeof fetch;

    const result = await testGitHubConnection('github_pat_no_gist');
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('PERMISSION_DENIED');
    expect(result.hasGistScope).toBe(false);
  });
});

describe('parseSyncDataContent', () => {
  it('validates and sanitizes remote bookmark items including menu rootRole', () => {
    const parsed = parseSyncDataContent(
      JSON.stringify({
        version: '3.0',
        updatedAt: 1700000000000,
        browser: 'Firefox',
        items: [
          { id: 'n-0', rootRole: 'menu', title: 'Bookmarks Menu', order: 0, createdAt: 0 },
          {
            id: 'n-1',
            parentId: 'n-0',
            title: 123,
            url: 'https://mozilla.org',
            order: Number.NaN,
            createdAt: 'bad'
          }
        ]
      })
    );

    expect(parsed.items).toEqual([
      { id: 'n-0', parentId: undefined, rootRole: 'menu', title: 'Bookmarks Menu', url: undefined, order: 0, createdAt: 0 },
      { id: 'n-1', parentId: 'n-0', rootRole: undefined, title: '', url: 'https://mozilla.org', order: 1, createdAt: 0 }
    ]);
  });

  it('throws INVALID_DATA GistError for malformed entries or missing ids', () => {
    for (const badPayload of [
      JSON.stringify({ items: [null] }),
      JSON.stringify({ items: [{ title: 'No ID' }] }),
      JSON.stringify({ items: [{ id: '   ', title: 'Blank ID' }] })
    ]) {
      try {
        parseSyncDataContent(badPayload);
        expect.unreachable('Expected parseSyncDataContent to throw');
      } catch (err) {
        expect(err).toBeInstanceOf(GistError);
        expect((err as GistError).code).toBe('INVALID_DATA');
      }
    }
  });
});
