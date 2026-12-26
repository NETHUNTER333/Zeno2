'use client';

/**
 * EditorialReader: a magazine in one scroll (React 18/19 + TypeScript, no dependencies).
 *
 * Cover (tall narrow uppercase serif title, intro & byline grid, parallax cover photo),
 * article body, pull quote, close-up parallax detail photo, closing like/share dock,
 * and pull-to-open "Next reading" preview where the next cover glides up seamlessly.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export type Crop = { zoom?: number; x?: number; y?: number };

export type Article = {
  id: string;
  /** The title, one short line per item. Two lines look best. */
  title: string[];
  by: string;
  date: string;
  /** Short facts under the date, one per line. */
  kind?: string[];
  minutes: number;
  /** Picture URL. Portrait works best. */
  image: string;
  /** Colour behind the photo while it loads or when unavailable. */
  imageColor?: string;
  imageCrop?: Crop;
  imageAlt?: string;
  /** Second photo, near the end. Leave out `image` to show a close-up of the cover photo. */
  detail?: Crop & { image?: string };
  /** The small text on the cover. */
  intro: string;
  /** First, larger sentence of the article. */
  lead: string;
  body: string[];
  /** Big quote, one line per item. */
  quote?: string[];
  after?: string[];
};

const TEXT = {
  wordsBy: 'Words by',
  by: 'by',
  subscribe: 'Subscribe',
  subscribed: 'Subscribed',
  subscribeFailed: 'Did not work, try again',
  left: (n: number) => `${n} min left`,
  finished: 'Finished',
  next: 'Next reading',
  release: 'Let go to open',
  copied: 'Link copied',
  like: 'Like',
  share: 'Share',
  read: (t: string) => `Read ${t}`,
  region: 'Magazine reader. Arrow keys scroll',
};

const COLORS = {
  light: {
    page: '#f3f3f1',
    paper: '#ffffff',
    ink: '#0b0b0c',
    muted: '#6b6b70',
    line: '#d9d9dc',
    soft: '#ececee',
  },
  dark: {
    page: '#09090b',
    paper: '#0c0c0d',
    ink: '#f5f5f6',
    muted: '#9a9aa1',
    line: '#2b2b2f',
    soft: '#222226',
  },
};

export type EditorialReaderProps = {
  articles: Article[];
  /** Controlled or initial active index. */
  activeIndex?: number;
  defaultIndex?: number;
  /** Every word on the screen. */
  text?: Partial<typeof TEXT>;
  theme?: 'light' | 'dark';
  colors?: { light?: Partial<typeof COLORS.light>; dark?: Partial<typeof COLORS.dark> };
  /** Size of the screen in px when not using `fill`. */
  width?: number;
  height?: number;
  /** Fill the parent instead (its width and height), with square corners. */
  fill?: boolean;
  /** Optional centered magazine sheet width when `fill` is true on wide screens. */
  maxColumnWidth?: number;
  /** Corner radius of the screen. */
  radius?: number;
  /** Free space above the title (room for a top bar / status bar). */
  topInset?: number;
  /** How far the photos drift while they cross the screen, in px. 0 = no parallax. */
  parallax?: number;
  /** How far the end must be pulled to open the next article, in px. */
  pullToOpen?: number;
  defaultSubscribed?: boolean;
  /** Controlled subscribed state (optional). */
  subscribed?: boolean;
  showSubscribe?: boolean;
  /** Controlled liked map (optional). */
  likedMap?: Record<string, boolean>;
  /** True while the active article body is being extracted/loaded. */
  loadingBody?: boolean;
  /** Optional notice or warning when full text is unavailable. */
  bodyNotice?: string;
  /** The narrow title face, and how far it may be squeezed (1 = not at all). */
  titleFont?: string;
  titleSqueeze?: number;
  fontFamily?: string;
  /** Load Bodoni Moda and Inter from Google Fonts. */
  loadFont?: boolean;
  /** The light page around the phone. Demo only: pass false in an app. */
  backdrop?: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** The link Share copies. */
  shareUrl?: (article: Article) => string;
  onSubscribe?: (subscribed: boolean, article: Article) => void | Promise<unknown>;
  onLike?: (article: Article, liked: boolean) => void;
  /** Return true if you opened your own share sheet: then nothing is copied. */
  onShare?: (article: Article) => void | boolean;
  onArticleChange?: (article: Article, index: number) => void;
  /** Someone reached the end of an article. */
  onFinish?: (article: Article, index: number) => void;
};

