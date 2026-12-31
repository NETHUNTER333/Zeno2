import { ExamAgentStore } from './examAgentStore';
import { KnowledgeVaultStore } from './growthStore';
import { SavedItemsStore } from './savedItemsStore';

export type StudyTopicKey =
  | 'CurrentAffairs'
  | 'ExamAlerts'
  | 'OrganicChemistry'
  | 'Physics'
  | 'Calculus'
  | 'Python'
  | 'CSandGATE'
  | 'Biology'
  | 'Science'
  | 'Tech'
  | 'History';

export interface StudyTopicChip {
  id: StudyTopicKey;
  label: string;
  shortDesc: string;
}

export const STUDY_TOPIC_LIST: StudyTopicChip[] = [
  { id: 'CurrentAffairs', label: '#CurrentAffairs', shortDesc: 'Editorials & daily policy briefs' },
  { id: 'ExamAlerts', label: '#ExamAlerts', shortDesc: 'Admissions, scholarships & notices' },
  { id: 'Python', label: '#Python', shortDesc: 'Coding, engineering & AI tools' },
  { id: 'CSandGATE', label: '#CSandGATE', shortDesc: 'Algorithms, OS, DBMS & networks' },
  { id: 'Physics', label: '#Physics', shortDesc: 'Mechanics, EM & intuition' },
  { id: 'OrganicChemistry', label: '#OrganicChemistry', shortDesc: 'Mechanisms & reactions' },
  { id: 'Calculus', label: '#Calculus', shortDesc: 'Linear algebra, proofs & visual math' },
  { id: 'Science', label: '#Science', shortDesc: 'Research breakthroughs & STEM' },
  { id: 'Biology', label: '#Biology', shortDesc: 'Cells, physiology & life sciences' },
  { id: 'Tech', label: '#Tech', shortDesc: 'Software & industry shifts' },
  { id: 'History', label: '#History', shortDesc: 'World history, civics & timelines' },
];

export type MicroThreadFormat = 'flashcard' | 'cheatsheet' | 'prompt';

export interface FlashcardThreadItem {
  id: string;
  format: 'flashcard';
  topic: string;
  title: string;
  question: string;
  hint?: string;
  steps: Array<{ label: string; text: string }>;
  answer: string;
  mastered?: boolean;
  needsReview?: boolean;
  createdAt: number;
}

export interface CheatSheetCarouselItem {
  id: string;
  format: 'cheatsheet';
  topic: string;
  title: string;
  subtitle: string;
  slides: Array<{ label: string; formulaOrTerm: string; explanation: string }>;
  createdAt: number;
}

export interface DailyStudyPromptItem {
  id: string;
  format: 'prompt';
  topic: string;
  title: string;
  prompt: string;
  actionTip: string;
  sourceNote?: string;
  createdAt: number;
}

export type MicroLearningThread =
  | FlashcardThreadItem
  | CheatSheetCarouselItem
  | DailyStudyPromptItem;

export interface SavedStudyNote {
  id: string;
  kind: 'note' | 'flashcard';
  title: string;
  topic: string;
  front?: string;
  body: string;
  sourceUrl?: string;
  sourceLabel?: string;
  timestampSec?: number;
  createdAt: number;
}

interface StudyFeedState {
  selectedTopics: string[];
  dailyCap: number;
  readDate: string;
  readItemIds: string[];
  pomodoroSessionsToday: number;
  savedNotes: SavedStudyNote[];
  customMicroThreads: MicroLearningThread[];
  masteredThreadIds: string[];
}

