'use client';

/**
 * EditorialReader: a calm, native-scrolling magazine reader (React 18/19 + TypeScript, no dependencies).
 *
 * Uses true browser momentum scrolling (smooth on mobile WebViews, iOS, Android, and desktop),
 * refined editorial typography (Fraunces display serif + Source Serif 4 prose + DM Sans UI),
 * a quiet reading progress strip, subtle scroll-linked photo drift, inline like/share/save actions,
 * and a crisp Next Reading card at the end of each piece.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';

export type Crop = { zoom?: number; x?: number; y?: number };

export type Article = {
  id: string;
  /** Headline lines (rendered naturally with balanced wrapping). */
  title: string[];
  by: string;
  date: string;
  /** Optional quiet metadata facts (e.g. topic, source). */
  kind?: string[];
  minutes: number;
  /** Picture URL. */
  image: string;
  /** Fallback tint behind image while loading. */
  imageColor?: string;
  imageCrop?: Crop;
  imageAlt?: string;
  /** Second photo near the end. Leave out `image` to show a gentle crop of cover photo. */
  detail?: Crop & { image?: string };
  /** Short deck / summary under the title. */
  intro: string;
  /** Opening paragraph of the article. */
  lead: string;
  body: string[];
  /** Optional pull-quote line(s). */
  quote?: string[];
  /** Closing paragraphs after the pull-quote/detail photo. */
  after?: string[];
};

const TEXT = {
  wordsBy: 'By',
  by: 'By',
  subscribe: 'Save',
  subscribed: 'Saved',
  subscribeFailed: 'Could not save, try again',
  left: (n: number) => `${n} min left`,
  finished: 'Finished',
  next: 'Next reading',
  release: 'Open next',
  copied: 'Link copied',
  like: 'Like',
  share: 'Share',
  read: (t: string) => `Read ${t}`,
  region: 'Magazine reader',
};

const COLORS = {
  light: {
    page: '#f6f5f2',
    paper: '#fdfcfa',
    ink: '#1a1917',
    prose: '#272522',
    muted: '#6b6760',
    line: '#e6e2da',
    soft: '#f0ede7',
  },
  dark: {
    page: '#09090b',
    paper: '#0f0f11',
    ink: '#f2f1ee',
    prose: '#dedcd7',
    muted: '#9b9891',
    line: '#242327',
    soft: '#1a191d',
  },
};

export type EditorialReaderProps = {
  articles: Article[];
  activeIndex?: number;
  defaultIndex?: number;
  text?: Partial<typeof TEXT>;
  theme?: 'light' | 'dark';
  colors?: { light?: Partial<typeof COLORS.light>; dark?: Partial<typeof COLORS.dark> };
  width?: number;
  height?: number;
  fill?: boolean;
  maxColumnWidth?: number;
  radius?: number;
  topInset?: number;
  parallax?: number;
  pullToOpen?: number;
  defaultSubscribed?: boolean;
  subscribed?: boolean;
  showSubscribe?: boolean;
  likedMap?: Record<string, boolean>;
  loadingBody?: boolean;
  bodyNotice?: string;
  titleFont?: string;
  titleSqueeze?: number;
  fontFamily?: string;
  loadFont?: boolean;
  backdrop?: boolean;
  className?: string;
  style?: React.CSSProperties;
  shareUrl?: (article: Article) => string;
  onSubscribe?: (subscribed: boolean, article: Article) => void | Promise<unknown>;
  onLike?: (article: Article, liked: boolean) => void;
  onShare?: (article: Article) => void | boolean;
  onArticleChange?: (article: Article, index: number) => void;
  onFinish?: (article: Article, index: number) => void;
};

