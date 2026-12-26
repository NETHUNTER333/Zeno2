'use client';

/**
 * ThinkingBot: an AI "working…" indicator with a tiny bot inside (React 18/19 + TypeScript, no dependencies).
 *
 * Three dots with one darker dot running through them, next to a label ("Thinking") with a darker band
 * gliding through its letters. Every few seconds the label rolls to the next step (Thinking → Reading →
 * Searching → Writing): the old word lifts away letter by letter, the new one rises in. On every step a small
 * bot pops out of the middle dot (the side dots step aside and vanish), opens its eyes and acts the step:
 *   Thinking  looks up, a light bulb pops on above its head
 *   Reading   puts on round glasses, eyes sweep along a line
 *   Searching holds up a magnifier, looks left and right
 *   Writing   wears a tilted scholar cap, looks down and scribbles
 * then shrinks back into the dot. Hover the dots and it pops out with a random cute face
 * (wink, happy, squint, surprised).
 */
import React, { useEffect, useMemo, useRef } from 'react';

export type BotFace = 'ponder' | 'read' | 'look' | 'write' | 'wink' | 'happy' | 'squint' | 'surprised';
export type BotStep = {
  /** The label shown for this step, e.g. "Reading". */
  text: string;
  /** What the bot does when this step starts. Leave out for no bot on this step. */
  face?: BotFace;
};

export type ThinkingBotProps = {
  /** The steps, in order. Default: Thinking, Reading, Searching, Writing. */
  states?: BotStep[];
  /** Controlled: index of the current step. Leave out to roll through the steps by itself. */
  state?: number;
  /** Self-rolling: ms per step. */
  stepDuration?: number;
  /** Self-rolling: stop on the current step. */
  paused?: boolean;
  /** Show the label next to the dots. */
  showLabel?: boolean;
  /** Bot pops out on each new step. */
  botOnStep?: boolean;
  /** Glasses, magnifier, bulb and cap on the step faces. */
  accessories?: boolean;
  /** Faces picked at random when the dots are hovered ([] = no hover bot). */
  hoverFaces?: BotFace[];
  /** Also pop out with a random hover face now and then while a step runs. */
  idleFaces?: boolean;
  /** ms between idle faces [min, max]. */
  idleInterval?: [number, number];
  /** Scale: 1 = dots 5px, bot 21px, label 15px. */
  size?: number;
  /** Dots at rest, the darker dot that runs through them, the bot, its eyes, glasses/cap/handle. */
  dotColor?: string;
  activeColor?: string;
  botColor?: string;
  eyeColor?: string;
  accessoryColor?: string;
  /** Label colour and the darker band that glides through it. */
  textColor?: string;
  shimmerColor?: string;
  /** White page around it (demo only). false = just the indicator, inline and transparent. */
  backdrop?: boolean;
  background?: string;
  height?: string | number;
  fontFamily?: string;
  /** Load Inter from Google Fonts. */
  loadFont?: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** A new step started (index, step). */
  onStepChange?: (index: number, step: BotStep) => void;
  /** The bot popped out with this face. */
  onFace?: (face: BotFace) => void;
  /** The bot went back into the dot. */
  onBotHide?: () => void;
};

const STEPS: BotStep[] = [
  { text: 'Thinking', face: 'ponder' },
  { text: 'Reading', face: 'read' },
  { text: 'Searching', face: 'look' },
  { text: 'Writing', face: 'write' },
];
const CUTE: BotFace[] = ['wink', 'happy', 'squint', 'surprised'];

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const io = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const eo = (t: number) => 1 - Math.pow(1 - t, 3);
const back = (t: number) => {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const bump = (p: number, a: number, b: number, c: number, d: number) =>
  seg(p, a, b) * (1 - seg(p, c, d));
const rgb = (c: string): number[] => {
  const h = c.replace('#', '');
  const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) || 0);
};
const mixA = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c: number[]) => `rgb(${c.map(Math.round).join(',')})`;
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string
  );