const STORAGE_KEY = 'kinich_study_feed_v1';
const UPDATE_EVENT = 'kinich-study-feed-updated';

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const STARTER_MICRO_THREADS: MicroLearningThread[] = [
  {
    id: 'starter-fc-orgchem-sn2',
    format: 'flashcard',
    topic: 'OrganicChemistry',
    title: 'SN1 vs SN2 Solvent Selection',
    question: 'Why does switching from water to DMSO dramatically speed up the reaction CH3Br + CN- -> CH3CN + Br-?',
    hint: 'Think about how protic vs polar aprotic solvents interact with the nucleophile.',
    steps: [
      { label: 'Step 1 · Identify mechanism', text: 'CH3Br is a methyl halide with a strong nucleophile (CN-), so it proceeds through a concerted SN2 reaction.' },
      { label: 'Step 2 · Solvent effect in water', text: 'Water is polar protic: hydrogen bonds form a tight solvation cage around CN-, raising activation energy.' },
      { label: 'Step 3 · Solvent effect in DMSO', text: 'DMSO is polar aprotic: it solvates the counter-cation (Na+/K+) while leaving CN- bare and highly reactive.' },
    ],
    answer: 'Polar aprotic solvents like DMSO leave CN- unsolvated, lowering Ea and accelerating SN2 rate orders of magnitude.',
    createdAt: 1,
  },
  {
    id: 'starter-cs-calculus',
    format: 'cheatsheet',
    topic: 'Calculus',
    title: 'Core Derivatives & Integration Rules',
    subtitle: '5-card quick revision deck',
    slides: [
      { label: '01 · Power Rule', formulaOrTerm: 'd/dx (x^n) = n x^(n-1)', explanation: 'Works for any real exponent n; reverse it by adding 1 to the power and dividing.' },
      { label: '02 · Chain Rule', formulaOrTerm: "d/dx f(g(x)) = f'(g(x)) · g'(x)", explanation: 'Differentiate the outer function at the inner input, then multiply by the inner derivative.' },
      { label: '03 · Product Rule', formulaOrTerm: "(uv)' = u'v + uv'", explanation: 'Take turns differentiating each factor while holding the other steady.' },
      { label: '04 · Integration by Parts', formulaOrTerm: '∫ u dv = uv - ∫ v du', explanation: 'Choose u using LIATE: Log, Inverse trig, Algebraic, Trig, Exponential.' },
      { label: '05 · Fundamental Theorem', formulaOrTerm: '∫[a,b] f(x) dx = F(b) - F(a)', explanation: 'Connects accumulated area directly to any antiderivative F of f.' },
    ],
    createdAt: 2,
  },
  {
    id: 'starter-fc-python-mut',
    format: 'flashcard',
    topic: 'Python',
    title: 'Mutable Default Arguments Trap',
    question: 'What prints when you call append_item(1) then append_item(2) for: def append_item(x, buf=[]): buf.append(x); return buf?',
    hint: 'When does Python evaluate default parameter expressions?',
    steps: [
      { label: 'Step 1 · Definition time', text: 'Python evaluates buf=[] once when the def statement executes, not on each function call.' },
      { label: 'Step 2 · First call', text: 'append_item(1) mutates that single shared list object and returns [1].' },
      { label: 'Step 3 · Fix pattern', text: 'Use buf=None and initialize if buf is None: buf = [] inside the function body.' },
    ],
    answer: 'It prints [1] then [1, 2] because the default list is shared across every call.',
    createdAt: 3,
  },
  {
    id: 'starter-cs-history-modern',
    format: 'cheatsheet',
    topic: 'History',
    title: 'Modern Indian Freedom Timeline',
    subtitle: 'High-yield exam milestones',
    slides: [
      { label: '1919 · Rowlatt & Jallianwala', formulaOrTerm: 'March–April 1919', explanation: 'Protest against detention without trial culminated in the Amritsar tragedy and reshaped national politics.' },
      { label: '1920–22 · Non-Cooperation', formulaOrTerm: '1920 – Feb 1922', explanation: 'Mass boycott of schools, courts, and foreign cloth; withdrawn after the Chauri Chaura incident.' },
      { label: '1930 · Civil Disobedience', formulaOrTerm: 'Dandi Salt March', explanation: '240-mile march from Sabarmati to Dandi directly challenged the British salt monopoly.' },
      { label: '1942 · Quit India Movement', formulaOrTerm: 'August 8, 1942', explanation: 'Launched at Bombay with the "Do or Die" call demanding an immediate end to colonial rule.' },
      { label: '1947–50 · Constitution', formulaOrTerm: 'Aug 15, 1947 / Jan 26, 1950', explanation: 'Independence followed by adoption of the Constitution drafted by the Constituent Assembly.' },
    ],
    createdAt: 4,
  },
  {
    id: 'starter-fc-physics-emf',
    format: 'flashcard',
    topic: 'Physics',
    title: 'Lenz Law Direction Check',
    question: 'A bar magnet falls north-pole down toward a horizontal copper ring. Which way does the induced current flow as viewed from above?',
    hint: 'Induced current creates a magnetic field opposing the change in flux.',
    steps: [
      { label: 'Step 1 · Flux change', text: 'Downward magnetic flux through the ring increases as the north pole approaches.' },
      { label: 'Step 2 · Opposing field', text: 'By Lenz Law, the ring produces an upward magnetic field (north pole facing up) to repel the falling magnet.' },
      { label: 'Step 3 · Right-hand curl', text: 'Thumb pointing up makes your fingers curl counterclockwise when viewed from above.' },
    ],
    answer: 'Counterclockwise from above, creating an upward north pole that slows the falling magnet.',
    createdAt: 5,
  },
  {
    id: 'starter-cs-csgate-time',
    format: 'cheatsheet',
    topic: 'CSandGATE',
    title: 'Algorithm Time Complexity Sheet',
    subtitle: 'Average vs worst-case quick scan',
    slides: [
      { label: 'Binary Search', formulaOrTerm: 'O(log n) / Space O(1)', explanation: 'Requires sorted input; halves the search interval every comparison.' },
      { label: 'Merge Sort', formulaOrTerm: 'O(n log n) / Space O(n)', explanation: 'Stable divide-and-conquer sort with guaranteed worst-case bounds.' },
      { label: 'Quick Sort', formulaOrTerm: 'Avg O(n log n) · Worst O(n^2)', explanation: 'In-place partitioning; randomized pivot avoids degraded sorted inputs.' },
      { label: 'Dijkstra (Min-Heap)', formulaOrTerm: 'O((V + E) log V)', explanation: 'Shortest path for non-negative edge weights using a priority queue.' },
      { label: 'BFS / DFS', formulaOrTerm: 'O(V + E)', explanation: 'BFS finds shortest unweighted paths; DFS detects cycles and topological order.' },
    ],
    createdAt: 6,
  },
  {
    id: 'starter-cs-biology-cell',
    format: 'cheatsheet',
    topic: 'Biology',
    title: 'ATP Yield & Cellular Respiration',
    subtitle: '4 stages at a glance',
    slides: [
      { label: '01 · Glycolysis', formulaOrTerm: 'Cytoplasm · Net 2 ATP', explanation: 'Splits 6C glucose into two 3C pyruvate molecules plus 2 NADH; requires no oxygen.' },
      { label: '02 · Link Reaction', formulaOrTerm: 'Mitochondrial Matrix', explanation: 'Converts each pyruvate into Acetyl-CoA, releasing CO2 and generating NADH.' },
      { label: '03 · Krebs Cycle', formulaOrTerm: '2 GTP, 6 NADH, 2 FADH2', explanation: 'Oxidizes Acetyl-CoA completely per glucose turn to feed electron carriers.' },
      { label: '04 · Oxidative Phosph.', formulaOrTerm: 'Inner Membrane · ~28–32 ATP', explanation: 'Proton gradient drives ATP synthase using oxygen as the final electron acceptor.' },
    ],
    createdAt: 7,
  },
  {
    id: 'starter-cs-current-terms',
    format: 'cheatsheet',
    topic: 'CurrentAffairs',
    title: 'Key Economics & Policy Terms',
    subtitle: 'Frequently tested editorial vocabulary',
    slides: [
      { label: 'Repo Rate', formulaOrTerm: 'Central Bank Lending Rate', explanation: 'Raising repo cools inflation by making borrowing costlier; cutting stimulates demand.' },
      { label: 'Fiscal Deficit', formulaOrTerm: 'Total Expenditure - Total Receipts*', explanation: 'Excludes borrowings; measures how much government spending exceeds non-debt revenue.' },
      { label: 'CPI vs WPI', formulaOrTerm: 'Retail vs Wholesale Basket', explanation: 'CPI tracks consumer goods & services; WPI tracks bulk factory-gate prices.' },
      { label: 'Current Account', formulaOrTerm: 'Trade + Services + Remittances', explanation: 'Tracks net flows of goods, services, and income across borders.' },
    ],
    createdAt: 8,
  },
];

