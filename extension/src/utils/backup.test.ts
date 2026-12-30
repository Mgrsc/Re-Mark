import { describe, expect, it } from 'bun:test';
import type { BookmarkItem } from '../types';
import {
  buildBackupPayload,
  buildNetscapeHtmlBackup,
  formatBackupFilename,
  parseAnyBackupFile,
  parseBackupPayload,
  parseNetscapeHtmlBackup
} from './backup';

describe('backup utilities', () => {
  it('round-trips valid JSON backup payloads and strips legacy extra fields', () => {
    const items: BookmarkItem[] = [
      { id: 'n-0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'n-1', parentId: 'n-0', title: 'Docs', url: 'https://example.com', order: 1, createdAt: 100 }
    ];

    const payload = buildBackupPayload(items, 'TestBrowser');
    const withLegacy = JSON.stringify({
      ...payload,
      items: [
        payload.items[0],
        { ...payload.items[1], ai: { summary: 'legacy', tags: ['old'] } }
      ]
    });

    const parsed = parseBackupPayload(withLegacy);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[1]).toEqual({
      id: 'n-1',
      parentId: 'n-0',
      rootRole: undefined,
      title: 'Docs',
      url: 'https://example.com',
      order: 1,
      createdAt: 100
    });
  });

  it('round-trips Netscape HTML bookmark exports and preserves folders', () => {
    const items: BookmarkItem[] = [
      { id: 'n-0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'n-1', parentId: 'n-0', title: 'Dev & Docs', order: 1, createdAt: 1700000000000 },
      {
        id: 'n-2',
        parentId: 'n-1',
        title: 'GitHub <Home>',
        url: 'https://github.com/?a=1&b=2',
        order: 2,
        createdAt: 1700000000000
      }
    ];

    const html = buildNetscapeHtmlBackup(items);
    expect(html).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
    expect(html).toContain('PERSONAL_TOOLBAR_FOLDER="true"');

    const parsed = parseNetscapeHtmlBackup(html);
    const urls = parsed.items.filter(item => item.url);
    expect(urls).toHaveLength(1);
    expect(urls[0]?.title).toBe('GitHub <Home>');
    expect(urls[0]?.url).toBe('https://github.com/?a=1&b=2');

    const autoParsed = parseAnyBackupFile(html, 'bookmarks.html');
    expect(autoParsed.items.filter(item => item.url)).toHaveLength(1);
  });

  it('rejects malformed or empty backup files', () => {
    expect(() => parseBackupPayload('{not-json')).toThrow('Invalid JSON file');
    expect(() => parseBackupPayload('{}')).toThrow('Backup file is missing bookmark items');
    expect(() => parseBackupPayload(JSON.stringify({ items: [] }))).toThrow('Backup file contains no bookmarks');
    expect(() => parseNetscapeHtmlBackup('<html><body>empty</body></html>')).toThrow(
      'Invalid Netscape bookmark HTML file'
    );
  });

  it('formats deterministic timestamped backup filenames for JSON and HTML', () => {
    const sampleDate = new Date(2026, 4, 9, 8, 7);
    expect(formatBackupFilename('json', sampleDate)).toBe('remark-bookmarks-20260509-0807.json');
    expect(formatBackupFilename('html', sampleDate)).toBe('remark-bookmarks-20260509-0807.html');
  });

  it('preserves user folders containing root-like words and decodes named and numeric HTML entities', () => {
    const html = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<DL><p>',
      '  <DT><H3>Bookmarks Menu</H3>',
      '  <DL><p>',
      '    <DT><A HREF="https://menu.example/?q=1&amp;b=2">It&apos;s &#x2014; &amp;lt;Menu&#39;s&gt; &#65;</A>',
      '  </DL><p>',
      '  <DT><H3>Other Projects</H3>',
      '  <DL><p>',
      '    <DT><A HREF="https://proj.example">Project Link</A>',
      '  </DL><p>',
      '  <DT><H3>Restaurant Menu</H3>',
      '  <DL><p>',
      '    <DT><A HREF="https://food.example">Food Link</A>',
      '  </DL><p>',
      '</DL><p>'
    ].join('\n');

    const parsed = parseNetscapeHtmlBackup(html);
    const menuRoot = parsed.items.find(item => item.rootRole === 'menu');
    const otherRoot = parsed.items.find(item => item.rootRole === 'other');
    const menuLink = parsed.items.find(item => item.url === 'https://menu.example/?q=1&b=2');
    const otherProjectsFolder = parsed.items.find(item => !item.url && item.title === 'Other Projects');
    const restaurantMenuFolder = parsed.items.find(item => !item.url && item.title === 'Restaurant Menu');

    expect(menuLink?.parentId).toBe(menuRoot?.id);
    expect(menuLink?.title).toBe("It's \u2014 &lt;Menu's> A");
    expect(otherProjectsFolder?.parentId).toBe(otherRoot?.id);
    expect(restaurantMenuFolder?.parentId).toBe(otherRoot?.id);
    expect(parsed.items.find(item => item.url === 'https://proj.example')?.parentId).toBe(
      otherProjectsFolder?.id
    );
  });

  it('round-trips apostrophe URLs, empty titles, non-EN/ZH root titles, UTF-8 BOM, JSON containing <dl, and Firefox HTML', () => {
    const items: BookmarkItem[] = [
      { id: 'r1', rootRole: 'bar', title: 'Lesezeichen-Symbolleiste', order: 0, createdAt: 0 },
      {
        id: 'b1',
        parentId: 'r1',
        title: '',
        url: "https://en.wikipedia.org/wiki/O'Reilly_Media",
        order: 1,
        createdAt: 1700000000000
      },
      { id: 'r2', rootRole: 'other', title: 'Weitere Lesezeichen', order: 2, createdAt: 0 },
      {
        id: 'b2',
        parentId: 'r2',
        title: '<dl> JSON Title',
        url: 'https://example.com/<dl>',
        order: 3,
        createdAt: 1700000000000
      }
    ];

    const html = buildNetscapeHtmlBackup(items);
    const parsedHtml = parseAnyBackupFile(`\uFEFF${html}`, 'export.html');
    const barRoot = parsedHtml.items.find(item => item.rootRole === 'bar');
    const otherRoot = parsedHtml.items.find(item => item.rootRole === 'other');
    const iconOnly = parsedHtml.items.find(item => item.url === "https://en.wikipedia.org/wiki/O'Reilly_Media");
    const otherItem = parsedHtml.items.find(item => item.url === 'https://example.com/<dl>');

    expect(iconOnly?.title).toBe('');
    expect(iconOnly?.parentId).toBe(barRoot?.id);
    expect(otherItem?.parentId).toBe(otherRoot?.id);

    const jsonWithDl = `\uFEFF${JSON.stringify(buildBackupPayload(items))}`;
    const parsedJson = parseAnyBackupFile(jsonWithDl, 'backup.json');
    expect(parsedJson.items.filter(item => item.url)).toHaveLength(2);

    const firefoxHtml = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<H1>Bookmarks Menu</H1>',
      '<DL><p>',
      '  <DT><A HREF="https://en.wikipedia.org/wiki/O\'Reilly">O\'Reilly</A>',
      '  <DT><H3>Dangling Folder</H3>',
      '  <DT><A HREF="https://after-dangling.dev">After</A>',
      '  <DT><H3 UNFILED_BOOKMARKS_FOLDER="true">Weitere</H3>',
      '  <DL><p>',
      '    <DT><A HREF="https://unfiled.dev">Unfiled</A>',
      '  </DL><p>',
      '</DL><p>'
    ].join('\n');

    const parsedFirefox = parseNetscapeHtmlBackup(firefoxHtml);
    const fxMenu = parsedFirefox.items.find(item => item.rootRole === 'menu');
    const fxOther = parsedFirefox.items.find(item => item.rootRole === 'other');
    expect(parsedFirefox.items.find(item => item.url === "https://en.wikipedia.org/wiki/O'Reilly")?.parentId).toBe(
      fxMenu?.id
    );
    expect(parsedFirefox.items.find(item => item.url === 'https://after-dangling.dev')?.parentId).toBe(
      fxMenu?.id
    );
    expect(parsedFirefox.items.find(item => item.url === 'https://unfiled.dev')?.parentId).toBe(
      fxOther?.id
    );
  });

  it('handles prototype-property folder names safely and enforces maximum nesting depth', () => {
    const protoHtml = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<DL><p>',
      '  <DT><H3>constructor</H3>',
      '  <DL><p>',
      '    <DT><A HREF="https://safe.example">Safe</A>',
      '  </DL><p>',
      '  <DT><H3>__proto__</H3>',
      '  <DL><p>',
      '    <DT><A HREF="https://proto.example">Proto</A>',
      '  </DL><p>',
      '</DL><p>'
    ].join('\n');

    const parsedProto = parseNetscapeHtmlBackup(protoHtml);
    expect(parsedProto.items.filter(item => item.url)).toHaveLength(2);
    expect(() => buildNetscapeHtmlBackup(parsedProto.items)).not.toThrow();

    const makeDeepHtml = (depth: number) =>
      `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>${'<DT><H3>F</H3><DL><p>'.repeat(depth)}<DT><A HREF="https://deep.example">Deep</A>${'</DL><p>'.repeat(depth + 1)}`;

    expect(() => parseNetscapeHtmlBackup(makeDeepHtml(127))).not.toThrow();
    expect(() => parseNetscapeHtmlBackup(makeDeepHtml(129))).toThrow(/maximum depth/i);
  });
});
