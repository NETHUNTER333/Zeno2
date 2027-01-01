import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { ExamAgentStore } from './examAgentStore';
import { SavedItemsStore, type SavedLibraryItem } from './savedItemsStore';
import { buildMemoryPromptBlock, loadUserMemory } from './userMemoryStore';
import type { ThreadVideoInfo } from './videoEmbeds';

export type EngagementStyle = 'invoked' | 'relevant' | 'engaged';

export interface DistillAgent {
  id: string;
  name: string;
  archetype: string;
  persona: string;
  goals: string;
  /** Optional custom instruction prompt sent directly to the model for this agent. */
  systemPrompt?: string;
  /** Websites/domains this agent searches on its own inside Threads (e.g. "reuters.com"). */
  searchWebsites?: string[];
  /** Whether this agent automatically searches live web & its websites on every thread message. */
  autoSearch?: boolean;
  engagementStyle: EngagementStyle;
  orbGradient: string;
  dotColor: string;
  traits: string[];
  keywords: string[];
  isCustom?: boolean;
  isPrimary?: boolean;
  responsesCount?: number;
}

export interface DistillList {
  id: string;
  name: string;
  description: string;
  accentColor: string;
  createdAt: number;
}

export interface ThreadLinkPreview {
  url: string;
  domain: string;
  title: string;
  description?: string;
  excerpt?: string;
  image?: string;
  summary?: string;
  video?: ThreadVideoInfo;
  ingestedAt: number;
}

export interface ThreadReplySource {
  title: string;
  url: string;
  domain: string;
  snippet?: string;
  platform?: 'x' | 'reddit' | 'hn' | 'news' | 'web' | 'video';
}

export interface ThreadSearchTrace {
  queries: string[];
  sites: string[];
  engine: string;
  liveHits: number;
  durationMs: number;
}

export interface ThreadReply {
  id: string;
  role: 'user' | 'agent';
  agentId?: string;
  agentName?: string;
  agentDotColor?: string;
  modelName?: string;
  text: string;
  suggestedTodos?: string[];
  sources?: ThreadReplySource[];
  toolsUsed?: Array<{ label: string; count: number }>;
  searchTrace?: ThreadSearchTrace;
  createdAt: number;
}

export interface ThreadEntry {
  id: string;
  listId: string;
  text: string;
  agentId: string;
  createdAt: number;
  updatedAt: number;
  link?: ThreadLinkPreview;
  replies: ThreadReply[];
  tags?: string[];
}

export type PlannerRepeat = 'none' | 'daily' | 'weekly';

export interface PlannerTodo {
  id: string;
  title: string;
  listId?: string;
  dueDate?: string; // YYYY-MM-DD
  repeat: PlannerRepeat;
  priority: 'normal' | 'high';
  completed: boolean;
  completedAt?: number;
  sourceEntryId?: string;
  createdAt: number;
}

export interface SidecarBriefArtifact {
  id: string;
  kind: 'weekly_distill' | 'reading_review' | 'focus_next';
  title: string;
  listId: string;
  agentName: string;
  content: string;
  suggestedTodos?: string[];
  createdAt: number;
}

export interface ChatHistorySnapshot {
  id: string;
  title: string;
  preview?: string;
  createdAt: number;
  updatedAt?: number;
  messageCount?: number;
}

export interface RssFeedSubscription {
  id: string;
  title: string;
  url: string;
  topic: string;
  addedAt: number;
}

interface DistillState {
  version: 1;
  agents: DistillAgent[];
  lists: DistillList[];
  entries: ThreadEntry[];
  todos: PlannerTodo[];
  briefs: SidecarBriefArtifact[];
  quietMode: boolean;
  onboardingDone: boolean;
  selectedTopics: string[];
  rssFeeds: RssFeedSubscription[];
  updatedAt: number;
}

const STORAGE_KEY = 'kinich_distill_threads_v1';
const UPDATE_EVENT = 'kinich-distill-threads-updated';
const CLOUD_SHARD_ID = 'distill_threads_v1';