function createDefaultState(): StudyFeedState {
  return {
    selectedTopics: ['CurrentAffairs', 'ExamAlerts', 'Python', 'Physics'],
    dailyCap: 12,
    readDate: todayKey(),
    readItemIds: [],
    pomodoroSessionsToday: 0,
    savedNotes: [],
    customMicroThreads: [],
    masteredThreadIds: [],
  };
}

function readState(): StudyFeedState {
  if (typeof window === 'undefined') return createDefaultState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw) as Partial<StudyFeedState>;
    const today = todayKey();
    const sameDay = parsed.readDate === today;
    return {
      selectedTopics:
        Array.isArray(parsed.selectedTopics) && parsed.selectedTopics.length > 0
          ? parsed.selectedTopics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 12)
          : ['CurrentAffairs', 'ExamAlerts', 'Python', 'Physics'],
      dailyCap: Math.min(15, Math.max(10, Number(parsed.dailyCap) || 12)),
      readDate: today,
      readItemIds: sameDay && Array.isArray(parsed.readItemIds) ? parsed.readItemIds.slice(0, 100) : [],
      pomodoroSessionsToday: sameDay ? Math.max(0, Number(parsed.pomodoroSessionsToday) || 0) : 0,
      savedNotes: Array.isArray(parsed.savedNotes) ? parsed.savedNotes.slice(0, 200) : [],
      customMicroThreads: Array.isArray(parsed.customMicroThreads) ? parsed.customMicroThreads.slice(0, 40) : [],
      masteredThreadIds: Array.isArray(parsed.masteredThreadIds) ? parsed.masteredThreadIds.slice(0, 200) : [],
    };
  } catch {
    return createDefaultState();
  }
}

