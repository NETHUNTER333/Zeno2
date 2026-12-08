// ============================================================================
// VIDEO EXPLAINER PRODUCTION ENGINE (Multi-Act Planning, Salvage & Calibration)
// ============================================================================

export interface ExplainerWebSource {
  title: string;
  url: string;
  domain: string;
  snippet: string;
}

export interface ExplainerActPlan {
  actNumber: number;
  totalActs: number;
  focus: string;
  sceneCount: number;
  startIndex: number;
  actDurationSec: number;
}

export const SYSTEM_EXPLAINER_DIRECTOR_PROMPT =
  'You are an expert educational documentary director and subject-matter professor. Teach the FULL subject thoroughly with concrete domain terminology, real numbers, mechanisms, and examples — NEVER write shallow high-level summaries or generic filler. Return ONLY strict valid JSON with no markdown fences, no commentary, and no prose outside the JSON object.';

export function extractExplainerPayloadFromRawText(rawText: string): {
  title?: string;
  summary?: string;
  musicMood?: string;
  scenes: any[];
} {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/\s*```/g, '')
    .trim();

  try {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      const parsed = JSON.parse(cleaned.slice(startObj, endObj + 1));
      if (parsed && Array.isArray(parsed.scenes)) {
        return {
          title: parsed.title,
          summary: parsed.summary,
          musicMood: parsed.musicMood,
          scenes: parsed.scenes,
        };
      }
    }
  } catch {}

  try {
    const startArr = cleaned.indexOf('[');
    const endArr = cleaned.lastIndexOf(']');
    if (startArr >= 0 && endArr > startArr) {
      const arr = JSON.parse(cleaned.slice(startArr, endArr + 1));
      if (Array.isArray(arr)) {
        return { scenes: arr };
      }
    }
  } catch {}

  const titleMatch = cleaned.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const summaryMatch = cleaned.match(/"summary"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const moodMatch = cleaned.match(/"musicMood"\s*:\s*"(ambient|upbeat|editorial|cinematic)"/i);
  const scenesKeyIdx = cleaned.search(/"scenes"\s*:\s*\[/);
  const scanStart = scenesKeyIdx >= 0 ? cleaned.indexOf('[', scenesKeyIdx) + 1 : 0;

  const salvaged: any[] = [];
  let depth = 0;
  let objStart = -1;
  let inString = false;
  let escaped = false;

  for (let i = scanStart; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) depth--;
      if (depth === 0 && objStart >= 0) {
        const candidate = cleaned.slice(objStart, i + 1);
        objStart = -1;
        try {
          const parsedObj = JSON.parse(candidate);
          if (parsedObj && typeof parsedObj === 'object' && (parsedObj.title || parsedObj.narration)) {
            salvaged.push(parsedObj);
          }
        } catch {}
      }
    }
  }

  return {
    title: titleMatch?.[1]?.replace(/\\"/g, '"'),
    summary: summaryMatch?.[1]?.replace(/\\"/g, '"'),
    musicMood: moodMatch?.[1]?.toLowerCase(),
    scenes: salvaged,
  };
}

export function buildExplainerActPlans(targetDurationSec: number): {
  totalScenesTarget: number;
  avgSceneSec: number;
  acts: ExplainerActPlan[];
} {
  const safeDuration = Math.min(600, Math.max(30, Math.round(Number(targetDurationSec) || 60)));
  const totalScenesTarget = Math.max(
    6,
    Math.min(
      34,
      Math.round(
        safeDuration /
          (safeDuration >= 480 ? 17.5 : safeDuration >= 300 ? 16 : safeDuration >= 180 ? 15 : 10)
      )
    )
  );
  const avgSceneSec = Math.max(10, Math.min(20, Math.round(safeDuration / totalScenesTarget)));

  const actThemesByCount: Record<number, string[]> = {
    1: [
      'Complete focused lesson: Opening Hook -> Core Definitions & Anatomy/Structure -> Step-by-Step Mechanism -> Key Data & Real-World Example -> Mastery Takeaway',
    ],
    2: [
      'Act 1 (Foundations & Structure): Engaging Opening Hook, Why It Matters, Essential Definitions, Historical/Scientific Context, and Core Anatomy/Building Blocks',
      'Act 2 (Mechanisms, Evidence & Mastery): Step-by-Step Internal Process, Quantitative Facts & Comparisons, Real-World Case Studies, Common Misconceptions, and Full Synthesis',
    ],
    3: [
      'Act 1 (Hook, Definitions & Architecture): Opening Hook, Core Purpose, Essential Terminology, Structural Components, and Foundational Principles',
      'Act 2 (Step-by-Step Mechanisms & Proof): Detailed Stage-by-Stage Walkthrough, Regulation & Feedback Loops, Quantitative Data/Measurements, and Grounded Evidence',
      'Act 3 (Clinical/Practical Applications & Mastery): Real-World Scenarios, Disorders/Failure Modes & Trade-Offs, Comparative Contrasts, Study Checklist, and Closing Synthesis',
    ],
    4: [
      'Act 1 (Opening & Complete Foundations): Hook, Big-Picture Significance, Core Terminology, and Detailed Structural Anatomy/Architecture',
      'Act 2 (Primary Mechanisms Deep Dive): Step-by-Step Core Process, Key Pathways/Stages, Inputs & Outputs, and Quantitative Benchmarks',
      'Act 3 (Regulation, Interactions & Edge Cases): Feedback Loops, Interaction with Surrounding Systems, Bottlenecks, Failure Modes, and Common Misconceptions',
      'Act 4 (Real-World Cases, Practice & Mastery): Concrete Case Studies, Applied Playbook/Diagnostics, High-Yield Comparisons, and Complete Recap',
    ],
    5: [
      'Act 1 (Opening Hook & Complete Foundations): Captivating Opening, Why This Subject Matters, Essential Terminology, Historical/Scientific Roots, and Core Overview',
      'Act 2 (Structure, Components & Subsystems): Detailed Breakdown of Every Major Part, Specialized Regions/Layers, and How Structure Drives Function',
      'Act 3 (Step-by-Step Internal Mechanics): Exhaustive Stage-by-Stage Process Walkthrough, Key Variables/Equations/Pathways, and Dynamic Transitions',
      'Act 4 (Regulation, Data & Real-World Evidence): Control & Feedback Loops, Quantitative Statistics & Head-to-Head Comparisons, Grounded Expert Quotes, and Live Examples',
      'Act 5 (Failure Modes, Applications & Exam Mastery): Disorders/Edge Cases/Trade-Offs, Practical Diagnostic or Applied Playbook, Common Misconceptions, Future Frontier, and Memorable Full Synthesis',
    ],
  };

  const actCount =
    safeDuration <= 90
      ? 1
      : safeDuration <= 210
      ? 2
      : safeDuration <= 360
      ? 3
      : safeDuration <= 510
      ? 4
      : 5;
  const actThemes = actThemesByCount[actCount] || actThemesByCount[3];
  const acts: ExplainerActPlan[] = [];
  let assignedScenes = 0;
  for (let a = 0; a < actCount; a++) {
    const remainingActs = actCount - a;
    const remainingScenes = totalScenesTarget - assignedScenes;
    const count = Math.max(5, Math.round(remainingScenes / remainingActs));
    const actDurationSec = Math.round((count / totalScenesTarget) * safeDuration);
    acts.push({
      actNumber: a + 1,
      totalActs: actCount,
      focus: actThemes[a] || `Act ${a + 1} deep dive`,
      sceneCount: count,
      startIndex: assignedScenes + 1,
      actDurationSec,
    });
    assignedScenes += count;
  }

  return { totalScenesTarget, avgSceneSec, acts };
}

export function buildExplainerActPrompt(
  act: ExplainerActPlan,
  effectiveTopic: string,
  style: 'motion' | 'illustrated' | '3d',
  targetDurationSec: number,
  avgSceneSec: number,
  groundingBlock: string
): string {
  const wordsMin = Math.max(28, Math.round(avgSceneSec * 2.2));
  const wordsMax = Math.max(46, Math.round(avgSceneSec * 2.9));
  const minutesLabel = Math.round((targetDurationSec / 60) * 10) / 10;
  return [
    `Direct Act ${act.actNumber} of ${act.totalActs} for a FULL ${minutesLabel}-minute (${targetDurationSec}s total) comprehensive "${style}" educational study video.`,
    `SUBJECT: ${effectiveTopic}`,
    `THIS ACT'S CURRICULUM SCOPE: ${act.focus}`,
    groundingBlock ? `\n${groundingBlock}\n` : '',
    `STRICT PRODUCTION REQUIREMENTS:`,
    `- Do NOT produce a brief summary! Teach real, substantive, domain-accurate details, named structures/concepts, mechanisms, numbers, and concrete examples specifically about "${effectiveTopic}".`,
    `- Generate EXACTLY ${act.sceneCount} distinct, non-repetitive chapters (numbered Scene ${act.startIndex} to Scene ${act.startIndex + act.sceneCount - 1}) totaling ~${act.actDurationSec} seconds.`,
    `- Each scene's durationSec MUST be between ${Math.max(10, avgSceneSec - 2)} and ${Math.min(24, avgSceneSec + 4)} seconds.`,
    `- Write rich, natural spoken teacher narration (${wordsMin}-${wordsMax} words per scene) that genuinely takes ~${avgSceneSec} seconds to speak aloud.`,
    `- Alternate visualType across scenes using ONLY: "kinetic-title", "bar-chart", "flow-route", "metric-grid", "quote-clipping", "device-card", "3d-orbit".${act.actNumber === 1 ? ' Scene 1 MUST be "kinetic-title".' : ' Do NOT use "kinetic-title" in later acts—use rich visual diagrams, charts, metrics, checklists, quotes, and 3D orbits.'}`,
    `- Populate domain-specific structured visual data matching each scene's visualType (bars for bar-chart, steps for flow-route, metrics for metric-grid, quote for quote-clipping, deviceLines for device-card).`,
    `Return ONLY valid JSON:`,
    `{`,
    act.actNumber === 1
      ? `  "title": "Compelling full-lesson title",\n  "summary": "1 sentence overview of the full ${minutesLabel}-minute lesson",\n  "musicMood": "editorial",`
      : `  "act": ${act.actNumber},`,
    `  "scenes": [`,
    `    {`,
    `      "id": "scene-${act.startIndex}",`,
    `      "kicker": "${String(act.startIndex).padStart(2, '0')} · Chapter Label",`,
    `      "title": "Specific subject headline (max 8 words)",`,
    `      "subtitle": "Concise supporting insight",`,
    `      "durationSec": ${avgSceneSec},`,
    `      "narration": "Substantive spoken narration (${wordsMin}-${wordsMax} words) teaching concrete facts and mechanisms.",`,
    `      "visualType": "${act.actNumber === 1 ? 'kinetic-title' : 'flow-route'}",`,
    `      "accentColor": "#38bdf8",`,
    `      "sourceAttribution": "domain.com",`,
    `      "bars": [{ "label": "Specific Metric", "value": 82, "displayValue": "82%" }],`,
    `      "steps": [{ "label": "Stage", "detail": "Concrete mechanism detail" }],`,
    `      "metrics": [{ "value": "1.2M", "label": "Concrete domain fact" }],`,
    `      "quote": { "text": "Grounded subject insight", "author": "Authority", "publication": "Source" },`,
    `      "deviceLines": ["Key Point 1", "Key Point 2", "Key Point 3"]`,
    `    }`,
    `  ]`,
    `}`,
  ].join('\n');
}