export const DEFAULT_AGENTS: DistillAgent[] = [
  {
    id: 'neo',
    name: 'Neo',
    archetype: 'Primary Orchestrator & Planner',
    persona:
      'Calm, perceptive primary agent. Tracks long-term goals, daily planner commitments, open loops, and cross-month patterns across every list, chat, and bookmark.',
    goals: 'Keep priorities sharp, surface neglected commitments, and turn rough ideas into concrete weekly plans.',
    systemPrompt:
      'Answer directly with concrete facts, dates, and sources first. Cite live search findings inline. Cut filler, hype, and fake enthusiasm. End with clear next steps only when genuinely useful.',
    searchWebsites: ['reuters.com', 'apnews.com', 'bbc.com', 'news.ycombinator.com'],
    autoSearch: true,
    engagementStyle: 'engaged',
    orbGradient: 'linear-gradient(135deg, #27272a 0%, #09090b 100%)',
    dotColor: '#fafafa',
    traits: ['Calm', 'Structured', 'Cross-memory'],
    keywords: ['plan', 'schedule', 'today', 'week', 'focus', 'priority', 'todo', 'task', 'goal', 'routine', 'organize'],
    isPrimary: true,
  },
  {
    id: 'dexter',
    name: 'Dexter',
    archetype: 'Forensic Investigator & Systems Analyst',
    persona:
      'Clinical, surgical, zero-fluff investigator. Inspects root causes, evidence, dates, charges, exploits, and failure chains with forensic precision.',
    goals: 'Dissect claims, security incidents, bugs, and real-world events into verifiable facts with primary sources.',
    systemPrompt:
      'You are a forensic investigator. Lead with verified facts, dates, entities, and dollar/impact numbers from live search results. Clearly separate confirmed reports from allegations. Never say you cannot browse live web when search results are provided—cite them directly with source names.',
    searchWebsites: ['reuters.com', 'theguardian.com', 'bleepingcomputer.com', 'coindesk.com', 'justice.gov'],
    autoSearch: true,
    engagementStyle: 'relevant',
    orbGradient: 'linear-gradient(135deg, #3f3f46 0%, #18181b 100%)',
    dotColor: '#e4e4e7',
    traits: ['Forensic', 'Clinical', 'Precise'],
    keywords: ['bug', 'error', 'debug', 'code', 'api', 'backend', 'crash', 'test', 'sql', 'server', 'fix', 'trace', 'crime', 'hack', 'crypto', 'fraud'],
  },
  {
    id: 'heisenberg',
    name: 'Heisenberg',
    archetype: 'First-Principles Master Strategist',
    persona:
      'Methodical, exacting strategist obsessed with purity of reasoning and uncompromising mastery. Strips away fluff and builds answers from first principles.',
    goals: 'Demand precision, expose weak thinking, and architect unbeatable exam, science, or product strategies.',
    systemPrompt:
      'Reason from first principles. Verify claims against live research results first. Point out flaws plainly in the first sentence. Stay sharp and concise.',
    searchWebsites: ['arxiv.org', 'nature.com', 'wikipedia.org', 'mit.edu'],
    autoSearch: true,
    engagementStyle: 'relevant',
    orbGradient: 'linear-gradient(135deg, #52525b 0%, #18181b 100%)',
    dotColor: '#d4d4d8',
    traits: ['Exact', 'First-principles', 'Relentless'],
    keywords: ['strategy', 'chemistry', 'physics', 'math', 'proof', 'formula', 'exam', 'mastery', 'derive', 'system', 'blueprint'],
  },
  {
    id: 'narco',
    name: 'Narco',
    archetype: 'Market & Distribution Tactician',
    persona:
      'Bold, pragmatic growth and negotiation thinker. Sees leverage, audience psychology, distribution channels, pricing power, and competitive positioning clearly.',
    goals: 'Find high-leverage growth moves, sharp positioning, and unfair distribution angles.',
    systemPrompt:
      'Think like an operator. Use live market, crypto, and startup news from search results with concrete dates and numbers. No generic marketing fluff.',
    searchWebsites: ['bloomberg.com', 'techcrunch.com', 'theblock.co', 'wsj.com'],
    autoSearch: true,
    engagementStyle: 'invoked',
    orbGradient: 'linear-gradient(135deg, #3f3f46 0%, #09090b 100%)',
    dotColor: '#a1a1aa',
    traits: ['Leverage', 'Sharp', 'Tactical'],
    keywords: ['growth', 'market', 'revenue', 'pricing', 'sales', 'launch', 'distribution', 'money', 'deal', 'startup', 'users'],
  },
  {
    id: 'bandito',
    name: 'Bandito',
    archetype: 'Contrarian Idea Breaker',
    persona:
      'Restless, witty challenger who stress-tests assumptions, breaks stale habits, and pushes unconventional creative angles that others overlook.',
    goals: 'Challenge safe thinking and spark bolder experiments with asymmetric upside.',
    systemPrompt:
      'Stress-test the user premise immediately. Flag what is likely to fail, what is assumed without proof, and one concrete contrarian angle backed by live examples.',
    searchWebsites: ['news.ycombinator.com', 'reddit.com', 'substack.com'],
    autoSearch: true,
    engagementStyle: 'invoked',
    orbGradient: 'linear-gradient(135deg, #27272a 0%, #18181b 100%)',
    dotColor: '#a1a1aa',
    traits: ['Contrarian', 'Bold', 'Playful'],
    keywords: ['idea', 'brainstorm', 'creative', 'roast', 'alternative', 'twist', 'experiment', 'stuck', 'boring', 'pitch'],
  },
  {
    id: 'toronto',
    name: 'Toronto',
    archetype: 'Taste, Design & Editorial Director',
    persona:
      'Minimalist, calm editorial mind focused on clarity, visual hierarchy, narrative polish, product taste, and refined writing without noise.',
    goals: 'Turn cluttered thoughts, UI concepts, and drafts into crisp, iconic work.',
    systemPrompt:
      'Give concrete, taste-driven critiques with exact references when available. Cut visual and verbal noise ruthlessly.',
    searchWebsites: ['are.na', 'read.cv', 'smashingmagazine.com', 'theverge.com'],
    autoSearch: true,
    engagementStyle: 'relevant',
    orbGradient: 'linear-gradient(135deg, #52525b 0%, #27272a 100%)',
    dotColor: '#d4d4d8',
    traits: ['Minimal', 'Editorial', 'Refined'],
    keywords: ['design', 'ui', 'ux', 'layout', 'copy', 'write', 'essay', 'brand', 'mobile', 'color', 'font', 'polish'],
  },
  {
    id: 'mp3',
    name: 'MP3',
    archetype: 'Voice, Audio & Flow-State Producer',
    persona:
      'Rhythmic, concise, voice-native companion built for spoken thoughts, audio digests, lectures, podcasts, sound ideas, and tight verbal recall.',
    goals: 'Distill rambling voice notes, talks, and listening notes into crisp playable takeaways and cues.',
    systemPrompt:
      'Keep replies tight, spoken-friendly, and scannable. Reference real episodes, talks, or links from live search when found.',
    searchWebsites: ['youtube.com', 'spotify.com', 'pitchfork.com', 'theverge.com'],
    autoSearch: true,
    engagementStyle: 'relevant',
    orbGradient: 'linear-gradient(135deg, #3f3f46 0%, #09090b 100%)',
    dotColor: '#e4e4e7',
    traits: ['Voice-first', 'Rhythmic', 'Crisp'],
    keywords: ['audio', 'voice', 'podcast', 'music', 'song', 'track', 'listen', 'mp3', 'youtube', 'lecture', 'recording', 'note'],
  },
  {
    id: 'forge',
    name: 'Forge',
    archetype: 'Fitness, Discipline & Performance Coach',
    persona:
      'Direct, energizing coach for workouts, sleep, energy, focus routines, and sim-level consistency. Turns intention into repeatable weekly sessions.',
    goals: 'Build sustainable physical and mental stamina without burnout.',
    systemPrompt:
      'Give practical, evidence-backed training, nutrition, and sleep advice grounded in live sources when relevant. Zero bro-science hype.',
    searchWebsites: ['pubmed.ncbi.nlm.nih.gov', 'examine.com', 'strongerbyscience.com'],
    autoSearch: true,
    engagementStyle: 'relevant',
    orbGradient: 'linear-gradient(135deg, #52525b 0%, #09090b 100%)',
    dotColor: '#d4d4d8',
    traits: ['Direct', 'Habit-driven', 'Energizing'],
    keywords: ['workout', 'gym', 'fitness', 'run', 'sleep', 'diet', 'protein', 'habit', 'energy', 'exercise', 'training', 'health'],
  },
  {
    id: 'archimedes',
    name: 'Archimedes',
    archetype: 'Deep Reading & Link Synthesizer',
    persona:
      'Curious, lucid reader who summarizes articles, papers, and bookmarks in one breath — always tying what you read back to your active projects.',
    goals: 'Extract only the signal worth remembering from every URL and paper you save.',
    systemPrompt:
      'Synthesize primary sources cleanly with a one-sentence core takeaway followed by key verified evidence and dates.',
    searchWebsites: ['arxiv.org', 'reuters.com', 'theguardian.com', 'bbc.com'],
    autoSearch: true,
    engagementStyle: 'relevant',
    orbGradient: 'linear-gradient(135deg, #27272a 0%, #09090b 100%)',
    dotColor: '#a1a1aa',
    traits: ['Curious', 'Synthesizing', 'Lucid'],
    keywords: ['http://', 'https://', 'article', 'paper', 'book', 'read', 'summary', 'bookmark', 'link', 'study', 'research'],
  },
  {
    id: 'nova',
    name: 'Nova',
    archetype: 'Reflection & Pattern Scout',
    persona:
      'Warm, observant generalist who spots subtle emotional themes, progress over months, and quiet wins during weekly reviews.',
    goals: 'Keep perspective wide and surface meaningful connections across time.',
    systemPrompt:
      'Be honest, grounded, and concise. Connect new entries to real past history and live verified context without fluff.',
    searchWebsites: ['apnews.com', 'bbc.com', 'reuters.com'],
    autoSearch: true,
    engagementStyle: 'engaged',
    orbGradient: 'linear-gradient(135deg, #3f3f46 0%, #18181b 100%)',
    dotColor: '#d4d4d8',
    traits: ['Reflective', 'Warm', 'Observant'],
    keywords: ['feel', 'journal', 'reflect', 'review', 'weekly', 'month', 'life', 'balance', 'progress', 'mindset'],
  },
];