function writeState(next: StudyFeedState): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  }
}

export function onStudyFeedUpdated(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(UPDATE_EVENT, listener);
  return () => window.removeEventListener(UPDATE_EVENT, listener);
}

export function getDailyStudyPrompt(): DailyStudyPromptItem {
  const dayIndex = Math.floor(Date.now() / 86_400_000);
  try {
    const ov = ExamAgentStore.getRetentionOverview();
    if (ov.weakTopics.length > 0) {
      const topWeak = ov.weakTopics[0];
      return {
        id: `daily-prompt-${todayKey()}`,
        format: 'prompt',
        topic: topWeak.topic,
        title: `Spaced-Repetition Check · ${topWeak.topic}`,
        prompt: `Your retention on ${topWeak.topic} is ${topWeak.retentionPct}% with ${ov.dueNowCount} items due. Write down 3 core ideas from memory before opening your notes.`,
        actionTip: 'Active recall works best when you struggle for 30 seconds before peeking at the answer.',
        sourceNote: 'Pulled from your Exam Agent progress',
        createdAt: Date.now(),
      };
    }
  } catch {
    // Fall back to rotating daily prompt
  }

  const prompts = [
    {
      topic: 'Study Method',
      title: 'Daily Study Prompt · Feynman Reset',
      prompt: 'Pick one concept you read yesterday and explain it out loud in 4 simple sentences as if teaching a 12-year-old.',
      actionTip: 'Wherever you pause or use jargon marks the exact gap worth reviewing today.',
    },
    {
      topic: 'Study Method',
      title: 'Daily Study Prompt · Two-Minute Recall',
      prompt: 'Close all tabs, grab a blank sheet, and jot down every formula, definition, or date you remember from your last session.',
      actionTip: 'Check your notes afterward in a different color so gaps stand out immediately.',
    },
    {
      topic: 'Study Method',
      title: 'Daily Study Prompt · Interleave One Question',
      prompt: 'Before starting today’s new chapter, solve 1 mixed practice problem from a topic you studied 7 days ago.',
      actionTip: 'Spaced switching forces your brain to choose the method, not just repeat a pattern.',
    },
  ];
  const pick = prompts[dayIndex % prompts.length];
  return {
    id: `daily-prompt-${todayKey()}`,
    format: 'prompt',
    topic: pick.topic,
    title: pick.title,
    prompt: pick.prompt,
    actionTip: pick.actionTip,
    createdAt: Date.now(),
  };
}