export function normalizeExplainerProject(
  rawInput:
    | string
    | { title?: string; summary?: string; musicMood?: string; scenes: any[] },
  fallbackTopic: string,
  style: 'motion' | 'illustrated' | '3d',
  webSources: ExplainerWebSource[],
  targetDurationSec = 60,
  sourceText = ''
) {
  const safeTargetSec = Math.min(600, Math.max(30, Math.round(Number(targetDurationSec) || 60)));
  const targetSceneCount = Math.max(
    5,
    Math.min(
      36,
      Math.round(
        safeTargetSec /
          (safeTargetSec >= 480 ? 17.5 : safeTargetSec >= 300 ? 16 : safeTargetSec >= 180 ? 15 : 10)
      )
    )
  );

  const validVisualTypes = new Set([
    'kinetic-title',
    'bar-chart',
    'flow-route',
    'metric-grid',
    'quote-clipping',
    'device-card',
    '3d-orbit',
  ]);
  const visualCycle = ['metric-grid', 'flow-route', 'bar-chart', 'device-card', 'quote-clipping', '3d-orbit'];
  const palette = ['#38bdf8', '#a78bfa', '#34d399', '#f59e0b', '#f472b6', '#60a5fa'];

  const parsed =
    typeof rawInput === 'string'
      ? extractExplainerPayloadFromRawText(rawInput)
      : {
          title: rawInput?.title,
          summary: rawInput?.summary,
          musicMood: rawInput?.musicMood,
          scenes: Array.isArray(rawInput?.scenes) ? rawInput.scenes : [],
        };

  const rawScenes = Array.isArray(parsed?.scenes) ? parsed.scenes : [];
  const defaultSceneSec = Math.max(10, Math.min(24, Math.round(safeTargetSec / targetSceneCount)));

  const scenes: any[] = rawScenes.slice(0, 42).map((s: any, idx: number) => {
    const visualType = validVisualTypes.has(s?.visualType)
      ? s.visualType
      : idx === 0
      ? 'kinetic-title'
      : style === '3d' && idx === rawScenes.length - 1
      ? '3d-orbit'
      : visualCycle[idx % visualCycle.length];
    const narration = String(
      s?.narration ||
        `In this chapter on ${s?.title || fallbackTopic}, we examine the core mechanisms, key relationships, and practical implications step by step.`
    )
      .trim()
      .slice(0, 1200);
    const wordCount = narration.split(/\s+/).filter(Boolean).length;
    const spokenEstimateSec = Math.round(wordCount / 2.25);
    const rawDur = Number(s?.durationSec);
    const durationSec = Math.min(
      34,
      Math.max(
        8,
        Number.isFinite(rawDur) && rawDur >= 6
          ? Math.round(Math.max(rawDur, spokenEstimateSec * 0.9))
          : Math.max(defaultSceneSec, spokenEstimateSec)
      )
    );
    const sourceMatch = webSources[idx % Math.max(1, webSources.length)];

    return {
      id: `scene-${idx + 1}`,
      title: String(s?.title || `${fallbackTopic} — Chapter ${idx + 1}`).slice(0, 76),
      kicker: String(s?.kicker || `Chapter ${String(idx + 1).padStart(2, '0')}`).slice(0, 38),
      subtitle: String(s?.subtitle || '').slice(0, 128),
      durationSec,
      narration,
      visualType,
      accentColor:
        typeof s?.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(s.accentColor)
          ? s.accentColor
          : palette[idx % palette.length],
      sourceAttribution:
        typeof s?.sourceAttribution === 'string' && s.sourceAttribution.trim()
          ? s.sourceAttribution.trim().slice(0, 80)
          : sourceMatch?.domain || undefined,
      bars: Array.isArray(s?.bars) && s.bars.length > 0
        ? s.bars.slice(0, 5).map((b: any, bi: number) => ({
            label: String(b?.label || `Factor ${bi + 1}`).slice(0, 26),
            value: Math.max(1, Math.min(100, Number(b?.value) || 42 + bi * 14)),
            displayValue: String(b?.displayValue || `${Math.round(Number(b?.value) || 50)}%`).slice(0, 16),
          }))
        : undefined,
      steps: Array.isArray(s?.steps) && s.steps.length > 0
        ? s.steps.slice(0, 5).map((st: any, si: number) => ({
            label: String(st?.label || st || `Step ${si + 1}`).slice(0, 30),
            detail: String(st?.detail || '').slice(0, 72),
          }))
        : undefined,
      metrics: Array.isArray(s?.metrics) && s.metrics.length > 0
        ? s.metrics.slice(0, 4).map((m: any, mi: number) => ({
            value: String(m?.value || `${(mi + 1) * 24}%`).slice(0, 16),
            label: String(m?.label || `Signal ${mi + 1}`).slice(0, 36),
          }))
        : undefined,
      quote:
        s?.quote && typeof s.quote === 'object' && String(s.quote.text || '').trim()
          ? {
              text: String(s.quote.text || '').slice(0, 190),
              author: String(s.quote.author || sourceMatch?.domain || 'Subject Reference').slice(0, 54),
              publication: String(s.quote.publication || sourceMatch?.title || 'Study Brief').slice(0, 54),
            }
          : undefined,
      deviceLines: Array.isArray(s?.deviceLines) && s.deviceLines.length > 0
        ? s.deviceLines.slice(0, 6).map((l: any) => String(l || '').slice(0, 60))
        : undefined,
    };
  });

  const minRequiredScenes = Math.max(5, Math.ceil(safeTargetSec / 22));
  if (scenes.length < minRequiredScenes) {
    const cleanTopic = fallbackTopic.slice(0, 62);
    const sourceSnippets = [
      ...webSources.map((w) => ({
        domain: w.domain,
        title: w.title,
        text: w.snippet,
      })),
      ...String(sourceText || '')
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 24)
        .slice(0, 20)
        .map((text, i) => ({
          domain: 'Study Notes',
          title: `Key Point ${i + 1}`,
          text: text.slice(0, 240),
        })),
    ];

    const chapterBlueprints: Array<{
      kicker: string;
      title: string;
      subtitle: string;
      visualType: string;
      buildNarration: (t: string, snippet?: string) => string;
      buildData: (t: string, domain: string, snippet?: string) => Record<string, any>;
    }> = [
      {
        kicker: 'Overview',
        title: cleanTopic,
        subtitle: `Complete ${Math.max(1, Math.round(safeTargetSec / 60))}-minute chaptered study lesson`,
        visualType: 'kinetic-title',
        buildNarration: (t, sn) =>
          `Welcome to this complete, chapter-by-chapter study video on ${t}. ${sn ? sn.slice(0, 180) : `Instead of skimming a quick summary, we will break down the full foundations, step-by-step mechanisms, key evidence, edge cases, and mastery takeaways.`}`,
        buildData: () => ({}),
      },
      {
        kicker: 'Foundations',
        title: `Core Concepts of ${cleanTopic.slice(0, 34)}`,
        subtitle: 'Essential definitions, scope, and guiding principles',
        visualType: 'metric-grid',
        buildNarration: (t, sn) =>
          `To truly master ${t}, start by anchoring the foundational definitions and why each element exists. ${sn ? sn.slice(0, 180) : `Understanding these core building blocks makes every advanced mechanism and comparison immediately intuitive.`}`,
        buildData: () => ({
          metrics: [
            { value: '01 Core', label: 'Primary definitions & roles' },
            { value: '02 Structure', label: 'How parts fit together' },
            { value: '03 Function', label: 'Observable real-world effect' },
          ],
        }),
      },
      {
        kicker: 'Step-by-Step Process',
        title: `How ${cleanTopic.slice(0, 38)} Works`,
        subtitle: 'Sequential stages from initial input to final outcome',
        visualType: 'flow-route',
        buildNarration: (t, sn) =>
          `Now let's trace how ${t} operates from start to finish. ${sn ? sn.slice(0, 175) : `Each stage feeds directly into the next: initial conditions trigger the core mechanism, regulatory checks keep balance, and the final stage produces the measurable result.`}`,
        buildData: () => ({
          steps: [
            { label: 'Initiation', detail: 'Starting signals & conditions' },
            { label: 'Core Mechanism', detail: 'Primary transformation stage' },
            { label: 'Regulation', detail: 'Balance & feedback control' },
            { label: 'Outcome', detail: 'Resulting state & impact' },
          ],
        }),
      },
      {
        kicker: 'Key Factors',
        title: `Comparing Drivers in ${cleanTopic.slice(0, 30)}`,
        subtitle: 'Relative importance of the main variables at play',
        visualType: 'bar-chart',
        buildNarration: (t, sn) =>
          `Not every factor in ${t} carries equal weight. ${sn ? sn.slice(0, 175) : `Comparing the primary drivers side by side shows which variables exert the strongest leverage and where imbalances first appear.`}`,
        buildData: () => ({
          bars: [
            { label: 'Primary Driver', value: 92, displayValue: 'High' },
            { label: 'Feedback Control', value: 84, displayValue: 'Critical' },
            { label: 'External Factors', value: 74, displayValue: 'Moderate' },
            { label: 'Adaptation Rate', value: 80, displayValue: 'Dynamic' },
          ],
        }),
      },
      {
        kicker: 'Deep Reference',
        title: `Evidence & Perspective on ${cleanTopic.slice(0, 26)}`,
        subtitle: 'Grounded insight drawn directly from reference material',
        visualType: 'quote-clipping',
        buildNarration: (t, sn) =>
          `Looking directly at the source literature on ${t} clarifies how theory translates into practice. ${sn ? sn.slice(0, 175) : `Connecting formal concepts with concrete evidence strengthens long-term recall and exam readiness.`}`,
        buildData: (t, dom, sn) => ({
          quote: {
            text: sn
              ? sn.slice(0, 175)
              : `True mastery of ${t} comes from seeing how structure, process, and regulation reinforce one another.`,
            author: dom || 'Reference Source',
            publication: 'Study Brief',
          },
        }),
      },
      {
        kicker: 'Structured Breakdown',
        title: `Key Checklist for ${cleanTopic.slice(0, 32)}`,
        subtitle: 'High-yield study points to recall clearly',
        visualType: 'device-card',
        buildNarration: (t, sn) =>
          `Let's organize the essential study points of ${t} into a clear mental checklist. ${sn ? sn.slice(0, 170) : `Reviewing these four anchors in order helps you reconstruct the full mechanism from memory under time pressure.`}`,
        buildData: (t) => ({
          deviceLines: [
            `Topic: ${t.slice(0, 44)}`,
            '1. Identify core structures & inputs clearly',
            '2. Trace the main pathway step by step',
            '3. Note feedback loops & exceptions',
            '4. Connect mechanism to real-world cases',
          ],
        }),
      },
      {
        kicker: 'Interactions & Dynamics',
        title: `Connected Systems Around ${cleanTopic.slice(0, 26)}`,
        subtitle: 'How neighboring factors influence stability and outcomes',
        visualType: style === '3d' ? '3d-orbit' : 'flow-route',
        buildNarration: (t, sn) =>
          `${t} never operates in isolation. ${sn ? sn.slice(0, 175) : `Changes in surrounding conditions ripple directly into performance, requiring coordinated adjustments across multiple linked pathways.`}`,
        buildData: () => ({
          steps: [
            { label: 'Stimulus', detail: 'Change in surrounding environment' },
            { label: 'Detection', detail: 'Sensors register the shift' },
            { label: 'Response', detail: 'Coordinated adjustment activates' },
            { label: 'Equilibrium', detail: 'Healthy balance is restored' },
          ],
        }),
      },
      {
        kicker: 'Edge Cases & Pitfalls',
        title: `Common Misconceptions in ${cleanTopic.slice(0, 26)}`,
        subtitle: 'Where confusion happens and how to avoid it',
        visualType: 'metric-grid',
        buildNarration: (t, sn) =>
          `One of the fastest ways to deepen your command of ${t} is spotting where learners commonly mix up similar terms or overlook boundary conditions. ${sn ? sn.slice(0, 165) : `Separating cause from correlation prevents classic mistakes.`}`,
        buildData: () => ({
          metrics: [
            { value: 'Cause ≠ Effect', label: 'Trace direction carefully' },
            { value: 'Edge Limits', label: 'Watch threshold conditions' },
            { value: 'Context', label: 'Check underlying assumptions' },
          ],
        }),
      },
      {
        kicker: 'Mastery Synthesis',
        title: `Full Recap: ${cleanTopic.slice(0, 42)}`,
        subtitle: 'Bringing every chapter together into one unified picture',
        visualType: 'metric-grid',
        buildNarration: (t) =>
          `To bring together everything we covered on ${t}: anchor the foundational definitions, walk cleanly through the core mechanism, remember the key regulatory feedback loops, and test yourself with concrete examples.`,
        buildData: () => ({
          metrics: [
            { value: `${Math.max(1, Math.round(safeTargetSec / 60))} min`, label: 'Full lesson runtime' },
            { value: `${targetSceneCount} Chapters`, label: 'Complete topic arc' },
            { value: 'Ready', label: 'Review, pin notes & export' },
          ],
        }),
      },
    ];

    const needed = Math.max(targetSceneCount, minRequiredScenes);
    while (scenes.length < needed) {
      const idx = scenes.length;
      const bp =
        idx === needed - 1
          ? chapterBlueprints[chapterBlueprints.length - 1]
          : chapterBlueprints[idx % (chapterBlueprints.length - 1)];
      const src = sourceSnippets[idx % Math.max(1, sourceSnippets.length)];
      const extraData = bp.buildData(cleanTopic, src?.domain || 'Study Reference', src?.text);
      scenes.push({
        id: `scene-${idx + 1}`,
        title:
          idx >= chapterBlueprints.length
            ? `${bp.title} — Part ${Math.floor(idx / chapterBlueprints.length) + 1}`
            : bp.title,
        kicker: `${String(idx + 1).padStart(2, '0')} · ${bp.kicker}`.slice(0, 38),
        subtitle: bp.subtitle,
        durationSec: defaultSceneSec,
        narration: bp.buildNarration(cleanTopic, src?.text),
        visualType: bp.visualType,
        accentColor: palette[idx % palette.length],
        sourceAttribution: src?.domain || undefined,
        ...extraData,
      });
    }
  }

  scenes.forEach((sc, i) => {
    sc.id = `scene-${i + 1}`;
  });

  const rawTotal = scenes.reduce((sum, sc) => sum + (Number(sc.durationSec) || defaultSceneSec), 0);
  if (rawTotal > 0 && Math.abs(rawTotal - safeTargetSec) > Math.max(5, safeTargetSec * 0.03)) {
    const scale = safeTargetSec / rawTotal;
    scenes.forEach((sc) => {
      sc.durationSec = Math.max(
        6,
        Math.min(36, Math.round((Number(sc.durationSec) || defaultSceneSec) * scale))
      );
    });
    let diff = safeTargetSec - scenes.reduce((sum, sc) => sum + sc.durationSec, 0);
    let cursor = 0;
    let safety = 0;
    while (diff !== 0 && safety < 500) {
      const sc = scenes[cursor % scenes.length];
      if (diff > 0 && sc.durationSec < 36) {
        sc.durationSec += 1;
        diff -= 1;
      } else if (diff < 0 && sc.durationSec > 6) {
        sc.durationSec -= 1;
        diff += 1;
      }
      cursor++;
      safety++;
    }
  }

  return {
    id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(parsed?.title || fallbackTopic).slice(0, 84),
    topic: fallbackTopic,
    style,
    summary: String(
      parsed?.summary ||
        `${Math.max(1, Math.round(safeTargetSec / 60))}-minute full chaptered ${style} study video on ${fallbackTopic}`
    ).slice(0, 220),
    musicMood: (['ambient', 'upbeat', 'editorial', 'cinematic'].includes(parsed?.musicMood || '')
      ? parsed.musicMood
      : 'editorial') as 'ambient' | 'upbeat' | 'editorial' | 'cinematic',
    scenes,
    sources: webSources.slice(0, 6),
    createdAt: Date.now(),
  };
}