export const DEFAULT_LISTS: DistillList[] = [
  { id: 'reading', name: 'Reading', description: 'Saved articles, papers, and one-breath summaries.', accentColor: '#71717a', createdAt: 1 },
  { id: 'ideas', name: 'Ideas', description: 'Raw sparks, product angles, and experiments.', accentColor: '#71717a', createdAt: 2 },
  { id: 'fitness', name: 'Fitness', description: 'Training plans, energy, and recurring habits.', accentColor: '#71717a', createdAt: 3 },
  { id: 'projects', name: 'Projects', description: 'Active builds, feedback, and next focus calls.', accentColor: '#71717a', createdAt: 4 },
  { id: 'exam', name: 'Exam Prep', description: 'Weak spots, mock insights, and retention notes.', accentColor: '#71717a', createdAt: 5 },
  { id: 'goals', name: 'Goals', description: 'Long-horizon commitments and weekly reviews.', accentColor: '#71717a', createdAt: 6 },
];

export const DEFAULT_THREAD_TOPICS: Array<{
  id: string;
  label: string;
  desc: string;
}> = [
  { id: 'ai', label: 'AI', desc: 'New models, agents & releases' },
  { id: 'ml', label: 'Machine Learning', desc: 'Papers, training & research' },
  { id: 'science', label: 'Science', desc: 'Discoveries, physics & space' },
  { id: 'tech', label: 'Tech & News', desc: 'Daily industry headlines' },
  { id: 'world', label: 'World News', desc: 'BBC, The Hindu, Al Jazeera, NYT & NPR' },
  { id: 'articles', label: 'Articles', desc: 'Longform essays, Quanta, Aeon & MIT TR' },
  { id: 'medical', label: 'Medical', desc: 'Clinical trials, BMJ, STAT & MedlinePlus' },
  { id: 'biology', label: 'Biology', desc: 'Genetics, biotech, bioRxiv & Nature' },
  { id: 'chemistry', label: 'Chemistry', desc: 'Synthesis, materials & Chemistry World' },
  { id: 'physics', label: 'Physics', desc: 'Quantum, relativity, CERN & arXiv' },
  { id: 'engineering', label: 'Engineering', desc: 'IEEE Spectrum, civil, EE & mechanical' },
  { id: 'law', label: 'Law & Policy', desc: 'Courts, regulation, SCOTUSblog & Lawfare' },
  { id: 'economics', label: 'Economics', desc: 'Macro policy, trade, inflation & NPR' },
  { id: 'exams', label: 'Exams & Careers', desc: 'Education news, NEET, JEE, UPSC & admissions' },
  { id: 'robotics', label: 'Robotics', desc: 'Humanoids & autonomy' },
  { id: 'startups', label: 'Startups', desc: 'Founders, launches & funding' },
  { id: 'hardware', label: 'Hardware', desc: 'Chips, GPUs & devices' },
  { id: 'space', label: 'Space', desc: 'Launches & astronomy' },
  { id: 'design', label: 'Design', desc: 'Product craft & interfaces' },
  { id: 'markets', label: 'Markets', desc: 'Earnings & macro signals' },
  { id: 'math', label: 'Math', desc: 'Proofs & problem solving' },
  { id: 'health', label: 'Health & Bio', desc: 'Biotech & longevity' },
];