export const StudyFeedStore = {
  getState(): StudyFeedState {
    return readState();
  },

  toggleTopic(topicId: string): StudyFeedState {
    const s = readState();
    const exists = s.selectedTopics.includes(topicId);
    const nextTopics = exists
      ? s.selectedTopics.length > 1
        ? s.selectedTopics.filter((t) => t !== topicId)
        : s.selectedTopics
      : [...s.selectedTopics, topicId].slice(0, 12);
    const next = { ...s, selectedTopics: nextTopics };
    writeState(next);
    return next;
  },

  setDailyCap(cap: number): StudyFeedState {
    const s = readState();
    const next = { ...s, dailyCap: Math.min(15, Math.max(10, Math.round(cap))) };
    writeState(next);
    return next;
  },

  markItemRead(itemId: string): StudyFeedState {
    const s = readState();
    if (s.readItemIds.includes(itemId)) return s;
    const next = { ...s, readItemIds: [...s.readItemIds, itemId] };
    writeState(next);
    return next;
  },

  resetTodayProgress(): StudyFeedState {
    const s = readState();
    const next = { ...s, readItemIds: [] };
    writeState(next);
    return next;
  },

  incrementPomodoro(): StudyFeedState {
    const s = readState();
    const next = { ...s, pomodoroSessionsToday: s.pomodoroSessionsToday + 1 };
    writeState(next);
    return next;
  },

  setThreadMastered(threadId: string, mastered: boolean): StudyFeedState {
    const s = readState();
    const set = new Set(s.masteredThreadIds);
    if (mastered) set.add(threadId);
    else set.delete(threadId);
    const next = { ...s, masteredThreadIds: Array.from(set) };
    writeState(next);
    return next;
  },

  addCustomMicroThread(thread: MicroLearningThread): StudyFeedState {
    const s = readState();
    const next = { ...s, customMicroThreads: [thread, ...s.customMicroThreads].slice(0, 40) };
    writeState(next);
    return next;
  },

  getAllMicroThreads(selectedTopics: string[]): MicroLearningThread[] {
    const s = readState();
    const daily = getDailyStudyPrompt();
    const pool = [...s.customMicroThreads, ...STARTER_MICRO_THREADS];
    const topicSet = new Set(selectedTopics.map((t) => t.toLowerCase()));
    const filtered = pool.filter((item) => topicSet.size === 0 || topicSet.has(item.topic.toLowerCase()));
    return [daily, ...(filtered.length > 0 ? filtered : pool.slice(0, 4))];
  },

  saveNoteOrFlashcard(input: {
    kind: 'note' | 'flashcard';
    title: string;
    topic: string;
    front?: string;
    body: string;
    sourceUrl?: string;
    sourceLabel?: string;
    timestampSec?: number;
  }): SavedStudyNote {
    const s = readState();
    const created: SavedStudyNote = {
      id: makeId(input.kind === 'flashcard' ? 'sfc' : 'snote'),
      kind: input.kind,
      title: input.title.trim().slice(0, 180),
      topic: input.topic.trim().slice(0, 60) || 'General',
      front: input.front?.trim().slice(0, 400),
      body: input.body.trim().slice(0, 4000),
      sourceUrl: input.sourceUrl,
      sourceLabel: input.sourceLabel,
      timestampSec: input.timestampSec,
      createdAt: Date.now(),
    };
    const next = { ...s, savedNotes: [created, ...s.savedNotes].slice(0, 200) };
    writeState(next);

    // Mirror into main app's Bookmarks (Firestore + localStorage)
    const safeUrl =
      created.sourceUrl && /^https?:\/\//i.test(created.sourceUrl)
        ? created.sourceUrl
        : `note://study-${created.id}`;
    void SavedItemsStore.saveItem({
      id: created.id,
      kind: input.kind === 'flashcard' ? 'note' : undefined,
      title: input.kind === 'flashcard' ? `[Flashcard] ${created.title}` : created.title,
      url: safeUrl,
      text: created.front ? `Q: ${created.front}\n\nA: ${created.body}` : created.body,
      notes: created.sourceLabel ? `Saved from ${created.sourceLabel}` : 'Saved from Study Feed',
      tags: ['study-feed', input.kind, created.topic.toLowerCase()],
    }).catch(() => {});

    // Mirror into main app's Knowledge Vault when user is signed in & within quota
    try {
      if (!KnowledgeVaultStore.isGuest() && KnowledgeVaultStore.canSaveToVault().allowed) {
        KnowledgeVaultStore.saveItem({
          id: created.id,
          title: created.title,
          content: created.front ? `**Question:** ${created.front}\n\n**Answer:** ${created.body}` : created.body,
          subject: created.topic,
          chapter: input.kind === 'flashcard' ? 'Study Flashcards' : 'Study Feed Notes',
          tags: ['study-feed', input.kind, created.topic.toLowerCase()],
          sourceType: 'note',
          sourceUrl: created.sourceUrl || '',
          skipSage: true,
        });
      }
    } catch {
      // Non-fatal: SavedStudyNote & SavedItemsStore retain the item
    }

    return created;
  },

  deleteSavedNote(id: string): StudyFeedState {
    const s = readState();
    const next = { ...s, savedNotes: s.savedNotes.filter((n) => n.id !== id) };
    writeState(next);
    return next;
  },
};