const CSS = `/* kit-shield: undo Tailwind preflight inside the component */
:where(.edr) *,:where(.edr) *::before,:where(.edr) *::after{box-sizing:border-box;border:0 solid;margin:0;padding:0}
:where(.edr) button{font:inherit;letter-spacing:inherit;color:inherit;background:none;border-radius:0;text-align:inherit;appearance:none;cursor:pointer}
:where(.edr) :is(svg,img){display:block;max-width:none}
:where(.edr) :is(h2,p){font:inherit}
.edr{color:var(--ink);font:400 17px/1.52 var(--ff);letter-spacing:-.011em;text-align:left;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}
.edr.edr-demo{position:relative;width:100%;height:100dvh;min-height:420px;background:var(--page);overflow:hidden}
.edr.edr-fill{width:100%;height:100%;background:var(--paper);display:flex;justify-content:center;overflow:hidden}
.edr .edr-st{position:relative;overflow:hidden;overflow-x:hidden;background:var(--paper);touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab;outline:0;isolation:isolate;width:100%;height:100%}
.edr.edr-demo .edr-st{position:absolute;left:50%;top:50%}
.edr .edr-st:active{cursor:grabbing}
.edr .edr-st:focus-visible{box-shadow:inset 0 0 0 2px var(--ink)}
.edr .edr-pg{position:absolute;left:0;top:0;width:100%;overflow-x:hidden;will-change:transform}
.edr button:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
.edr .edr-cv{position:relative;overflow:hidden}
.edr .edr-ti{margin:0 20px;font-family:var(--tf);font-weight:400;line-height:.94;font-variation-settings:"opsz" 30;letter-spacing:-.025em;white-space:nowrap;text-transform:uppercase;color:var(--ink)}
.edr .edr-ti span{display:block;width:max-content;transform-origin:0 50%}
.edr .edr-mt{margin:24px 20px 0;display:grid;grid-template-columns:minmax(0,1.32fr) minmax(0,1fr);gap:18px;align-items:start}
.edr .edr-a{font-size:15.5px;line-height:1.45;letter-spacing:-.012em;color:var(--ink);min-width:0}
.edr .edr-a p,.edr .edr-b p,.edr .edr-end p,.edr .edr-bd>p,.edr .edr-ld{overflow-wrap:anywhere;word-break:break-word}
.edr .edr-b{font-size:13px;line-height:1.46;letter-spacing:-.004em;color:var(--ink);min-width:0}
.edr .edr-b .edr-muted{color:var(--muted)}
.edr .edr-sub{margin-top:14px;height:34px;padding:0 16px;border-radius:99px;background:var(--ink);color:var(--paper);font-size:13px;line-height:18px;font-weight:500;letter-spacing:-.01em;display:inline-grid;place-items:center;white-space:nowrap;transition:background .28s,color .28s,transform .16s}
.edr .edr-sub:active,.edr .edr-ro:active{transform:scale(.96)}
.edr .edr-sub>span{grid-area:1/1;transition:opacity .22s;opacity:0;display:inline-flex;align-items:center;gap:6px}
.edr .edr-sub>.edr-now{opacity:1}
.edr .edr-sub.edr-ok{background:var(--soft);color:var(--ink)}
.edr .edr-er{margin-top:8px;font-size:12.5px;line-height:17px;color:var(--muted)}
.edr .edr-sp{width:15px;height:15px;animation:edr-sp .8s steps(8) infinite}
@keyframes edr-sp{to{transform:rotate(360deg)}}
.edr .edr-rule{margin:26px 20px 0;border-top:1px solid var(--line)}
.edr .edr-ph{position:relative;margin-top:24px;width:calc(100% - 16px);margin-left:8px;border-radius:20px;overflow:hidden;display:block;background:var(--soft)}
.edr button.edr-ph:focus-visible{outline-offset:-6px}
.edr .edr-im{position:absolute;object-fit:cover;pointer-events:none;will-change:transform}
.edr .edr-bd{padding:26px 20px 0;min-width:0;max-width:100%}
.edr .edr-bd>p{margin-bottom:20px;color:var(--ink);font-size:16.5px;line-height:1.66;user-select:text;-webkit-user-select:text}
.edr .edr-bd>.edr-ld{font-size:21px;line-height:1.42;letter-spacing:-.02em;margin-bottom:22px;color:var(--ink)}
.edr .edr-sk{display:grid;gap:12px;margin:10px 0 26px}
.edr .edr-sk div{height:13px;border-radius:99px;background:var(--soft);animation:edr-pulse 1.3s ease-in-out infinite}
.edr .edr-sk div:nth-child(2){width:92%}
.edr .edr-sk div:nth-child(3){width:84%}
.edr .edr-sk div:nth-child(4){width:68%}
@keyframes edr-pulse{0%,100%{opacity:.55}50%{opacity:1}}
.edr .edr-qt{font-family:var(--tf);font-size:40px;line-height:.98;font-variation-settings:"opsz" 24;letter-spacing:-.025em;text-transform:uppercase;transform-origin:0 0;width:max-content;white-space:nowrap;margin:34px 0 32px;color:var(--ink)}
.edr .edr-fg{position:relative;height:280px;margin:14px -12px 0;border-radius:20px;overflow:hidden;background:var(--soft)}
.edr .edr-note{font-size:13px;line-height:19px;color:var(--muted);margin:10px 0 20px;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:transparent}
.edr .edr-end{position:relative;padding:24px 68px 44px 0;font-size:19px;line-height:1.5;letter-spacing:-.015em;color:var(--ink);min-height:122px}
.edr .edr-end p{user-select:text;-webkit-user-select:text}
.edr .edr-act{position:absolute;right:0;bottom:40px;display:grid;gap:10px}
.edr .edr-ro{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;transition:transform .16s,background .2s,color .2s;box-shadow:inset 0 0 0 1px var(--ink);color:var(--ink)}
.edr .edr-ro.edr-on{background:var(--ink);color:var(--paper)}
.edr .edr-ro svg{width:18px;height:18px}
.edr .edr-lk.edr-on svg{animation:edr-pop .45s cubic-bezier(.34,1.56,.64,1)}
@keyframes edr-pop{0%{transform:scale(.6)}60%{transform:scale(1.2)}}
.edr .edr-sy{position:absolute;right:54px;bottom:49px;padding:2px 8px;background:var(--paper);font-size:12.5px;line-height:20px;letter-spacing:0;opacity:0;transition:opacity .25s;white-space:nowrap;color:var(--muted);pointer-events:none}
.edr .edr-sy.edr-on{opacity:1}
.edr .edr-nx{border-top:1px solid var(--line);width:100%;height:62px;display:flex;align-items:flex-end;justify-content:space-between;padding:0 20px 10px;font-size:13.5px;line-height:20px;color:var(--muted);letter-spacing:-.006em}
.edr .edr-nx svg{width:16px;height:16px;margin-bottom:2px;transition:transform .3s cubic-bezier(.3,1.4,.5,1)}
.edr .edr-nx.edr-go svg{transform:rotate(180deg)}
.edr .edr-nx.edr-go{color:var(--ink)}
.edr .edr-hd{position:absolute;left:0;top:0;width:100%;padding:12px 20px 11px;display:flex;align-items:center;justify-content:space-between;gap:14px;background:var(--paper);font-size:13px;line-height:18px;letter-spacing:-.01em;transform:translateY(-102%);transition:transform .3s cubic-bezier(.3,.8,.3,1);z-index:5;color:var(--ink);border-bottom:1px solid var(--line)}
.edr .edr-hd.edr-on{transform:none}
.edr .edr-hd b{font-weight:500;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.edr .edr-hd span{color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap;flex-shrink:0}
.edr .edr-hd i{position:absolute;left:0;bottom:-1px;height:2px;width:100%;background:var(--ink);transform-origin:0 0;transform:scaleX(0)}
@media(prefers-reduced-motion:reduce){.edr *{animation:none!important;transition:none!important}}`;

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const calm = () => typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion:reduce)').matches;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const out4 = (k: number) => 1 - Math.pow(1 - k, 4);

