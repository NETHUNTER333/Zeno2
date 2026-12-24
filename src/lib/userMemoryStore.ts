// Persistent User Memory & Custom Instructions store
// Automatically injects user preferences and facts into chat requests.

export interface MemoryFact {
  id: string;
  text: string;
  enabled: boolean;
  createdAt: number;
}

export interface UserMemoryProfile {
  enabled: boolean;
  name: string;
  role: string;
  goal: string;
  tone: 'balanced' | 'concise' | 'detailed' | 'friendly' | 'strict';
  customInstructions: string;
  facts: MemoryFact[];
}

const STORAGE_KEY = 'kinich_user_memory_v1';

export const DEFAULT_USER_MEMORY: UserMemoryProfile = {
  enabled: true,
  name: '',
  role: '',
  goal: '',
  tone: 'balanced',
  customInstructions: '',
  facts: [],
};

function safeRead(): UserMemoryProfile {
  if (typeof window === 'undefined') return DEFAULT_USER_MEMORY;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_USER_MEMORY;
    const parsed = JSON.parse(raw);
    return {
      enabled: parsed.enabled !== false,
      name: String(parsed.name || ''),
      role: String(parsed.role || ''),
      goal: String(parsed.goal || ''),
      tone: ['balanced', 'concise', 'detailed', 'friendly', 'strict'].includes(parsed.tone)
        ? parsed.tone
        : 'balanced',
      customInstructions: String(parsed.customInstructions || ''),
      facts: Array.isArray(parsed.facts)
        ? parsed.facts
            .filter((f: any) => f && typeof f.text === 'string' && f.text.trim())
            .map((f: any) => ({
              id: String(f.id || `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
              text: String(f.text).trim().slice(0, 280),
              enabled: f.enabled !== false,
              createdAt: Number(f.createdAt) || Date.now(),
            }))
        : [],
    };
  } catch {
    return DEFAULT_USER_MEMORY;
  }
}

export function loadUserMemory(): UserMemoryProfile {
  return safeRead();
}

export function saveUserMemory(profile: UserMemoryProfile): UserMemoryProfile {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
      window.dispatchEvent(new CustomEvent('kinich-memory-updated', { detail: profile }));
    } catch {}
  }
  return profile;
}

export function addMemoryFact(text: string): UserMemoryProfile {
  const clean = text.trim().slice(0, 280);
  const current = safeRead();
  if (!clean) return current;
  if (current.facts.some((f) => f.text.toLowerCase() === clean.toLowerCase())) return current;
  const next: UserMemoryProfile = {
    ...current,
    facts: [
      { id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text: clean, enabled: true, createdAt: Date.now() },
      ...current.facts,
    ].slice(0, 50),
  };
  return saveUserMemory(next);
}

export function toggleMemoryFact(id: string): UserMemoryProfile {
  const current = safeRead();
  return saveUserMemory({
    ...current,
    facts: current.facts.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f)),
  });
}

export function deleteMemoryFact(id: string): UserMemoryProfile {
  const current = safeRead();
  return saveUserMemory({
    ...current,
    facts: current.facts.filter((f) => f.id !== id),
  });
}

export function clearUserMemory(): UserMemoryProfile {
  return saveUserMemory({ ...DEFAULT_USER_MEMORY });
}

const TONE_DIRECTIVES: Record<UserMemoryProfile['tone'], string> = {
  balanced: '',
  concise: 'Keep answers concise, direct, and scannable with bullet points when helpful.',
  detailed: 'Give thorough, deeply reasoned explanations with concrete examples and step-by-step clarity.',
  friendly: 'Use a warm, conversational, encouraging tone without excessive fluff.',
  strict: 'Respond like a rigorous professor or senior reviewer: precise, factual, no filler, point out gaps directly.',
};

export function buildMemoryPromptBlock(profile?: UserMemoryProfile): string {
  const mem = profile || safeRead();
  if (!mem.enabled) return '';
  const lines: string[] = [];
  if (mem.name.trim()) lines.push(`User name: ${mem.name.trim()}`);
  if (mem.role.trim()) lines.push(`User role / background: ${mem.role.trim()}`);
  if (mem.goal.trim()) lines.push(`Current focus / goal: ${mem.goal.trim()}`);
  const toneLine = TONE_DIRECTIVES[mem.tone];
  if (toneLine) lines.push(`Preferred response style: ${toneLine}`);
  if (mem.customInstructions.trim()) lines.push(`Custom instructions: ${mem.customInstructions.trim()}`);
  const activeFacts = mem.facts.filter((f) => f.enabled);
  if (activeFacts.length > 0) {
    lines.push('Remembered facts about the user:');
    for (const f of activeFacts.slice(0, 20)) {
      lines.push(`- ${f.text}`);
    }
  }
  if (lines.length === 0) return '';
  return `[USER MEMORY & PREFERENCES]\n${lines.join('\n')}`;
}