const CSS = `
:where(.edr) *,:where(.edr) *::before,:where(.edr) *::after{box-sizing:border-box}
:where(.edr) button{font:inherit;letter-spacing:inherit;color:inherit;background:none;border:0;cursor:pointer;appearance:none}
:where(.edr) img,:where(.edr) svg{display:block;max-width:100%}
.edr{color:var(--ink);font-family:var(--ui-ff);text-align:left;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;-webkit-tap-highlight-color:transparent;width:100%;height:100%;background:var(--paper);position:relative;overflow:hidden}
.edr-demo{display:grid;place-items:center;background:var(--page);min-height:100dvh;padding:16px}
.edr-scroller{width:100%;height:100%;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior-y:contain;touch-action:pan-y;scroll-behavior:auto;outline:0;position:relative;background:var(--paper)}
.edr-scroller::-webkit-scrollbar{width:3px}
.edr-scroller::-webkit-scrollbar-thumb{background:var(--line);border-radius:99px}
.edr-progress-bar{position:sticky;top:0;left:0;right:0;z-index:10;height:36px;padding:0 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--paper);border-bottom:1px solid var(--line);font-size:12px;line-height:1;letter-spacing:-.005em;transition:opacity .18s ease,transform .18s ease;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.edr-progress-bar.edr-hidden{opacity:0;transform:translateY(-6px);pointer-events:none;border-bottom-color:transparent}
.edr-progress-title{font-weight:500;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.edr-progress-time{color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap;flex-shrink:0}
.edr-progress-track{position:absolute;left:0;right:0;bottom:-1px;height:2px;background:transparent;overflow:hidden}
.edr-progress-fill{height:100%;width:100%;background:var(--ink);transform-origin:0 50%;transform:scaleX(0);will-change:transform}
.edr-inner{width:100%;max-width:var(--max-w,660px);margin:0 auto;padding:0 22px 64px}
@media(min-width:640px){.edr-inner{padding:0 32px 84px}}
.edr-cover{padding-top:12px;padding-bottom:6px}
.edr-meta-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;font-size:12.5px;line-height:1.4;color:var(--muted);font-family:var(--ui-ff);margin-bottom:14px}
.edr-meta-source{color:var(--ink);font-weight:600}
.edr-meta-sep{opacity:.45}
.edr-title{font-family:var(--tf);font-size:clamp(26px,6.4vw,42px);font-weight:600;line-height:1.12;letter-spacing:-.026em;color:var(--ink);margin:0;text-wrap:balance;overflow-wrap:break-word;font-optical-sizing:auto}
.edr-deck{font-family:var(--ui-ff);font-size:15.5px;line-height:1.58;color:var(--muted);margin:14px 0 0;letter-spacing:-.006em;text-wrap:pretty}
@media(min-width:640px){.edr-deck{font-size:17px}}
.edr-byline-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-top:18px;padding-top:14px;border-top:1px solid var(--line);font-family:var(--ui-ff);font-size:12.5px;color:var(--muted)}
.edr-byline-info{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;min-width:0}
.edr-byline-name{color:var(--ink);font-weight:500}
.edr-save-btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 14px;border-radius:999px;font-size:12px;font-weight:600;letter-spacing:-.005em;background:var(--ink);color:var(--paper);transition:opacity .16s ease,transform .14s ease,background .2s ease;white-space:nowrap;flex-shrink:0}
.edr-save-btn:hover{opacity:.88}
.edr-save-btn:active{transform:scale(.96)}
.edr-save-btn.edr-saved{background:var(--soft);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.edr-hero{position:relative;margin-top:22px;border-radius:16px;overflow:hidden;background:var(--soft);aspect-ratio:16/10;width:100%}
.edr-hero img{position:absolute;inset:-10% 0;width:100%;height:120%;object-fit:cover;will-change:transform}
.edr-rule{margin-top:20px;border-top:1px solid var(--line)}
.edr-body{padding-top:22px;font-family:var(--prose-ff);color:var(--prose);user-select:text;-webkit-user-select:text}
.edr-lead{font-family:var(--prose-ff);font-size:17.5px;line-height:1.68;font-weight:400;color:var(--ink);margin:0 0 20px;letter-spacing:-.004em;overflow-wrap:break-word;font-optical-sizing:auto}
@media(min-width:640px){.edr-lead{font-size:19px;line-height:1.66}}
.edr-p{font-family:var(--prose-ff);font-size:16px;line-height:1.78;color:var(--prose);margin:0 0 20px;letter-spacing:0.002em;overflow-wrap:break-word;font-optical-sizing:auto}
@media(min-width:640px){.edr-p{font-size:17px;line-height:1.8}}
.edr-quote{margin:30px 0;padding:22px 6px;border-top:1px solid var(--line);border-bottom:1px solid var(--line);font-family:var(--tf);font-style:italic;font-size:clamp(20px,4.8vw,25px);font-weight:500;line-height:1.38;letter-spacing:-0.014em;color:var(--ink);text-wrap:balance;overflow-wrap:break-word}
.edr-detail{position:relative;margin:26px 0;border-radius:14px;overflow:hidden;background:var(--soft);aspect-ratio:16/9;width:100%}
.edr-detail img{width:100%;height:100%;object-fit:cover}
.edr-note{font-family:var(--ui-ff);font-size:13px;line-height:1.52;color:var(--muted);padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:var(--soft);margin:8px 0 22px}
.edr-sk{display:grid;gap:12px;margin:10px 0 24px}
.edr-sk div{height:13px;border-radius:99px;background:var(--soft);animation:edr-pulse 1.3s ease-in-out infinite}
.edr-sk div:nth-child(2){width:94%}
.edr-sk div:nth-child(3){width:86%}
.edr-sk div:nth-child(4){width:64%}
@keyframes edr-pulse{0%,100%{opacity:.5}50%{opacity:.95}}
.edr-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:32px;padding-top:20px;border-top:1px solid var(--line);font-family:var(--ui-ff)}
.edr-action-btn{display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 15px;border-radius:999px;border:1px solid var(--line);font-size:12.5px;font-weight:500;color:var(--ink);background:transparent;transition:background .16s ease,color .16s ease,transform .14s ease,border-color .16s ease;white-space:nowrap}
.edr-action-btn:hover{background:var(--soft)}
.edr-action-btn:active{transform:scale(.96)}
.edr-action-btn.edr-active{background:var(--ink);color:var(--paper);border-color:var(--ink)}
.edr-action-btn svg{width:15px;height:15px;flex-shrink:0}
.edr-toast{font-size:12px;color:var(--muted);margin-left:auto}
.edr-next-wrap{margin-top:42px;padding-top:24px;border-top:1px solid var(--line)}
.edr-next-label{font-family:var(--ui-ff);font-size:11.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);margin-bottom:12px}
.edr-next-card{width:100%;display:grid;grid-template-columns:1fr auto;gap:16px;align-items:center;padding:16px;border-radius:16px;border:1px solid var(--line);background:var(--soft);text-align:left;transition:transform .16s ease,border-color .16s ease}
.edr-next-card:hover{border-color:var(--muted)}
.edr-next-card:active{transform:scale(.99)}
.edr-next-card-solo{grid-template-columns:1fr}
.edr-next-title{font-family:var(--tf);font-size:19px;font-weight:600;line-height:1.25;letter-spacing:-0.018em;color:var(--ink);margin:0 0 8px;text-wrap:balance;overflow-wrap:break-word}
.edr-next-meta{font-family:var(--ui-ff);font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.edr-next-thumb{width:84px;height:84px;border-radius:12px;overflow:hidden;background:var(--paper);flex-shrink:0}
.edr-next-thumb img{width:100%;height:100%;object-fit:cover}
.edr-sp{width:13px;height:13px;animation:edr-sp .8s steps(8) infinite}
@keyframes edr-sp{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.edr *{animation:none!important;transition:none!important}.edr-hero img{transform:none!important}}
`;

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

