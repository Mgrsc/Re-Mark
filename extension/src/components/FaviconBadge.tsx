import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  getCachedFaviconResolution,
  getDomainMonogram,
  getFaviconUrl,
  isDefaultChromeFavicon,
  peekCachedFaviconResolution,
  setCachedFaviconResolution
} from '../utils/favicon';

interface FaviconBadgeProps {
  url: string;
  host: string;
  title: string;
}

type BadgePhase = 'checking' | 'ready' | 'fallback';

export const FaviconBadge = memo(function FaviconBadge({ url, host, title }: FaviconBadgeProps) {
  const faviconUrl = getFaviconUrl(url, 32);
  const imgRef = useRef<HTMLImageElement>(null);
  const mountedRef = useRef(true);
  const activeUrlRef = useRef<string | null>(faviconUrl);
  const verifyingUrlRef = useRef<string | null>(null);
  activeUrlRef.current = faviconUrl;

  const [resolved, setResolved] = useState<{ url: string; phase: BadgePhase } | null>(() => {
    if (!faviconUrl) return null;
    const cached = peekCachedFaviconResolution(faviconUrl);
    if (cached === 'valid') return { url: faviconUrl, phase: 'ready' };
    if (cached === 'default') return { url: faviconUrl, phase: 'fallback' };
    return null;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const cachedState = faviconUrl ? peekCachedFaviconResolution(faviconUrl) : undefined;
  const phase: BadgePhase = !faviconUrl
    ? 'fallback'
    : resolved && resolved.url === faviconUrl
      ? resolved.phase
      : cachedState === 'valid'
        ? 'ready'
        : cachedState === 'default'
          ? 'fallback'
          : 'checking';

  useEffect(() => {
    if (faviconUrl && cachedState) {
      getCachedFaviconResolution(faviconUrl);
    }
  }, [faviconUrl, cachedState]);

  const verifyLoadedImage = useCallback((img: HTMLImageElement, targetUrl: string) => {
    if (verifyingUrlRef.current === targetUrl) return;
    verifyingUrlRef.current = targetUrl;
    isDefaultChromeFavicon(img, 32)
      .then(isDefault => {
        setCachedFaviconResolution(targetUrl, isDefault ? 'default' : 'valid');
        if (!mountedRef.current || activeUrlRef.current !== targetUrl) return;
        setResolved({ url: targetUrl, phase: isDefault ? 'fallback' : 'ready' });
      })
      .catch(() => {
        if (!mountedRef.current || activeUrlRef.current !== targetUrl) return;
        setResolved({ url: targetUrl, phase: 'ready' });
      })
      .finally(() => {
        if (verifyingUrlRef.current === targetUrl) {
          verifyingUrlRef.current = null;
        }
      });
  }, []);

  useEffect(() => {
    if (!faviconUrl || phase !== 'checking') return;
    const img = imgRef.current;
    if (!img || !img.complete) return;
    if (img.naturalWidth === 0) {
      setCachedFaviconResolution(faviconUrl, 'default');
      setResolved({ url: faviconUrl, phase: 'fallback' });
      return;
    }
    verifyLoadedImage(img, faviconUrl);
  }, [faviconUrl, phase, verifyLoadedImage]);

  if (faviconUrl && phase !== 'fallback') {
    return (
      <span className="favicon-box" aria-hidden="true">
        <img
          ref={imgRef}
          src={faviconUrl}
          alt=""
          className={`favicon-img ${phase === 'ready' ? 'is-ready' : 'is-pending'}`}
          loading="lazy"
          decoding="async"
          onLoad={event => {
            if (phase === 'ready') return;
            verifyLoadedImage(event.currentTarget, faviconUrl);
          }}
          onError={() => {
            setCachedFaviconResolution(faviconUrl, 'default');
            setResolved({ url: faviconUrl, phase: 'fallback' });
          }}
        />
      </span>
    );
  }

  const monogram = getDomainMonogram(host, title);
  return (
    <span
      className="favicon-monogram"
      style={{ backgroundColor: monogram.color }}
      aria-hidden="true"
    >
      {monogram.letter}
    </span>
  );
});