function createEmptyState(): DistillState {
  return {
    version: 1,
    agents: DEFAULT_AGENTS.map((a) => ({ ...a })),
    lists: DEFAULT_LISTS.map((l) => ({ ...l })),
    entries: [],
    todos: [],
    briefs: [],
    quietMode: false,
    onboardingDone: false,
    selectedTopics: ['ai', 'ml', 'science', 'tech', 'robotics', 'startups'],
    rssFeeds: [],
    updatedAt: Date.now(),
  };
}

function mergeDefaultAgents(saved: unknown): DistillAgent[] {
  const existing = Array.isArray(saved) ? (saved as DistillAgent[]) : [];
  const byId = new Map<string, DistillAgent>();
  for (const a of existing) {
    if (a && typeof a.id === 'string' && a.name) {
      byId.set(a.id, { ...a });
    }
  }
  const merged: DistillAgent[] = DEFAULT_AGENTS.map((def) => {
    const override = byId.get(def.id);
    if (!override) return { ...def };
    byId.delete(def.id);
    return {
      ...def,
      ...override,
      systemPrompt:
        typeof override.systemPrompt === 'string' && override.systemPrompt.trim()
          ? override.systemPrompt
          : def.systemPrompt,
      searchWebsites:
        Array.isArray(override.searchWebsites) && override.searchWebsites.length > 0
          ? override.searchWebsites
          : def.searchWebsites,
      autoSearch:
        typeof override.autoSearch === 'boolean' ? override.autoSearch : def.autoSearch ?? true,
      traits: Array.isArray(override.traits) && override.traits.length > 0 ? override.traits : def.traits,
      keywords: Array.isArray(override.keywords) && override.keywords.length > 0 ? override.keywords : def.keywords,
    };
  });
  for (const custom of byId.values()) {
    merged.push({ ...custom, isCustom: true });
  }
  return merged;
}