const ICONS = {
  like: 'M7 10.5V20H4a.6.6 0 0 1-.6-.6v-8.3a.6.6 0 0 1 .6-.6zM7 10.5l4-7.3c1.4 0 2.5 1.1 2.5 2.5V9h5.3a1.8 1.8 0 0 1 1.8 2.1l-1.2 7.4a1.8 1.8 0 0 1-1.8 1.5H7',
  share:
    'M20.5 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM8.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20.5 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM8.3 10.9l7.5-4.2M8.3 13.1l7.5 4.2',
  tick: 'M5 12.5l4.7 4.7L19 7.5',
  bookmark: 'M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17l-6-4-6 4V4z',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
};

const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={ICONS[name]} />
  </svg>
);

const Spinner = () => (
  <svg
    className="edr-sp"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    aria-hidden="true"
  >
    {Array.from({ length: 8 }, (_, i) => (
      <path key={i} d="M12 3v4.5" opacity={(i + 1) / 8} transform={`rotate(${i * 45} 12 12)`} />
    ))}
  </svg>
);

export default function EditorialReader({
  articles,
  activeIndex,
  defaultIndex = 0,
  text,
  theme = 'light',
  colors,
  maxColumnWidth = 660,
  topInset = 18,
  parallax = 36,
  defaultSubscribed = false,
  subscribed,
  showSubscribe = true,
  likedMap,
  loadingBody = false,
  bodyNotice,
  titleFont,
  fontFamily,
  loadFont = false,
  backdrop = false,
  className = '',
  style,
  shareUrl,
  onSubscribe,
  onLike,
  onShare,
  onArticleChange,
  onFinish,
}: EditorialReaderProps) {
  const T = { ...TEXT, ...text };
  const C = { ...COLORS[theme], ...colors?.[theme] };
  const count = articles.length;

  const [internalIndex, setInternalIndex] = useState(() =>
    clamp(defaultIndex, 0, Math.max(0, count - 1))
  );
  const currentIndex =
    typeof activeIndex === 'number'
      ? clamp(activeIndex, 0, Math.max(0, count - 1))
      : clamp(internalIndex, 0, Math.max(0, count - 1));

  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [sub, setSub] = useState<'no' | 'busy' | 'yes' | 'failed'>(
    (subscribed ?? defaultSubscribed) ? 'yes' : 'no'
  );
  const [localLiked, setLocalLiked] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const progressLabelRef = useRef<HTMLSpanElement>(null);
  const heroImgRef = useRef<HTMLImageElement>(null);
  const endedRef = useRef(false);
  const rafRef = useRef(0);

  const now = articles[currentIndex];
  const nextAt = count > 1 ? (currentIndex + 1) % count : -1;
  const after = nextAt >= 0 ? articles[nextAt] : undefined;

  // Load fonts only if caller opted in explicitly (app already loads Fraunces + Source Serif 4 + DM Sans)
  useEffect(() => {
    if (!loadFont || typeof document === 'undefined' || document.getElementById('edr-font')) return;
    const l = document.createElement('link');
    l.id = 'edr-font';
    l.rel = 'stylesheet';
    l.href =
      'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;1,9..144,400&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,500;0,8..60,600;1,8..60,400&family=DM+Sans:wght@400;500;600&display=swap';
    document.head.appendChild(l);
  }, [loadFont]);

  useEffect(() => {
    if (typeof subscribed === 'boolean') {
      setSub(subscribed ? 'yes' : 'no');
    }
  }, [subscribed, now?.id]);

  // Reset native scroll cleanly when switching articles
  const prevIdRef = useRef(now?.id);
  useEffect(() => {
    if (now?.id && prevIdRef.current !== now.id) {
      prevIdRef.current = now.id;
      endedRef.current = false;
      setCopied(false);
      if (scrollerRef.current) {
        scrollerRef.current.scrollTop = 0;
      }
      if (progressFillRef.current) progressFillRef.current.style.transform = 'scaleX(0)';
      if (progressBarRef.current) progressBarRef.current.classList.add('edr-hidden');
      if (heroImgRef.current) heroImgRef.current.style.transform = 'translate3d(0,0,0)';
    }
  }, [now?.id]);

  const updateScrollUI = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || !now) return;
    const top = el.scrollTop;
    const max = Math.max(1, el.scrollHeight - el.clientHeight);
    const ratio = clamp(top / max, 0, 1);

    if (progressBarRef.current) {
      progressBarRef.current.classList.toggle('edr-hidden', top < 88);
    }
    if (progressFillRef.current) {
      progressFillRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
    if (progressLabelRef.current) {
      const label =
        ratio > 0.96
          ? T.finished
          : T.left(Math.max(1, Math.ceil(now.minutes * (1 - ratio))));
      if (progressLabelRef.current.textContent !== label) {
        progressLabelRef.current.textContent = label;
      }
    }
    // Gentle compositor-only drift on cover photo while in view
    if (heroImgRef.current && parallax > 0 && top < 760) {
      const shift = clamp(top * 0.08, 0, parallax);
      heroImgRef.current.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
    }
    if (!endedRef.current && max > 120 && ratio >= 0.92) {
      endedRef.current = true;
      onFinish?.(now, currentIndex);
    }
  }, [T, currentIndex, now, onFinish, parallax]);

  const handleScroll = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      updateScrollUI();
    });
  }, [updateScrollUI]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleSubscribe = async () => {
    if (!now || sub === 'busy') return;
    const nextVal = sub !== 'yes';
    if (!onSubscribe) {
      setSub(nextVal ? 'yes' : 'no');
      return;
    }
    setSub('busy');
    try {
      await onSubscribe(nextVal, now);
      setSub(nextVal ? 'yes' : 'no');
    } catch {
      setSub('failed');
    }
  };

  const isLiked = now ? Boolean((likedMap ?? localLiked)[now.id]) : false;
  const handleLike = () => {
    if (!now) return;
    const nextVal = !isLiked;
    if (!likedMap) {
      setLocalLiked((prev) => ({ ...prev, [now.id]: nextVal }));
    }
    onLike?.(now, nextVal);
  };

  const handleShare = async () => {
    if (!now) return;
    const customHandled = onShare?.(now);
    if (customHandled) return;
    const url = shareUrl?.(now) || (typeof window !== 'undefined' ? window.location.href : '');
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Ignore clipboard failures
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const openNext = () => {
    if (!after || nextAt < 0) return;
    if (typeof activeIndex !== 'number') {
      setInternalIndex(nextAt);
    }
    onArticleChange?.(after, nextAt);
  };

  if (!now) return null;

  const headline = now.title.join(' ');
  const showHero = Boolean(now.image && !brokenImages[now.image]);
  const detailSrc = now.detail?.image || now.image;
  const showDetail =
    Boolean(detailSrc && !brokenImages[detailSrc] && detailSrc !== now.image && now.body.length >= 2);
  const metaParts = [...(now.kind || [])].filter(Boolean);

  const vars: React.CSSProperties = {
    ['--page' as string]: C.page,
    ['--paper' as string]: C.paper,
    ['--ink' as string]: C.ink,
    ['--prose' as string]: C.prose,
    ['--muted' as string]: C.muted,
    ['--line' as string]: C.line,
    ['--soft' as string]: C.soft,
    ['--max-w' as string]: `${maxColumnWidth}px`,
    ['--tf' as string]: titleFont || '"Fraunces", "Source Serif 4", Georgia, serif',
    ['--prose-ff' as string]: fontFamily || '"Source Serif 4", Georgia, "Times New Roman", serif',
    ['--ui-ff' as string]: '"DM Sans", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
    ...style,
  };

  return (
    <div className={`edr ${backdrop ? 'edr-demo' : ''} ${className}`} style={vars}>
      <style>{CSS}</style>

      <div
        ref={scrollerRef}
        className="edr-scroller"
        tabIndex={0}
        role="region"
        aria-label={T.region}
        onScroll={handleScroll}
      >
        {/* Sticky quiet reading progress strip */}
        <div ref={progressBarRef} className="edr-progress-bar edr-hidden" aria-live="off">
          <span className="edr-progress-title">{headline}</span>
          <span ref={progressLabelRef} className="edr-progress-time">
            {T.left(now.minutes)}
          </span>
          <div className="edr-progress-track">
            <div ref={progressFillRef} className="edr-progress-fill" />
          </div>
        </div>

        <article className="edr-inner" style={{ paddingTop: Math.max(8, topInset) }}>
          {/* Cover Header */}
          <header className="edr-cover">
            <div className="edr-meta-top">
              <span className="edr-meta-source">{metaParts[0] || now.by}</span>
              {metaParts[1] && (
                <>
                  <span className="edr-meta-sep" aria-hidden="true">·</span>
                  <span>{metaParts[1]}</span>
                </>
              )}
              {now.date && (
                <>
                  <span className="edr-meta-sep" aria-hidden="true">·</span>
                  <span>{now.date}</span>
                </>
              )}
              <span className="edr-meta-sep" aria-hidden="true">·</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{now.minutes} min read</span>
            </div>

            <h1 className="edr-title">{headline}</h1>

            {now.intro && <p className="edr-deck">{now.intro}</p>}

            <div className="edr-byline-row">
              <div className="edr-byline-info">
                <span>{T.wordsBy}</span>
                <span className="edr-byline-name">{now.by}</span>
              </div>
              {showSubscribe && (
                <button
                  type="button"
                  className={`edr-save-btn ${sub === 'yes' ? 'edr-saved' : ''}`}
                  onClick={() => void handleSubscribe()}
                  disabled={sub === 'busy'}
                >
                  {sub === 'busy' ? (
                    <Spinner />
                  ) : sub === 'yes' ? (
                    <>
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ width: 13, height: 13 }}
                        aria-hidden="true"
                      >
                        <path d={ICONS.tick} />
                      </svg>
                      <span>{T.subscribed}</span>
                    </>
                  ) : (
                    <span>{T.subscribe}</span>
                  )}
                </button>
              )}
            </div>
            {sub === 'failed' && (
              <p style={{ fontSize: 12, color: C.muted, marginTop: 8 }}>{T.subscribeFailed}</p>
            )}

            {showHero ? (
              <div className="edr-hero">
                <img
                  ref={heroImgRef}
                  src={now.image}
                  alt={now.imageAlt || headline}
                  referrerPolicy="no-referrer"
                  loading="eager"
                  onLoad={(e) => {
                    if (e.currentTarget.naturalWidth <= 2 || e.currentTarget.naturalHeight <= 2) {
                      setBrokenImages((prev) => ({ ...prev, [now.image]: true }));
                    }
                  }}
                  onError={() => setBrokenImages((prev) => ({ ...prev, [now.image]: true }))}
                />
              </div>
            ) : (
              <div className="edr-rule" />
            )}
          </header>

          {/* Body Prose */}
          <div className="edr-body">
            {now.lead && <p className="edr-lead">{now.lead}</p>}

            {loadingBody && (
              <div className="edr-sk" aria-label="Loading article">
                <div />
                <div />
                <div />
                <div />
              </div>
            )}

            {bodyNotice && <div className="edr-note">{bodyNotice}</div>}

            {now.body.map((para, i) => (
              <p key={i} className="edr-p">
                {para}
              </p>
            ))}

            {now.quote && now.quote.length > 0 && (
              <blockquote className="edr-quote">“{now.quote.join(' ')}”</blockquote>
            )}

            {showDetail && (
              <div className="edr-detail">
                <img
                  src={detailSrc}
                  alt={now.imageAlt || headline}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  onError={() => setBrokenImages((prev) => ({ ...prev, [detailSrc]: true }))}
                />
              </div>
            )}

            {now.after?.map((para, i) => (
              <p key={`after-${i}`} className="edr-p">
                {para}
              </p>
            ))}

            {/* Inline Action Bar */}
            <div className="edr-actions">
              <button
                type="button"
                className={`edr-action-btn ${isLiked ? 'edr-active' : ''}`}
                aria-label={T.like}
                aria-pressed={isLiked}
                onClick={handleLike}
              >
                <Icon name="like" />
                <span>{isLiked ? 'Liked' : T.like}</span>
              </button>

              <button
                type="button"
                className="edr-action-btn"
                aria-label={T.share}
                onClick={() => void handleShare()}
              >
                <Icon name="share" />
                <span>{T.share}</span>
              </button>

              {showSubscribe && (
                <button
                  type="button"
                  className={`edr-action-btn ${sub === 'yes' ? 'edr-active' : ''}`}
                  onClick={() => void handleSubscribe()}
                  disabled={sub === 'busy'}
                >
                  <Icon name={sub === 'yes' ? 'tick' : 'bookmark'} />
                  <span>{sub === 'yes' ? T.subscribed : T.subscribe}</span>
                </button>
              )}

              {copied && <span className="edr-toast">{T.copied}</span>}
            </div>
          </div>

          {/* Next Reading Card */}
          {after && (
            <section className="edr-next-wrap" aria-label={T.next}>
              <div className="edr-next-label">{T.next}</div>
              <button
                type="button"
                className={`edr-next-card ${after.image && !brokenImages[after.image] ? '' : 'edr-next-card-solo'}`}
                onClick={openNext}
                aria-label={T.read(after.title.join(' '))}
              >
                <div style={{ minWidth: 0 }}>
                  <h2 className="edr-next-title">{after.title.join(' ')}</h2>
                  <div className="edr-next-meta">
                    <span>{after.by}</span>
                    {after.date && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{after.date}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>{after.minutes} min</span>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        marginLeft: 4,
                        color: C.ink,
                      }}
                    >
                      <span style={{ width: 14, height: 14, display: 'inline-flex' }}>
                        <Icon name="arrowRight" />
                      </span>
                    </span>
                  </div>
                </div>
                {after.image && !brokenImages[after.image] && (
                  <div className="edr-next-thumb">
                    <img
                      src={after.image}
                      alt={after.imageAlt || after.title.join(' ')}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={() => setBrokenImages((prev) => ({ ...prev, [after.image]: true }))}
                    />
                  </div>
                )}
              </button>
            </section>
          )}
        </article>
      </div>
    </div>
  );
}
