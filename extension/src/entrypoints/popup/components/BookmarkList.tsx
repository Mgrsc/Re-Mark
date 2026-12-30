import { memo, type RefObject } from 'react';
import { FaviconBadge } from '../../../components/FaviconBadge';
import { HighlightedText } from '../../../components/HighlightedText';
import { Icons } from '../../../components/Icons';
import type { SearchableBookmarkItem } from '../../../types';
import type { PopupCopy } from '../copy';

interface BookmarkRowProps {
  item: SearchableBookmarkItem;
  index: number;
  isActive: boolean;
  isKeyboardActive: boolean;
  isCopied: boolean;
  highlightPattern: RegExp | null;
  copyUrlTitle: string;
  copiedUrlTitle: string;
  openBgTitle: string;
  onActivate: (index: number) => void;
  onOpen: (item: SearchableBookmarkItem, inBackground: boolean) => void;
  onCopyUrl: (id: string, url: string) => void;
}

const BookmarkRow = memo(function BookmarkRow({
  item,
  index,
  isActive,
  isKeyboardActive,
  isCopied,
  highlightPattern,
  copyUrlTitle,
  copiedUrlTitle,
  openBgTitle,
  onActivate,
  onOpen,
  onCopyUrl
}: BookmarkRowProps) {
  return (
    <div
      id={`bm-opt-${index}`}
      role="option"
      aria-selected={isActive}
      data-result-index={index}
      className={`bm-row ${isActive ? 'active' : ''} ${isKeyboardActive ? 'keyboard-active' : ''}`}
      onMouseEnter={() => onActivate(index)}
      onMouseDown={event => {
        if (event.button === 1) {
          event.preventDefault();
        }
      }}
      onAuxClick={event => {
        if (event.button === 1) {
          event.preventDefault();
          onOpen(item, true);
        }
      }}
      onClick={event => onOpen(item, event.metaKey || event.ctrlKey)}
    >
      <FaviconBadge url={item.url} host={item.host} title={item.title} />

      <div className="bm-main">
        <div className="bm-title">
          <HighlightedText text={item.title} pattern={highlightPattern} />
        </div>
        <div className="bm-meta">
          {item.leafFolder && (
            <span className="bm-folder-tag" title={item.folderPath}>
              <span className="bm-folder-tag-text">
                <HighlightedText text={item.leafFolder} pattern={highlightPattern} />
              </span>
            </span>
          )}
          <span className="bm-url" title={item.url}>
            <HighlightedText text={item.displayUrl} pattern={highlightPattern} />
          </span>
        </div>
      </div>

      <div className="bm-row-actions">
        <button
          type="button"
          tabIndex={-1}
          className={`bm-mini-btn ${isCopied ? 'copied' : ''}`}
          title={isCopied ? copiedUrlTitle : copyUrlTitle}
          aria-label={isCopied ? copiedUrlTitle : copyUrlTitle}
          onClick={event => {
            event.stopPropagation();
            onCopyUrl(item.id, item.url);
          }}
        >
          {isCopied ? <Icons.Check size={13} /> : <Icons.Copy size={13} />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          className="bm-mini-btn"
          title={openBgTitle}
          aria-label={openBgTitle}
          onClick={event => {
            event.stopPropagation();
            onOpen(item, true);
          }}
        >
          <Icons.External size={13} />
        </button>
      </div>
    </div>
  );
});

interface BookmarkListProps {
  listId: string;
  items: SearchableBookmarkItem[];
  heading: string;
  emptyText: string;
  isLoaded: boolean;
  remainingCount: number;
  activeIndex: number;
  isKeyboardNav: boolean;
  hasBottomFade: boolean;
  copiedId: string | null;
  highlightPattern: RegExp | null;
  listRef: RefObject<HTMLDivElement | null>;
  t: PopupCopy;
  onActivate: (index: number) => void;
  onOpen: (item: SearchableBookmarkItem, inBackground: boolean) => void;
  onCopyUrl: (id: string, url: string) => void;
  onLoadMore: () => void;
}

export const BookmarkList = memo(function BookmarkList({
  listId,
  items,
  heading,
  emptyText,
  isLoaded,
  remainingCount,
  activeIndex,
  isKeyboardNav,
  hasBottomFade,
  copiedId,
  highlightPattern,
  listRef,
  t,
  onActivate,
  onOpen,
  onCopyUrl,
  onLoadMore
}: BookmarkListProps) {
  return (
    <div className="bm-stage">
      <div className="bm-stage-header">
        <span className="bm-stage-title">{isLoaded ? heading : ''}</span>
        {items.length > 0 && <span className="bm-shortcut-hint">{t.shortcutHint}</span>}
      </div>

      {!isLoaded ? (
        <div className="bm-list thin-scroll" ref={listRef} />
      ) : items.length === 0 ? (
        <div className="bm-empty">
          <span>{emptyText}</span>
        </div>
      ) : (
        <div
          className={`bm-list-scroll thin-scroll ${hasBottomFade ? 'has-bottom-fade' : ''}`}
          ref={listRef}
        >
          <div id={listId} className="bm-list" role="listbox">
            {items.map((item, idx) => (
              <BookmarkRow
                key={item.id}
                item={item}
                index={idx}
                isActive={idx === activeIndex}
                isKeyboardActive={idx === activeIndex && isKeyboardNav}
                isCopied={copiedId === item.id}
                highlightPattern={highlightPattern}
                copyUrlTitle={t.copyUrl}
                copiedUrlTitle={t.copiedUrl}
                openBgTitle={t.openInNewTab}
                onActivate={onActivate}
                onOpen={onOpen}
                onCopyUrl={onCopyUrl}
              />
            ))}
          </div>
          {remainingCount > 0 && (
            <button type="button" className="bm-load-more" onClick={onLoadMore}>
              {t.loadMore(remainingCount)}
            </button>
          )}
        </div>
      )}
    </div>
  );
});