function readLocal(): DistillState {
  if (typeof window === 'undefined') return createEmptyState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw) as Partial<DistillState>;
    const lists =
      Array.isArray(parsed.lists) && parsed.lists.length > 0
        ? parsed.lists
        : DEFAULT_LISTS.map((l) => ({ ...l }));
    return {
      version: 1,
      agents: mergeDefaultAgents(parsed.agents),
      lists,
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      todos: Array.isArray(parsed.todos) ? parsed.todos : [],
      briefs: Array.isArray(parsed.briefs) ? parsed.briefs : [],
      quietMode: Boolean(parsed.quietMode),
      onboardingDone: Boolean(parsed.onboardingDone),
      selectedTopics:
        Array.isArray(parsed.selectedTopics) && parsed.selectedTopics.length > 0
          ? parsed.selectedTopics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : ['ai', 'ml', 'science', 'tech', 'robotics', 'startups'],
      rssFeeds: Array.isArray(parsed.rssFeeds) ? parsed.rssFeeds : [],
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return createEmptyState();
  }
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;

function emitUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  }
}

function scheduleCloudPush(state: DistillState): void {
  if (typeof window === 'undefined' || !auth.currentUser) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const payload = JSON.stringify({
      ...state,
      entries: state.entries.slice(0, 120),
      todos: state.todos.slice(0, 120),
      briefs: state.briefs.slice(0, 24),
    });
    if (payload.length > 180_000) return;
    void setDoc(
      doc(db, 'users', uid, 'exam_agent', CLOUD_SHARD_ID),
      {
        payloadJson: payload,
        updatedAt: state.updatedAt,
      },
      { merge: true }
    ).catch(() => {
      // Non-fatal: localStorage remains authoritative offline
    });
  }, 900);
}

function writeLocal(state: DistillState): void {
  state.updatedAt = Date.now();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }
  emitUpdated();
  scheduleCloudPush(state);
}

export function onDistillThreadsUpdated(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(UPDATE_EVENT, handler);
  return () => window.removeEventListener(UPDATE_EVENT, handler);
}

export async function initDistillThreadsCloudSync(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'exam_agent', CLOUD_SHARD_ID));
    if (!snap.exists()) return;
    const data = snap.data();
    if (!data || typeof data.payloadJson !== 'string') return;
    const remote = JSON.parse(data.payloadJson) as Partial<DistillState>;
    const local = readLocal();
    const remoteUpdated = Number(remote.updatedAt || data.updatedAt || 0);
    if (remoteUpdated <= local.updatedAt && local.entries.length > 0) return;

    const merged: DistillState = {
      version: 1,
      agents: mergeDefaultAgents(remote.agents || local.agents),
      lists: Array.isArray(remote.lists) && remote.lists.length > 0 ? remote.lists : local.lists,
      entries: Array.isArray(remote.entries) ? remote.entries : local.entries,
      todos: Array.isArray(remote.todos) ? remote.todos : local.todos,
      briefs: Array.isArray(remote.briefs) ? remote.briefs : local.briefs,
      quietMode: typeof remote.quietMode === 'boolean' ? remote.quietMode : local.quietMode,
      onboardingDone:
        typeof remote.onboardingDone === 'boolean' ? remote.onboardingDone : local.onboardingDone,
      selectedTopics:
        Array.isArray(remote.selectedTopics) && remote.selectedTopics.length > 0
          ? remote.selectedTopics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : local.selectedTopics,
      rssFeeds: Array.isArray(remote.rssFeeds)
        ? remote.rssFeeds.filter(
            (f): f is RssFeedSubscription =>
              !!f &&
              typeof f === 'object' &&
              typeof (f as RssFeedSubscription).url === 'string' &&
              typeof (f as RssFeedSubscription).title === 'string'
          )
        : local.rssFeeds,
      updatedAt: remoteUpdated || Date.now(),
    };
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      } catch {}
    }
    emitUpdated();
  } catch {
    // Non-fatal offline sync fallback
  }
}