const ICONS = {
  like: 'M7 10.5V20H4a.6.6 0 0 1-.6-.6v-8.300a.6.6 0 0 1 .6-.6zM7 10.500l4-7.300c1.400 0 2.500 1.100 2.500 2.500V9h5.300a1.800 1.800 0 0 1 1.800 2.100l-1.200 7.400a1.800 1.800 0 0 1-1.800 1.500H7',
  share:
    'M20.500 5.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM8.500 12a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM20.500 18.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM8.300 10.900l7.500-4.200M8.300 13.100l7.500 4.200',
  tick: 'M5 12.500l4.700 4.700L19 7.500',
  up: 'M12 19V5M6 11l6-6 6 6',
};

const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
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
      <path key={i} d="M12 3v4.500" opacity={(i + 1) / 8} transform={`rotate(${i * 45} 12 12)`} />
    ))}
  </svg>
);

/** A picture that covers its frame plus `room` px of drift, cropped to a point. */
function Picture({
  src,
  color,
  crop,
  w,
  h,
  room,
  alt = '',
  onFail,
}: {
  src: string;
  color?: string;
  crop?: Crop;
  w: number;
  h: number;
  room: number;
  alt?: string;
  onFail?: () => void;
}) {
  const [ratio, setRatio] = useState(1.25);
  const [failed, setFailed] = useState(!src);
  const ref = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setFailed(!src);
  }, [src]);

  const markFailed = () => {
    setFailed(true);
    onFail?.();
  };

  const size = () => {
    const i = ref.current;
    if (!i) return;
    if (i.naturalWidth <= 2 || i.naturalHeight <= 2) {
      if (i.complete && i.naturalWidth === 0) markFailed();
      return;
    }
    setRatio(i.naturalHeight / i.naturalWidth);
  };

  useIso(size, [src]);

  if (failed || !src) return null;

  const full = h + room;
  const bg = color || '#182436';
  const { zoom = 1, x = 0.5, y = 0.5 } = crop ?? {};
  const pw = Math.max(w, full / ratio) * Math.max(1, zoom);
  const ph = pw * ratio;

  return (
    <img
      ref={ref}
      className="edr-im"
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      draggable={false}
      onLoad={(e) => {
        if (e.currentTarget.naturalWidth <= 2 || e.currentTarget.naturalHeight <= 2) {
          setFailed(true);
          return;
        }
        size();
      }}
      onError={() => setFailed(true)}
      style={{
        width: pw,
        height: ph,
        left: clamp(w / 2 - x * pw, w - pw, 0),
        top: clamp(full / 2 - y * ph, full - ph, 0),
        background: bg,
      }}
    />
  );
}