type Act = {
  dx?: number;
  dy?: number;
  sy?: [number, number];
  r?: number;
  tilt?: number;
  hop?: number;
  jump?: number;
  line?: [string, string];
  lineK?: [number, number];
  mouth?: 'smile' | 'o';
  mouthK?: number;
  glasses?: number;
  lens?: number;
  bulb?: number;
  bulbPop?: number;
  cap?: number;
  capOff?: number;
};

const ACT: Record<BotFace, (p: number) => Act> = {
  ponder: (p) => {
    const k = io(seg(p, 0.15, 0.35)) * (1 - io(seg(p, 0.82, 0.95)));
    return {
      bulb: bump(p, 0.42, 0.52, 0.84, 0.94),
      bulbPop: seg(p, 0.42, 0.56),
      dx: 1.3 * k,
      dy: -1.3 * k,
      tilt: -6 * k,
      sy: [1 - 0.15 * k, 1 - 0.15 * k],
    };
  },
  read: (p) => {
    const sweep = (q: number, a: number, b: number) => {
      const t = seg(q, a, b);
      return t < 0.8 ? lerp(-1.8, 1.8, io(t / 0.8)) : lerp(1.8, -1.8, io((t - 0.8) / 0.2));
    };
    const k = bump(p, 0.05, 0.15, 0.85, 0.95);
    return {
      glasses: bump(p, 0, 0.14, 0.86, 0.98),
      dx: k * (p < 0.5 ? sweep(p, 0.1, 0.5) : sweep(p, 0.5, 0.9)),
      dy: (p < 0.5 ? 0.5 : 1.3) * k,
      sy: [1 - 0.2 * k, 1 - 0.2 * k],
    };
  },
  look: (p) => ({
    lens: bump(p, 0, 0.12, 0.88, 1),
    dx: -1.8 * bump(p, 0.08, 0.2, 0.36, 0.48) + 1.8 * bump(p, 0.5, 0.62, 0.8, 0.9),
    dy: -0.6 * bump(p, 0.5, 0.62, 0.8, 0.9),
  }),
  write: (p) => {
    const k = bump(p, 0.08, 0.2, 0.82, 0.94);
    const w = Math.sin(p * Math.PI * 9);
    return {
      cap: bump(p, 0, 0.16, 0.86, 0.98),
      capOff: seg(p, 0.86, 0.98),
      dy: 1.5 * k,
      sy: [1 - 0.45 * k, 1 - 0.45 * k],
      dx: w * 0.9 * k,
      tilt: 5 * k + w * 2.5 * k,
    };
  },
  wink: (p) => {
    const w = bump(p, 0.3, 0.4, 0.55, 0.65);
    return {
      line: ['', 'shut'],
      lineK: [0, w],
      sy: [1, 1 - w],
      tilt: 8 * bump(p, 0.2, 0.35, 0.7, 0.85),
      mouth: 'smile',
      mouthK: bump(p, 0.25, 0.38, 0.7, 0.8),
    };
  },
  happy: (p) => {
    const k = bump(p, 0.1, 0.22, 0.8, 0.9);
    return {
      line: ['happy', 'happy'],
      lineK: [k, k],
      sy: [1 - k, 1 - k],
      hop: Math.abs(Math.sin(p * Math.PI * 3)) * 1.4 * k,
      mouth: 'smile',
      mouthK: k,
    };
  },
  squint: (p) => {
    const k = bump(p, 0.15, 0.26, 0.74, 0.85);
    return {
      line: ['squint', 'squintR'],
      lineK: [k, k],
      sy: [1 - k, 1 - k],
      mouth: 'smile',
      mouthK: k,
    };
  },
  surprised: (p) => {
    const k = bump(p, 0.12, 0.2, 0.75, 0.88);
    return {
      r: 1 + 0.25 * k,
      mouth: 'o',
      mouthK: k,
      jump: 1.6 * bump(p, 0.1, 0.16, 0.2, 0.32),
    };
  },
};