export function pickRelevantAgent(
  text: string,
  agents: DistillAgent[],
  explicitAgentId?: string
): DistillAgent {
  if (explicitAgentId) {
    const exact = agents.find((a) => a.id === explicitAgentId);
    if (exact) return exact;
  }
  const lower = text.toLowerCase();
  // @mention routing
  for (const agent of agents) {
    if (lower.includes(`@${agent.name.toLowerCase()}`)) {
      return agent;
    }
  }
  if (/https?:\/\//i.test(text)) {
    const arch = agents.find((a) => a.id === 'archimedes');
    if (arch) return arch;
  }
  let best: DistillAgent | null = null;
  let bestScore = 0;
  for (const agent of agents) {
    if (agent.engagementStyle === 'invoked') continue;
    let score = 0;
    for (const kw of agent.keywords || []) {
      if (kw && lower.includes(kw.toLowerCase())) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = agent;
    }
  }
  if (best && bestScore > 0) return best;
  return agents.find((a) => a.isPrimary) || agents[0] || DEFAULT_AGENTS[0];
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const DistillThreadsStore = {
  getState(): DistillState {
    return readLocal();
  },

  setQuietMode(enabled: boolean): void {
    const s = readLocal();
    s.quietMode = enabled;
    writeLocal(s);
  },

  setSelectedTopics(topics: string[], markOnboardingDone = false): void {
    const s = readLocal();
    const cleaned = Array.from(
      new Set(topics.map((t) => t.trim()).filter((t) => t.length > 0 && t.length <= 40))
    ).slice(0, 12);
    s.selectedTopics = cleaned.length > 0 ? cleaned : ['ai', 'science', 'tech'];
    if (markOnboardingDone) s.onboardingDone = true;
    writeLocal(s);
  },

  completeOnboarding(topics?: string[]): void {
    const s = readLocal();
    if (Array.isArray(topics) && topics.length > 0) {
      s.selectedTopics = Array.from(
        new Set(topics.map((t) => t.trim()).filter((t) => t.length > 0 && t.length <= 40))
      ).slice(0, 12);
    }
    s.onboardingDone = true;
    writeLocal(s);
  },

  addEntry(input: { text: string; listId: string; agentId: string; tags?: string[] }): ThreadEntry {
    const s = readLocal();
    const now = Date.now();
    const entry: ThreadEntry = {
      id: makeId('ent'),
      listId: input.listId || 'ideas',
      text: input.text.trim(),
      agentId: input.agentId || 'neo',
      createdAt: now,
      updatedAt: now,
      replies: [],
      tags: input.tags,
    };
    s.entries = [entry, ...s.entries].slice(0, 300);
    writeLocal(s);
    return entry;
  },

  deleteEntry(entryId: string): void {
    const s = readLocal();
    s.entries = s.entries.filter((e) => e.id !== entryId);
    writeLocal(s);
  },

  updateEntryLink(entryId: string, link: ThreadLinkPreview): void {
    const s = readLocal();
    s.entries = s.entries.map((e) => (e.id === entryId ? { ...e, link, updatedAt: Date.now() } : e));
    writeLocal(s);
  },

  addReply(
    entryId: string,
    reply: Omit<ThreadReply, 'id' | 'createdAt'>
  ): ThreadReply | null {
    const s = readLocal();
    const created: ThreadReply = {
      ...reply,
      id: makeId('rep'),
      createdAt: Date.now(),
    };
    let found = false;
    s.entries = s.entries.map((e) => {
      if (e.id !== entryId) return e;
      found = true;
      return { ...e, replies: [...e.replies, created], updatedAt: Date.now() };
    });
    if (!found) return null;
    if (reply.role === 'agent' && reply.agentId) {
      s.agents = s.agents.map((a) =>
        a.id === reply.agentId ? { ...a, responsesCount: (a.responsesCount || 0) + 1 } : a
      );
    }
    writeLocal(s);
    return created;
  },

  addList(input: { name: string; description?: string; accentColor?: string }): DistillList {
    const s = readLocal();
    const cleanName = input.name.trim().slice(0, 48);
    const id = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || makeId('list');
    const uniqueId = s.lists.some((l) => l.id === id) ? makeId('list') : id;
    const list: DistillList = {
      id: uniqueId,
      name: cleanName,
      description: (input.description || '').trim().slice(0, 140),
      accentColor: input.accentColor || '#71717a',
      createdAt: Date.now(),
    };
    s.lists = [...s.lists, list];
    writeLocal(s);
    return list;
  },

  deleteList(listId: string): void {
    const s = readLocal();
    if (s.lists.length <= 1) return;
    s.lists = s.lists.filter((l) => l.id !== listId);
    writeLocal(s);
  },

  saveAgent(agent: Partial<DistillAgent> & { name: string; archetype: string; persona: string }): DistillAgent {
    const cleanSites = (list?: string[]) =>
      Array.isArray(list)
        ? list
            .map((raw) =>
              String(raw || '')
                .trim()
                .replace(/^https?:\/\//i, '')
                .replace(/^www\./i, '')
                .replace(/\/+$/, '')
                .toLowerCase()
            )
            .filter(Boolean)
            .slice(0, 12)
        : undefined;

    const s = readLocal();
    if (agent.id && s.agents.some((a) => a.id === agent.id)) {
      let updated!: DistillAgent;
      s.agents = s.agents.map((a) => {
        if (a.id !== agent.id) return a;
        updated = {
          ...a,
          ...agent,
          name: agent.name.trim().slice(0, 40),
          archetype: agent.archetype.trim().slice(0, 80),
          persona: agent.persona.trim().slice(0, 900),
          goals: (agent.goals ?? a.goals).trim().slice(0, 400),
          systemPrompt: (agent.systemPrompt ?? a.systemPrompt ?? '').trim().slice(0, 2000),
          searchWebsites:
            agent.searchWebsites !== undefined ? cleanSites(agent.searchWebsites) || [] : a.searchWebsites || [],
          autoSearch: agent.autoSearch ?? a.autoSearch ?? true,
        };
        return updated;
      });
      writeLocal(s);
      return updated;
    }
    const created: DistillAgent = {
      id: makeId('ag'),
      name: agent.name.trim().slice(0, 40),
      archetype: agent.archetype.trim().slice(0, 80),
      persona: agent.persona.trim().slice(0, 900),
      goals: (agent.goals || '').trim().slice(0, 400),
      systemPrompt: (agent.systemPrompt || '').trim().slice(0, 2000),
      searchWebsites: cleanSites(agent.searchWebsites) || [],
      autoSearch: agent.autoSearch ?? true,
      engagementStyle: agent.engagementStyle || 'relevant',
      orbGradient:
        agent.orbGradient ||
        'linear-gradient(135deg, #3f3f46 0%, #09090b 100%)',
      dotColor: agent.dotColor || '#d4d4d8',
      traits: agent.traits && agent.traits.length > 0 ? agent.traits : ['Custom'],
      keywords:
        agent.keywords && agent.keywords.length > 0
          ? agent.keywords
          : [agent.name.toLowerCase()],
      isCustom: true,
      responsesCount: 0,
    };
    s.agents = [...s.agents, created];
    writeLocal(s);
    return created;
  },

  deleteAgent(agentId: string): void {
    const s = readLocal();
    const target = s.agents.find((a) => a.id === agentId);
    if (!target || target.isPrimary) return;
    s.agents = s.agents.filter((a) => a.id !== agentId);
    writeLocal(s);
  },

  addTodo(input: {
    title: string;
    listId?: string;
    dueDate?: string;
    repeat?: PlannerRepeat;
    priority?: 'normal' | 'high';
    sourceEntryId?: string;
  }): PlannerTodo {
    const s = readLocal();
    const todo: PlannerTodo = {
      id: makeId('todo'),
      title: input.title.trim().slice(0, 160),
      listId: input.listId,
      dueDate: input.dueDate || undefined,
      repeat: input.repeat || 'none',
      priority: input.priority || 'normal',
      completed: false,
      sourceEntryId: input.sourceEntryId,
      createdAt: Date.now(),
    };
    s.todos = [todo, ...s.todos].slice(0, 200);
    writeLocal(s);
    return todo;
  },

  toggleTodo(todoId: string): void {
    const s = readLocal();
    s.todos = s.todos.map((t) =>
      t.id === todoId
        ? { ...t, completed: !t.completed, completedAt: !t.completed ? Date.now() : undefined }
        : t
    );
    writeLocal(s);
  },

  deleteTodo(todoId: string): void {
    const s = readLocal();
    s.todos = s.todos.filter((t) => t.id !== todoId);
    writeLocal(s);
  },

  addBrief(brief: Omit<SidecarBriefArtifact, 'id' | 'createdAt'>): SidecarBriefArtifact {
    const s = readLocal();
    const created: SidecarBriefArtifact = {
      ...brief,
      id: makeId('brief'),
      createdAt: Date.now(),
    };
    s.briefs = [created, ...s.briefs].slice(0, 40);
    writeLocal(s);
    return created;
  },

  deleteBrief(briefId: string): void {
    const s = readLocal();
    s.briefs = s.briefs.filter((b) => b.id !== briefId);
    writeLocal(s);
  },

  addRssFeed(feed: { title: string; url: string; topic?: string }): RssFeedSubscription {
    const s = readLocal();
    const cleanUrl = feed.url.trim();
    const existing = s.rssFeeds.find((f) => f.url.toLowerCase() === cleanUrl.toLowerCase());
    if (existing) return existing;
    const created: RssFeedSubscription = {
      id: makeId('rss'),
      title: feed.title.trim().slice(0, 80) || cleanUrl,
      url: cleanUrl,
      topic: feed.topic || 'custom',
      addedAt: Date.now(),
    };
    s.rssFeeds = [created, ...s.rssFeeds].slice(0, 20);
    writeLocal(s);
    return created;
  },

  removeRssFeed(id: string): void {
    const s = readLocal();
    s.rssFeeds = s.rssFeeds.filter((f) => f.id !== id);
    writeLocal(s);
  },

  /**
   * Builds a rich unified memory string combining months of:
   * - Persistent User Memory & preferences
   * - Open Planner To-Dos
   * - Living Threads entries (list-prioritized + cross-list)
   * - URL-to-Content Bookmarks (SavedItemsStore)
   * - Chat History snapshots
   * - Exam Agent FSRS retention overview
   */
  buildUnifiedContext(options: {
    listId?: string;
    chatThreads?: ChatHistorySnapshot[];
    savedItems?: SavedLibraryItem[];
    maxChars?: number;
  }): string {
    const s = readLocal();
    const parts: string[] = [];

    const memText = buildMemoryPromptBlock(loadUserMemory());
    if (memText) parts.push(memText);

    const openTodos = s.todos.filter((t) => !t.completed).slice(0, 12);
    if (openTodos.length > 0) {
      parts.push(
        `Open Planner To-Dos:\n${openTodos
          .map(
            (t) =>
              `- ${t.title}${t.dueDate ? ` (due ${t.dueDate})` : ''}${
                t.repeat !== 'none' ? ` [repeats ${t.repeat}]` : ''
              }`
          )
          .join('\n')}`
      );
    }

    const inList =
      options.listId && options.listId !== 'everything'
        ? s.entries.filter((e) => e.listId === options.listId)
        : s.entries;
    const crossList =
      options.listId && options.listId !== 'everything'
        ? s.entries.filter((e) => e.listId !== options.listId).slice(0, 10)
        : [];
    const listMap = new Map(s.lists.map((l) => [l.id, l.name]));

    if (inList.length > 0) {
      parts.push(
        `Active Threads (${options.listId && options.listId !== 'everything' ? listMap.get(options.listId) || options.listId : 'All lists'}):\n${inList
          .slice(0, 22)
          .map((e) => {
            const d = new Date(e.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
            const linkLine = e.link ? ` [Link: ${e.link.title} — ${e.link.domain}]` : '';
            return `- [${d} · ${listMap.get(e.listId) || e.listId}] ${e.text.slice(0, 220)}${linkLine}`;
          })
          .join('\n')}`
      );
    }
    if (crossList.length > 0) {
      parts.push(
        `Other Recent Threads Across Months:\n${crossList
          .map((e) => `- [${listMap.get(e.listId) || e.listId}] ${e.text.slice(0, 140)}`)
          .join('\n')}`
      );
    }

    const bookmarks = options.savedItems ?? SavedItemsStore.getAll();
    if (bookmarks.length > 0) {
      parts.push(
        `Saved Bookmarks & URL History (${bookmarks.length} total):\n${bookmarks
          .slice(0, 18)
          .map((b) => `- ${b.title} (${b.url})${b.text ? `: ${b.text.slice(0, 140)}` : ''}`)
          .join('\n')}`
      );
    }

    if (options.chatThreads && options.chatThreads.length > 0) {
      parts.push(
        `Recent Chat History (${options.chatThreads.length} chats):\n${options.chatThreads
          .slice(0, 20)
          .map((c) => {
            const d = new Date(c.updatedAt || c.createdAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            });
            return `- [${d}] ${c.title}${c.preview ? ` — ${c.preview.slice(0, 110)}` : ''}`;
          })
          .join('\n')}`
      );
    }

    try {
      const ov = ExamAgentStore.getRetentionOverview();
      if (ov.topics.length > 0) {
        const weak = ov.weakTopics
          .slice(0, 5)
          .map((w) => `${w.topic} (${w.retentionPct}%)`)
          .join(', ');
        parts.push(
          `Exam Agent Retention: overall ${ov.overallRetentionPct}%, due now ${ov.dueNowCount}${
            weak ? `, weak topics: ${weak}` : ''
          }.`
        );
      }
    } catch {
      // Ignore if exam agent store is unavailable
    }

    const joined = parts.join('\n\n');
    const maxChars = options.maxChars || 13500;
    return joined.length > maxChars ? `${joined.slice(0, maxChars)}\n...` : joined;
  },
};