export default function EditorialReader({
  articles,
  activeIndex,
  defaultIndex = 0,
  text,
  theme = 'light',
  colors,
  width = 390,
  height = 844,
  fill = false,
  maxColumnWidth = 560,
  radius = 44,
  topInset = 54,
  parallax = 96,
  pullToOpen = 72,
  defaultSubscribed = false,
  subscribed,
  showSubscribe = true,
  likedMap,
  loadingBody = false,
  bodyNotice,
  titleFont,
  titleSqueeze = 0.78,
  fontFamily,
  loadFont = true,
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

  const [size, setSize] = useState({ w: width, h: height, k: 1 });
  const [photoH, setPhotoH] = useState(420);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [sub, setSub] = useState<'no' | 'busy' | 'yes' | 'failed'>(
    (subscribed ?? defaultSubscribed) ? 'yes' : 'no'
  );
  const [localLiked, setLocalLiked] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const st = useRef<HTMLDivElement>(null);
  const pg = useRef<HTMLDivElement>(null);
  const hd = useRef<HTMLDivElement>(null);
  const nx = useRef<HTMLButtonElement>(null);

  const now = articles[currentIndex];
  const nextAt = count > 1 ? (currentIndex + 1) % count : -1;
  const after = nextAt >= 0 ? articles[nextAt] : undefined;
  const room = Math.max(0, parallax);
  const W = size.w;
  const H = size.h;

  // Sync controlled subscribed state when changing articles
  useEffect(() => {
    if (typeof subscribed === 'boolean') {
      setSub(subscribed ? 'yes' : 'no');
    }
  }, [subscribed, now?.id]);

  // Keep scroll state outside React for 60fps compositor transforms
  const S = useRef({
    y: 0,
    v: 0,
    max: 0,
    next: 0,
    raf: 0,
    lock: false,
    ended: false,
    dead: false,
    dragging: false,
    pointerId: -1,
    lastY: 0,
    lastT: 0,
    moved: false,
    wheelPullTimer: 0,
    drift: [] as {
      top: number;
      h: number;
      from: number;
      room: number;
      el: HTMLElement;
      next: boolean;
    }[],
  }).current;

  const live = useRef({
    T,
    now,
    at: currentIndex,
    nextAt,
    after,
    onArticleChange,
    onFinish,
    count,
    H,
    W,
    sub,
    showSubscribe,
    pullToOpen,
    topInset,
  });
  live.current = {
    T,
    now,
    at: currentIndex,
    nextAt,
    after,
    onArticleChange,
    onFinish,
    count,
    H,
    W,
    sub,
    showSubscribe,
    pullToOpen,
    topInset,
  };

  // Load Bodoni Moda + Inter if requested
  useEffect(() => {
    if (!loadFont || typeof document === 'undefined' || document.getElementById('edr-font')) return;
    const l = document.createElement('link');
    l.id = 'edr-font';
    l.rel = 'stylesheet';
    l.href =
      'https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,400;6..96,500&family=Inter:wght@400;500&display=swap';
    document.head.appendChild(l);
  }, [loadFont]);

  const paint = useCallback(() => {
    if (!pg.current || !hd.current) return;
    const { T, now, H, pullToOpen } = live.current;
    if (!now) return;
    const y = S.y;
    pg.current.style.transform = `translate3d(0,${-y}px,0)`;

    const r = S.max > 0 ? clamp(y / S.max, 0, 1) : 1;
    const [, minutes, bar] = Array.from(hd.current.children) as HTMLElement[];
    hd.current.classList.toggle('edr-on', y > 240 && y < S.max + 40 && !S.lock);
    const label =
      r > 0.985 ? T.finished : T.left(Math.max(1, Math.ceil(now.minutes * (1 - r))));
    if (minutes && minutes.textContent !== label) minutes.textContent = label;
    if (bar) bar.style.transform = `scaleX(${r})`;

    const o = S.next > S.max ? clamp((y - S.max) / (S.next - S.max), 0, 1) : 0;
    const nc = pg.current.querySelector<HTMLElement>('[data-next]');
    if (nc) {
      const mt = nc.querySelector<HTMLElement>('.edr-mt');
      const ph = nc.querySelector<HTMLElement>('.edr-ph');
      if (mt) mt.style.opacity = String(Math.max(0, o * 1.8 - 0.8));
      if (ph) ph.style.transform = `translateY(${(1 - o) * 140}px)`;
    }

    for (const f of S.drift) {
      const t = f.top + (f.next ? (1 - o) * 140 : 0) - y;
      if (t < H + 24 && t > -f.h - 24) {
        const shift = -f.room * (1 - clamp((f.from - t) / (f.from + f.h), 0, 1));
        f.el.style.transform = `translate3d(0,${shift.toFixed(2)}px,0)`;
      }
    }

    const go = y > S.max + pullToOpen;
    if (nx.current && !S.lock) {
      nx.current.classList.toggle('edr-go', go);
      const span = nx.current.querySelector('span');
      if (span) {
        const nextLabel = go ? T.release : T.next;
        if (span.textContent !== nextLabel) span.textContent = nextLabel;
      }
    }

    if (!S.ended && S.max > 80 && y >= S.max - 16) {
      S.ended = true;
      live.current.onFinish?.(now, live.current.at);
    }
  }, [S]);

  const stopAnim = useCallback(() => {
    if (S.raf) {
      cancelAnimationFrame(S.raf);
      S.raf = 0;
    }
  }, [S]);

  const fitTitles = useCallback(() => {
    const pageEl = pg.current;
    if (!pageEl) return;
    const availW = Math.max(200, (st.current?.clientWidth || width) - 40);

    // Measure and scale display titles gracefully without crushing letterforms below 68%
    pageEl.querySelectorAll<HTMLElement>('[data-fit-title]').forEach((titleEl) => {
      const spans = Array.from(titleEl.querySelectorAll<HTMLElement>('span'));
      const sx = clamp(titleSqueeze, 0.68, 0.92);
      const baseSize = clamp(Math.round(availW * 0.17), 44, 72);
      titleEl.style.fontSize = `${baseSize}px`;
      let maxNatural = 1;
      for (const s of spans) {
        s.style.transform = 'none';
        const w = s.getBoundingClientRect().width;
        if (w > maxNatural) maxNatural = w;
      }
      if (maxNatural * sx > availW) {
        const adjusted = Math.max(28, Math.floor((baseSize * availW) / (maxNatural * sx)));
        titleEl.style.fontSize = `${adjusted}px`;
      }
      for (const s of spans) {
        s.style.transform = `scaleX(${sx.toFixed(3)})`;
      }
    });

    // Scale pull-quote cleanly to fit available width
    pageEl.querySelectorAll<HTMLElement>('.edr-qt').forEach((qEl) => {
      qEl.style.transform = 'none';
      const w = qEl.getBoundingClientRect().width;
      if (w > availW) {
        const qs = clamp(availW / w, 0.62, 1);
        qEl.style.transform = `scaleX(${qs.toFixed(3)})`;
      }
    });
  }, [titleSqueeze, width]);

  const measure = useCallback(() => {
    const stageEl = st.current;
    const pageEl = pg.current;
    if (!stageEl || !pageEl) return;

    const stageH = stageEl.clientHeight || height;
    const nextPhotoH = clamp(Math.round(stageH * 0.52), 260, 480);
    setPhotoH(nextPhotoH);

    fitTitles();

    const nc = pageEl.querySelector<HTMLElement>('[data-next]');
    const pageH = pageEl.scrollHeight;

    if (nc) {
      const peek = 180;
      S.max = Math.max(0, nc.offsetTop - Math.max(120, stageH - peek));
      S.next = Math.max(S.max + 120, nc.offsetTop);
    } else {
      S.max = Math.max(0, pageH - stageH);
      S.next = S.max;
    }

    const drift: typeof S.drift = [];
    const baseRect = pageEl.getBoundingClientRect();
    pageEl.querySelectorAll<HTMLElement>('[data-drift]').forEach((frame) => {
      const img = frame.querySelector<HTMLElement>('.edr-im');
      if (!img) return;
      const r = frame.getBoundingClientRect();
      const top = r.top - baseRect.top;
      drift.push({
        top,
        h: r.height,
        from: stageH,
        room,
        el: img,
        next: Boolean(frame.closest('[data-next]')),
      });
    });
    S.drift = drift;

    paint();
  }, [fitTitles, height, paint, room, S, width]);

  const animateTo = useCallback(
    (targetY: number, duration = 340, onDone?: () => void) => {
      stopAnim();
      if (calm() || duration <= 0) {
        S.y = targetY;
        paint();
        onDone?.();
        return;
      }
      const startY = S.y;
      const delta = targetY - startY;
      const t0 = performance.now();
      const step = (now: number) => {
        if (S.dead) return;
        const p = clamp((now - t0) / duration, 0, 1);
        S.y = startY + delta * out4(p);
        paint();
        if (p < 1) {
          S.raf = requestAnimationFrame(step);
        } else {
          S.raf = 0;
          onDone?.();
        }
      };
      S.raf = requestAnimationFrame(step);
    },
    [paint, S, stopAnim]
  );

  const openNext = useCallback(() => {
    const { count, nextAt, after, onArticleChange } = live.current;
    if (S.lock || count <= 1 || nextAt < 0 || !after) return;
    S.lock = true;
    const goTo = S.next;
    animateTo(goTo, 420, () => {
      flushSync(() => {
        if (typeof activeIndex !== 'number') {
          setInternalIndex(nextAt);
        }
        onArticleChange?.(after, nextAt);
        setCopied(false);
      });
      S.y = 0;
      S.v = 0;
      S.ended = false;
      S.lock = false;
      requestAnimationFrame(() => measure());
    });
  }, [activeIndex, animateTo, measure, S]);

  // Resize observer
  useIso(() => {
    const updateSize = () => {
      if (fill && st.current) {
        const w = st.current.clientWidth || width;
        const h = st.current.clientHeight || height;
        setSize((prev) => (prev.w === w && prev.h === h && prev.k === 1 ? prev : { w, h, k: 1 }));
      } else if (backdrop && root.current) {
        const rw = root.current.clientWidth;
        const rh = root.current.clientHeight;
        const k = Math.min(1, (rw - 24) / width, (rh - 24) / height);
        setSize((prev) =>
          prev.w === width && prev.h === height && prev.k === k ? prev : { w: width, h: height, k }
        );
      } else {
        setSize((prev) =>
          prev.w === width && prev.h === height && prev.k === 1 ? prev : { w: width, h: height, k: 1 }
        );
      }
    };
    updateSize();
    const ro = new ResizeObserver(() => {
      updateSize();
      measure();
    });
    if (root.current) ro.observe(root.current);
    if (st.current) ro.observe(st.current);
    return () => ro.disconnect();
  }, [backdrop, fill, height, measure, width]);

  // Re-measure when article or content updates
  useIso(() => {
    measure();
    const t = window.setTimeout(() => measure(), 180);
    return () => window.clearTimeout(t);
  }, [now?.id, now?.body.length, now?.after?.length, loadingBody, measure]);

  // Reset scroll when controlled activeIndex changes externally
  const prevIdRef = useRef(now?.id);
  useEffect(() => {
    if (now?.id && prevIdRef.current !== now.id) {
      prevIdRef.current = now.id;
      if (!S.lock) {
        stopAnim();
        S.y = 0;
        S.v = 0;
        S.ended = false;
        setCopied(false);
        requestAnimationFrame(() => measure());
      }
    }
  }, [measure, now?.id, S, stopAnim]);

  useEffect(() => {
    S.dead = false;
    return () => {
      S.dead = true;
      stopAnim();
      window.clearTimeout(S.wheelPullTimer);
    };
  }, [S, stopAnim]);

  // Smooth wheel scrolling (mouse & trackpad)
  useEffect(() => {
    const el = st.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (S.lock) return;
      e.preventDefault();
      stopAnim();
      const maxOver = live.current.count > 1 ? S.next - S.max : 0;
      const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      const hardMax = S.max + maxOver;
      let nextY = S.y + dy;
      if (nextY < 0) nextY = Math.max(-72, S.y + dy * 0.35);
      if (nextY > S.max) {
        if (live.current.count > 1) {
          nextY = Math.min(hardMax, S.y + dy * 0.72);
        } else {
          nextY = Math.min(S.max + 48, S.y + dy * 0.3);
        }
      }
      S.y = nextY;
      paint();

      window.clearTimeout(S.wheelPullTimer);
      S.wheelPullTimer = window.setTimeout(() => {
        if (S.lock || S.dragging) return;
        if (live.current.count > 1 && S.y > S.max + live.current.pullToOpen) {
          openNext();
        } else if (S.y < 0) {
          animateTo(0, 260);
        } else if (S.y > S.max) {
          animateTo(S.max, 260);
        }
      }, 140);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [animateTo, openNext, paint, S, stopAnim]);

  // Pointer drag + inertia
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (S.lock) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, textarea')) return;
    stopAnim();
    S.dragging = true;
    S.pointerId = e.pointerId;
    S.lastY = e.clientY;
    S.lastT = performance.now();
    S.v = 0;
    S.moved = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!S.dragging || e.pointerId !== S.pointerId || S.lock) return;
    const t = performance.now();
    const dy = S.lastY - e.clientY;
    const dt = Math.max(8, t - S.lastT);
    if (Math.abs(dy) > 2) S.moved = true;

    let factor = 1;
    if (S.y < 0 && dy < 0) factor = 0.38;
    else if (S.y > S.max && dy > 0) factor = live.current.count > 1 ? 0.72 : 0.32;

    const maxPull = live.current.count > 1 ? S.next : S.max + 64;
    S.y = clamp(S.y + dy * factor, -88, maxPull);
    S.v = 0.72 * S.v + 0.28 * (dy / dt);
    S.lastY = e.clientY;
    S.lastT = t;
    paint();
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!S.dragging || e.pointerId !== S.pointerId) return;
    S.dragging = false;
    S.pointerId = -1;
    if (S.lock) return;

    if (live.current.count > 1 && S.y > S.max + live.current.pullToOpen) {
      openNext();
      return;
    }
    if (S.y < 0) {
      animateTo(0, 280);
      return;
    }
    if (S.y > S.max) {
      animateTo(S.max, 280);
      return;
    }

    // Momentum coast
    let vel = clamp(S.v, -2.6, 2.6);
    if (Math.abs(vel) < 0.08 || calm()) return;
    let last = performance.now();
    const coast = (now: number) => {
      if (S.dead || S.dragging || S.lock) return;
      const dt = Math.min(32, now - last);
      last = now;
      vel *= Math.pow(0.92, dt / 16);
      S.y += vel * dt;
      if (S.y <= 0) {
        S.y = 0;
        paint();
        return;
      }
      if (S.y >= S.max) {
        S.y = S.max;
        paint();
        return;
      }
      paint();
      if (Math.abs(vel) > 0.04) {
        S.raf = requestAnimationFrame(coast);
      } else {
        S.raf = 0;
      }
    };
    S.raf = requestAnimationFrame(coast);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (S.lock) return;
    const step = 96;
    const pageStep = Math.max(240, H * 0.72);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      animateTo(Math.min(S.max, S.y + step), 160);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      animateTo(Math.max(0, S.y - step), 160);
    } else if (e.key === 'PageDown' || e.key === ' ') {
      e.preventDefault();
      animateTo(Math.min(S.max, S.y + pageStep), 240);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      animateTo(Math.max(0, S.y - pageStep), 240);
    } else if (e.key === 'Home') {
      e.preventDefault();
      animateTo(0, 280);
    } else if (e.key === 'End') {
      e.preventDefault();
      animateTo(S.max, 280);
    }
  };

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
      // Fallback still gives subtle feedback cleanly
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (!now) return null;

  const vars: React.CSSProperties = {
    ['--page' as string]: C.page,
    ['--paper' as string]: C.paper,
    ['--ink' as string]: C.ink,
    ['--muted' as string]: C.muted,
    ['--line' as string]: C.line,
    ['--soft' as string]: C.soft,
    ['--tf' as string]: titleFont || '"Bodoni Moda", "Playfair Display", Georgia, serif',
    ['--ff' as string]: fontFamily || '"Inter", "Plus Jakarta Sans", system-ui, sans-serif',
    ...style,
  };

  const stageStyle: React.CSSProperties = fill
    ? { maxWidth: maxColumnWidth, width: '100%', height: '100%', borderRadius: 0 }
    : backdrop
      ? {
          width: W,
          height: H,
          borderRadius: radius,
          transform: `translate(-50%, -50%) scale(${size.k})`,
          boxShadow:
            theme === 'dark'
              ? '0 24px 80px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.08)'
              : '0 24px 80px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.06)',
        }
      : { width: W, height: H, borderRadius: radius };

  return (
    <div
      ref={root}
      className={`edr ${fill ? 'edr-fill' : backdrop ? 'edr-demo' : ''} ${className}`}
      style={vars}
    >
      <style>{CSS}</style>
      <div
        ref={st}
        className="edr-st"
        style={stageStyle}
        tabIndex={0}
        role="region"
        aria-label={T.region}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        {/* Sticky Reading Progress Header */}
        <div ref={hd} className="edr-hd">
          <b>{now.title.join(' ')}</b>
          <span>{T.left(now.minutes)}</span>
          <i />
        </div>

        {/* Scrollable Editorial Canvas */}
        <div ref={pg} className="edr-pg">
          {/* Active Article Cover */}
          <section className="edr-cv" data-current-cover style={{ paddingTop: topInset }}>
            <h2 className="edr-ti" data-fit-title>
              {now.title.map((line, i) => (
                <span key={i}>{line}</span>
              ))}
            </h2>

            <div className="edr-mt">
              <div className="edr-a">
                <p>{now.intro}</p>
              </div>
              <div className="edr-b">
                <p className="edr-muted">{T.wordsBy}</p>
                <p>{now.by}</p>
                <p className="edr-muted" style={{ marginTop: 6 }}>
                  {now.date}
                </p>
                {now.kind?.map((k, i) => (
                  <p key={i} className="edr-muted">
                    {k}
                  </p>
                ))}
                {showSubscribe && (
                  <>
                    <button
                      type="button"
                      className={`edr-sub ${sub === 'yes' ? 'edr-ok' : ''}`}
                      onClick={() => void handleSubscribe()}
                      disabled={sub === 'busy'}
                    >
                      <span className={sub === 'no' || sub === 'failed' ? 'edr-now' : ''}>
                        {T.subscribe}
                      </span>
                      <span className={sub === 'busy' ? 'edr-now' : ''}>
                        <Spinner />
                      </span>
                      <span className={sub === 'yes' ? 'edr-now' : ''}>
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          style={{ width: 14, height: 14 }}
                          aria-hidden="true"
                        >
                          <path d={ICONS.tick} />
                        </svg>
                        {T.subscribed}
                      </span>
                    </button>
                    {sub === 'failed' && <p className="edr-er">{T.subscribeFailed}</p>}
                  </>
                )}
              </div>
            </div>

            {now.image && !brokenImages[now.image] ? (
              <div className="edr-ph" style={{ height: photoH }} data-drift="cover">
                <Picture
                  src={now.image}
                  color={now.imageColor}
                  crop={now.imageCrop}
                  w={Math.max(240, W - 16)}
                  h={photoH}
                  room={room}
                  alt={now.imageAlt || now.title.join(' ')}
                  onFail={() => {
                    setBrokenImages((prev) => ({ ...prev, [now.image]: true }));
                    requestAnimationFrame(() => measure());
                  }}
                />
              </div>
            ) : (
              <div className="edr-rule" />
            )}
          </section>

          {/* Article Body */}
          <article className="edr-bd">
            {now.lead && <p className="edr-ld">{now.lead}</p>}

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
              <p key={i}>{para}</p>
            ))}

            {now.quote && now.quote.length > 0 && (
              <blockquote className="edr-qt">
                {now.quote.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </blockquote>
            )}

            {(() => {
              const detailSrc = now.detail?.image || now.image;
              if (!detailSrc || brokenImages[detailSrc] || now.body.length < 2) return null;
              return (
                <div className="edr-fg" data-drift="detail">
                  <Picture
                    src={detailSrc}
                    color={now.imageColor}
                    crop={now.detail || { zoom: 1.65, x: 0.56, y: 0.34 }}
                    w={Math.max(240, W - 16)}
                    h={280}
                    room={room}
                    alt={now.imageAlt || now.title.join(' ')}
                    onFail={() => {
                      setBrokenImages((prev) => ({ ...prev, [detailSrc]: true }));
                      requestAnimationFrame(() => measure());
                    }}
                  />
                </div>
              );
            })()}

            <div className="edr-end">
              {now.after?.map((para, i) => (
                <p key={i} style={{ marginBottom: i < now.after!.length - 1 ? 16 : 0 }}>
                  {para}
                </p>
              ))}
              {(!now.after || now.after.length === 0) && (
                <p style={{ color: 'var(--muted)', fontSize: 15 }}>
                  {T.by} {now.by}
                  {now.date ? ` · ${now.date}` : ''}
                </p>
              )}

              <div className="edr-act">
                <button
                  type="button"
                  className={`edr-ro edr-lk ${isLiked ? 'edr-on' : ''}`}
                  aria-label={T.like}
                  aria-pressed={isLiked}
                  onClick={handleLike}
                >
                  <Icon name="like" />
                </button>
                <button
                  type="button"
                  className="edr-ro"
                  aria-label={T.share}
                  onClick={() => void handleShare()}
                >
                  <Icon name="share" />
                </button>
              </div>
              <div className={`edr-sy ${copied ? 'edr-on' : ''}`}>{T.copied}</div>
            </div>
          </article>

          {/* Next Reading Pull-To-Open Preview */}
          {after && (
            <section data-next>
              <button
                ref={nx}
                type="button"
                className="edr-nx"
                onClick={openNext}
                aria-label={T.read(after.title.join(' '))}
              >
                <span>{T.next}</span>
                <Icon name="up" />
              </button>

              <div className="edr-cv" style={{ paddingTop: topInset }}>
                <h2 className="edr-ti" data-fit-title>
                  {after.title.map((line, i) => (
                    <span key={i}>{line}</span>
                  ))}
                </h2>

                <div className="edr-mt" style={{ opacity: 0 }}>
                  <div className="edr-a">
                    <p>{after.intro}</p>
                  </div>
                  <div className="edr-b">
                    <p className="edr-muted">{T.wordsBy}</p>
                    <p>{after.by}</p>
                    <p className="edr-muted" style={{ marginTop: 6 }}>
                      {after.date}
                    </p>
                  </div>
                </div>

                {after.image && !brokenImages[after.image] ? (
                  <div
                    className="edr-ph"
                    style={{ height: photoH, transform: 'translateY(140px)' }}
                    data-drift="cover"
                  >
                    <Picture
                      src={after.image}
                      color={after.imageColor}
                      crop={after.imageCrop}
                      w={Math.max(240, W - 16)}
                      h={photoH}
                      room={room}
                      alt={after.imageAlt || after.title.join(' ')}
                      onFail={() => {
                        setBrokenImages((prev) => ({ ...prev, [after.image]: true }));
                        requestAnimationFrame(() => measure());
                      }}
                    />
                  </div>
                ) : (
                  <div className="edr-rule" />
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