const SHAPES: Record<string, (x: number) => string> = {
  happy: (x) => `M${x - 1.6} 0.9 Q${x} -1.6 ${x + 1.6} 0.9`,
  shut: (x) => `M${x - 1.6} 0 L${x + 1.6} 0`,
  squint: (x) => `M${x - 1.3} -1.3 L${x + 1.1} 0 L${x - 1.3} 1.3`,
  squintR: (x) => `M${x + 1.3} -1.3 L${x - 1.1} 0 L${x + 1.3} 1.3`,
};

const T_IN = 420;
const T_ACT = 1500;
const T_OUT = 380;
const TOTAL = T_IN + T_ACT + T_OUT;

const wordHTML = (text: string) =>
  `<span class="tbt-w">${[...text].map((c) => `<span>${esc(c === ' ' ? '\u00A0' : c)}</span>`).join('')}</span>`;

export default function ThinkingBot({
  states = STEPS,
  state,
  stepDuration = 4200,
  paused = false,
  showLabel = true,
  botOnStep = true,
  accessories = true,
  hoverFaces = CUTE,
  idleFaces = false,
  idleInterval = [2600, 4800],
  size = 1.6,
  dotColor = '#cfcfcb',
  activeColor = '#77776f',
  botColor = '#6e6e6a',
  eyeColor = '#ffffff',
  accessoryColor = '#232321',
  textColor = '#a3a39f',
  shimmerColor = '#141414',
  backdrop = false,
  background = '#ffffff',
  height = '100vh',
  fontFamily = 'inherit',
  loadFont = false,
  className,
  style,
  onStepChange,
  onFace,
  onBotHide,
}: ThinkingBotProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const labRef = useRef<HTMLSpanElement>(null);
  const engine = useRef<{ go: (i: number, animate: boolean) => void; play: (f?: BotFace) => void } | null>(null);
  const steps = states.length ? states : STEPS;
  const first = Math.max(0, Math.min(steps.length - 1, state ?? 0));
  const initialHTML = useMemo(() => ({ __html: wordHTML(steps[first].text) }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const live = useRef({
    steps,
    state,
    stepDuration,
    paused,
    botOnStep,
    accessories,
    hoverFaces,
    idleFaces,
    idleInterval,
    dotColor,
    activeColor,
    botColor,
    eyeColor,
    textColor,
    shimmerColor,
    onStepChange,
    onFace,
    onBotHide,
  });
  live.current = {
    steps,
    state,
    stepDuration,
    paused,
    botOnStep,
    accessories,
    hoverFaces,
    idleFaces,
    idleInterval,
    dotColor,
    activeColor,
    botColor,
    eyeColor,
    textColor,
    shimmerColor,
    onStepChange,
    onFace,
    onBotHide,
  };

  useEffect(() => {
    if (!loadFont || typeof document === 'undefined') return;
    const id = 'tbt-inter';
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id;
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap';
    document.head.appendChild(l);
  }, [loadFont]);

  useEffect(() => {
    const svg = svgRef.current;
    const lab = labRef.current;
    if (!svg || !lab) return;
    const q = (id: string) => svg.querySelector(`[data-p="${id}"]`) as SVGElement;
    const E = {
      bot: q('bot'),
      head: q('head'),
      dl: q('dl'),
      dr: q('dr'),
      eyl: q('eyl'),
      eyr: q('eyr'),
      ll: q('ll'),
      lr: q('lr'),
      mouth: q('mouth'),
      glasses: q('glasses'),
      lens: q('lens'),
      bulb: q('bulb'),
      rays: q('rays'),
      cap: q('cap'),
      tassel: q('tassel'),
    };
    const set = (el: Element, a: Record<string, string | number>) => {
      for (const k in a) el.setAttribute(k, String(a[k]));
    };
    const reduce =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let idx = first;
    let letters = Array.from(lab.querySelectorAll<HTMLSpanElement>('.tbt-w span'));
    let face: { name: BotFace; t0: number } | null = null;
    let wasOut = false;
    let stepAt = 0;
    let idleAt = 0;
    let firstAt = performance.now() + 900;
    let bag: BotFace[] = [];
    let last = '';
    let raf = 0;
    let killed = false;
    const timers: number[] = [];

    const setLabel = (text: string, animate: boolean) => {
      const old = lab.querySelector<HTMLSpanElement>('.tbt-w:not(.tbt-old)');
      const w = document.createElement('span');
      w.className = 'tbt-w';
      letters = [...text].map((ch, i) => {
        const s = document.createElement('span');
        s.textContent = ch === ' ' ? '\u00A0' : ch;
        if (animate) {
          s.style.transform = 'translateY(.55em)';
          s.style.opacity = '0';
          s.style.transitionDelay = `${60 + i * 22}ms`;
        }
        w.appendChild(s);
        return s;
      });
      if (old) {
        if (animate) {
          old.classList.add('tbt-old');
          Array.from(old.children).forEach((s, i) => {
            const e = s as HTMLElement;
            e.style.transitionDelay = `${i * 16}ms`;
            e.style.transform = 'translateY(-.55em)';
            e.style.opacity = '0';
          });
          timers.push(window.setTimeout(() => old.remove(), 700));
        } else {
          old.remove();
        }
      }
      lab.appendChild(w);
      const nw = w.getBoundingClientRect().width;
      if (old && animate) {
        lab.style.width = `${old.getBoundingClientRect().width}px`;
        requestAnimationFrame(() => {
          lab.style.width = `${nw}px`;
        });
      } else {
        lab.style.width = '';
      }
      if (animate) {
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            letters.forEach((s) => {
              s.style.transform = 'none';
              s.style.opacity = '1';
            })
          )
        );
      } else {
        letters.forEach((s) => {
          s.style.color = '';
        });
      }
    };

    const pick = (): BotFace | undefined => {
      const pool = live.current.hoverFaces;
      if (!pool.length) return undefined;
      if (!bag.length) {
        bag = pool.slice().sort(() => Math.random() - 0.5);
        if (bag[0] === last && bag.length > 1) bag.push(bag.shift()!);
      }
      return (last = bag.shift()!) as BotFace;
    };

    const play = (name?: BotFace, force = false) => {
      if (reduce || (face && !force)) return;
      const f = name || pick();
      if (!f) return;
      face = { name: f, t0: performance.now() };
      live.current.onFace?.(f);
    };

    const go = (i: number, animate: boolean) => {
      const L = live.current;
      if (i === idx && animate) return;
      idx = ((i % L.steps.length) + L.steps.length) % L.steps.length;
      const st = L.steps[idx];
      setLabel(st.text, animate && !reduce);
      L.onStepChange?.(idx, st);
      if (L.botOnStep && st.face) {
        face = null;
        play(st.face, true);
      }
    };

    engine.current = { go, play: (f) => play(f, true) };

    const frame = (now: number) => {
      if (killed) return;
      const L = live.current;
      const D = rgb(L.dotColor);
      const A = rgb(L.activeColor);
      const B = rgb(L.botColor);
      const W = rgb(L.eyeColor);
      const ph = (now / 1150) % 1;
      const a = ph * 3;
      const shade = (i: number) => {
        let d = Math.abs(i - a);
        d = Math.min(d, 3 - d);
        return clamp(1 - d);
      };

      if (L.state === undefined && !L.paused && L.steps.length > 1) {
        if (!stepAt) stepAt = now + L.stepDuration + 600;
        if (now > stepAt) {
          stepAt = now + L.stepDuration;
          go(idx + 1, true);
        }
      } else {
        stepAt = 0;
      }

      if (firstAt && now > firstAt) {
        firstAt = 0;
        const st = L.steps[idx];
        if (L.botOnStep && st?.face) play(st.face);
      }

      if (L.idleFaces && !face) {
        if (!idleAt) idleAt = now + lerp(L.idleInterval[0], L.idleInterval[1], Math.random());
        else if (now > idleAt) {
          idleAt = 0;
          play();
        }
      }

      let g = 0;
      let s: Act = {};
      if (face) {
        const p = now - face.t0;
        const gi = seg(p, 0, T_IN);
        const go2 = seg(p, TOTAL - T_OUT, TOTAL);
        g = (gi < 1 ? back(gi) : 1) * (1 - io(go2));
        s = ACT[face.name](seg(p, T_IN, T_IN + T_ACT));
        wasOut = true;
        if (p >= TOTAL) {
          face = null;
          idleAt = 0;
        }
      } else if (wasOut) {
        wasOut = false;
        L.onBotHide?.();
      }

      const gc = clamp(g);
      const hw = lerp(5, 20.5, g);
      const hh = lerp(5, 18, g);
      set(E.head, {
        x: -hw / 2,
        y: -hh / 2,
        width: Math.max(0, hw),
        height: Math.max(0, hh),
        rx: lerp(2.5, 7.6, gc),
        fill: css(mixA(mixA(D, A, shade(1)), B, gc)),
      });
      set(E.bot, {
        transform: `translate(0 ${-(s.hop || 0) - (s.jump || 0) + 2.5 * (1 - gc)}) rotate(${s.tilt || 0} 0 4)`,
      });

      const qd = io(seg(g, 0, 0.7));
      (
        [
          [E.dl, -1, 0],
          [E.dr, 1, 2],
        ] as [SVGElement, number, number][]
      ).forEach(([e, side, i]) =>
        set(e, {
          cx: side * lerp(7, 11.5, qd),
          rx: 2.5 * (1 - qd),
          ry: 2.5 * (1 - qd),
          opacity: 1 - qd,
          fill: css(mixA(D, A, shade(i))),
        })
      );

      const sy = s.sy || [1, 1];
      const er = 1.35 * (s.r || 1);
      const ex = 3.5;
      const dx = (s.dx || 0) * gc;
      const dy = ((s.dy || 0) - 0.4) * gc;
      const open = io(seg(g, 0.55, 1));
      (
        [
          [E.eyl, -1, 0],
          [E.eyr, 1, 1],
        ] as [SVGElement, number, number][]
      ).forEach(([e, side, k]) =>
        set(e, {
          cx: side * ex + dx,
          cy: dy,
          fill: css(W),
          rx: open > 0 ? er : 0,
          ry: Math.max(0, ((er * 2) / (s.r ? Math.sqrt(s.r) : 1)) * sy[k] * open),
        })
      );

      const line = s.line || ['', ''];
      const lk = s.lineK || [0, 0];
      (
        [
          [E.ll, -1, 0],
          [E.lr, 1, 1],
        ] as [SVGElement, number, number][]
      ).forEach(([el, side, k]) => {
        const name = line[k];
        set(el, { opacity: name ? lk[k] * gc : 0, stroke: css(W) });
        if (name) set(el, { d: SHAPES[name](side * ex + dx), transform: `translate(0 ${dy})` });
      });

      const mk = (s.mouthK || 0) * gc;
      set(E.mouth, {
        opacity: mk,
        stroke: css(W),
        fill: s.mouth === 'o' ? css(W) : 'none',
        d:
          s.mouth === 'o'
            ? 'M0 4.9 m-.9 0 a.9 1.05 0 1 0 1.8 0 a.9 1.05 0 1 0 -1.8 0'
            : 'M-1.4 4.4 Q0 5.7 1.4 4.4',
      });

      const acc = L.accessories ? 1 : 0;
      const ck = (s.cap || 0) * gc * acc;
      const off = s.capOff || 0;
      set(E.cap, {
        opacity: ck > 0.01 ? Math.min(1, ck * 1.6) : 0,
        transform: `translate(${-1.2 + off * 3} ${off > 0 ? -10 * off : lerp(-12, 0, eo(clamp(ck)))}) rotate(${off > 0 ? 30 * off - 16 : lerp(-34, -16, eo(clamp(ck)))} 0 -9)`,
      });
      set(E.tassel, { transform: `rotate(${Math.sin(now / 160) * 9} 6.4 -9.4)` });

      const gk = (s.glasses || 0) * gc * acc;
      set(E.glasses, {
        opacity: gk > 0.01 ? 1 : 0,
        transform: `translate(0 ${-0.2 * gc + lerp(-9, 0, eo(clamp(gk)))}) scale(${lerp(0.6, 1, gk)})`,
      });

      const lz = (s.lens || 0) * gc * acc;
      set(E.lens, {
        opacity: lz > 0.01 ? 1 : 0,
        transform: `translate(${ex + dx + lerp(9, 0, eo(clamp(lz)))} ${dy + lerp(8, 0, eo(clamp(lz)))}) rotate(${lerp(40, 0, lz)}) scale(${lerp(0.5, 1, lz)})`,
      });

      const bk = (s.bulb || 0) * gc * acc;
      const bp = s.bulbPop || 0;
      set(E.bulb, {
        opacity: bk > 0.01 ? Math.min(1, bk * 1.5) : 0,
        transform: `translate(${8.5 + Math.sin(now / 300) * 0.3} ${-15.5 + Math.sin(now / 260) * 0.4}) scale(${(bp < 1 ? back(bp) : 1) * 1.15})`,
      });
      set(E.rays, { opacity: clamp(seg(bp, 0.6, 1)) * (0.55 + 0.45 * Math.sin(now / 120)) });

      const n = letters.length;
      const b = ((now / 1500) % 1) * (n + 5) - 2.5;
      const Tc = rgb(L.textColor);
      const Sc = rgb(L.shimmerColor);
      letters.forEach((el, i) => {
        el.style.color = css(mixA(Tc, Sc, clamp(1 - Math.abs(i - b) / 1.8)));
      });
      raf = requestAnimationFrame(frame);
    };

    if (!reduce) raf = requestAnimationFrame(frame);

    const onEnter = () => play();
    svg.addEventListener('pointerenter', onEnter);
    return () => {
      killed = true;
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      svg.removeEventListener('pointerenter', onEnter);
      engine.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (state === undefined || !engine.current) return;
    engine.current.go(state, true);
  }, [state]);

  const s = size;
  const ink = accessoryColor;
  const indicator = (
    <div className="tbt" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 * s, fontFamily }}>
      <svg
        ref={svgRef}
        viewBox="-13 -13 26 26"
        width={26 * s}
        height={26 * s}
        aria-hidden="true"
        style={{ overflow: 'visible', display: 'block', flex: 'none' }}
      >
        <g data-p="bot" transform="translate(0 2.5)">
          <rect data-p="head" x={-2.5} y={-2.5} width={5} height={5} rx={2.5} fill={activeColor} />
          <ellipse data-p="dl" cx={-7} rx={2.5} ry={2.5} fill={dotColor} />
          <ellipse data-p="dr" cx={7} rx={2.5} ry={2.5} fill={dotColor} />
          <ellipse data-p="eyl" rx={0} ry={0} fill={eyeColor} />
          <ellipse data-p="eyr" rx={0} ry={0} fill={eyeColor} />
          <path
            data-p="ll"
            fill="none"
            stroke={eyeColor}
            strokeWidth={1.3}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0}
          />
          <path
            data-p="lr"
            fill="none"
            stroke={eyeColor}
            strokeWidth={1.3}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0}
          />
          <path
            data-p="mouth"
            fill="none"
            stroke={eyeColor}
            strokeWidth={1.1}
            strokeLinecap="round"
            opacity={0}
          />
          <g data-p="glasses" opacity={0} fill="none" stroke={ink} strokeWidth={0.85} strokeLinecap="round">
            <circle cx={-3.6} cy={0} r={3.3} fill="rgba(255,255,255,.12)" />
            <circle cx={3.6} cy={0} r={3.3} fill="rgba(255,255,255,.12)" />
            <path d="M-.7 -.4 Q0 -1.1 .7 -.4" />
            <path d="M-6.9 -.6 L-9.8 -1.6 M6.9 -.6 L9.8 -1.6" />
          </g>
          <g data-p="lens" opacity={0}>
            <path d="M2.3 2.3 L6.6 6.6" stroke={ink} strokeWidth={1.7} strokeLinecap="round" />
            <circle r={3.3} fill="rgba(255,255,255,.22)" stroke={ink} strokeWidth={0.9} />
            <path
              d="M-1.9 -.9 Q-1.4 -2 -.3 -2.3"
              fill="none"
              stroke="#fff"
              strokeWidth={0.55}
              strokeLinecap="round"
              opacity={0.9}
            />
          </g>
          <g data-p="bulb" opacity={0}>
            <g data-p="rays" stroke={botColor} strokeWidth={0.7} strokeLinecap="round">
              <path d="M0 -6.2 L0 -7.5 M4.4 -4.4 L5.3 -5.3 M-4.4 -4.4 L-5.3 -5.3 M6.2 0 L7.5 0 M-6.2 0 L-7.5 0" />
            </g>
            <path d="M-1.4 2.6 L1.4 2.6 L1.2 4 L-1.2 4 Z" fill={ink} />
            <path
              d="M-1.5 2.4 Q-3.6 .6 -3.3 -1.6 Q-2.8 -4.3 0 -4.4 Q2.8 -4.3 3.3 -1.6 Q3.6 .6 1.5 2.4 Z"
              fill={botColor}
            />
            <path
              d="M-.9 1.9 L-.5 -.6 L0 .3 L.5 -.6 L.9 1.9"
              fill="none"
              stroke={eyeColor}
              strokeWidth={0.5}
              strokeLinejoin="round"
            />
          </g>
          <g data-p="cap" opacity={0}>
            <path d="M-5 -9.6 L-5 -7.4 Q0 -5.6 5 -7.4 L5 -9.6 Z" fill={ink} />
            <path d="M-9.6 -10.6 L0 -14.2 L9.6 -10.6 L0 -7.2 Z" fill={ink} />
            <g data-p="tassel">
              <path
                d="M0 -10.7 L6.4 -9.4 L6.4 -5.6"
                fill="none"
                stroke={botColor}
                strokeWidth={0.7}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d="M5.6 -6 L7.2 -6 L7.5 -3.6 L5.3 -3.6 Z" fill={botColor} />
            </g>
            <circle cy={-10.7} r={0.8} fill={botColor} />
          </g>
        </g>
      </svg>
      <span
        ref={labRef}
        className="tbt-lab"
        role="status"
        aria-live="polite"
        style={{
          display: showLabel ? 'inline-block' : 'none',
          position: 'relative',
          fontSize: 15 * s,
          fontWeight: 400,
          letterSpacing: '-0.01em',
          lineHeight: 1.2,
          whiteSpace: 'nowrap',
          color: textColor,
          transition: 'width .35s cubic-bezier(.2,.7,.2,1)',
        }}
        dangerouslySetInnerHTML={initialHTML}
      />
    </div>
  );

  const sheet = (
    <style>{`.tbt{-webkit-font-smoothing:antialiased;user-select:none}.tbt-lab .tbt-w{display:inline-block}.tbt-lab .tbt-w.tbt-old{position:absolute;left:0;top:0}.tbt-lab .tbt-w span{display:inline-block;transition:transform .34s cubic-bezier(.2,.7,.2,1),opacity .28s ease}`}</style>
  );

  if (!backdrop) {
    return (
      <span className={className} style={{ display: 'inline-block', ...style }}>
        {sheet}
        {indicator}
      </span>
    );
  }
  return (
    <div
      className={className}
      style={{
        width: '100%',
        height,
        background,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...style,
      }}
    >
      {sheet}
      {indicator}
    </div>
  );
}
