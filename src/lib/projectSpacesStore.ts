// Source-Locked Project Spaces store (NotebookLM + Perplexity Spaces style)
// Groups attached notes, extracted URLs, PDFs, and transcripts per class/project
// and retrieves the most relevant passages to ground chat responses with citations.

export type ProjectSourceKind = 'note' | 'url' | 'file' | 'youtube' | 'paste';

export interface ProjectSource {
  id: string;
  title: string;
  kind: ProjectSourceKind;
  content: string;
  originUrl?: string;
  wordCount: number;
  addedAt: number;
}

export interface ProjectSpace {
  id: string;
  name: string;
  description: string;
  instructions: string;
  sourceLocked: boolean;
  sources: ProjectSource[];
  createdAt: number;
  updatedAt: number;
}

const SPACES_KEY = 'kinich_project_spaces_v1';
const ACTIVE_KEY = 'kinich_active_project_id_v1';

export interface ProjectSpacesState {
  spaces: ProjectSpace[];
  activeProjectId: string | null;
}

function countWords(text: string): number {
  const s = text.trim();
  if (!s) return 0;
  return s.split(/\s+/).length;
}

export function loadProjectSpacesState(): ProjectSpacesState {
  if (typeof window === 'undefined') return { spaces: [], activeProjectId: null };
  try {
    const raw = window.localStorage.getItem(SPACES_KEY);
    const active = window.localStorage.getItem(ACTIVE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const spaces: ProjectSpace[] = Array.isArray(parsed)
      ? parsed.filter((s: any) => s && typeof s.id === 'string' && typeof s.name === 'string')
      : [];
    const activeProjectId = active && spaces.some((s) => s.id === active) ? active : null;
    return { spaces, activeProjectId };
  } catch {
    return { spaces: [], activeProjectId: null };
  }
}

export function saveProjectSpacesState(state: ProjectSpacesState): ProjectSpacesState {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SPACES_KEY, JSON.stringify(state.spaces));
      if (state.activeProjectId) {
        window.localStorage.setItem(ACTIVE_KEY, state.activeProjectId);
      } else {
        window.localStorage.removeItem(ACTIVE_KEY);
      }
      window.dispatchEvent(new CustomEvent('kinich-spaces-updated', { detail: state }));
    } catch {}
  }
  return state;
}

export function createProjectSpace(input: {
  name: string;
  description?: string;
  instructions?: string;
  sourceLocked?: boolean;
}): ProjectSpacesState {
  const current = loadProjectSpacesState();
  const now = Date.now();
  const nextSpace: ProjectSpace = {
    id: `proj_${now}_${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim().slice(0, 60) || 'Untitled Space',
    description: String(input.description || '').trim().slice(0, 180),
    instructions: String(input.instructions || '').trim().slice(0, 600),
    sourceLocked: input.sourceLocked !== false,
    sources: [],
    createdAt: now,
    updatedAt: now,
  };
  return saveProjectSpacesState({
    spaces: [nextSpace, ...current.spaces],
    activeProjectId: nextSpace.id,
  });
}

export function updateProjectSpace(
  id: string,
  patch: Partial<Pick<ProjectSpace, 'name' | 'description' | 'instructions' | 'sourceLocked'>>
): ProjectSpacesState {
  const current = loadProjectSpacesState();
  return saveProjectSpacesState({
    ...current,
    spaces: current.spaces.map((s) =>
      s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s
    ),
  });
}

export function deleteProjectSpace(id: string): ProjectSpacesState {
  const current = loadProjectSpacesState();
  const nextSpaces = current.spaces.filter((s) => s.id !== id);
  const nextActive = current.activeProjectId === id ? null : current.activeProjectId;
  return saveProjectSpacesState({ spaces: nextSpaces, activeProjectId: nextActive });
}

export function setActiveProjectSpace(id: string | null): ProjectSpacesState {
  const current = loadProjectSpacesState();
  return saveProjectSpacesState({
    ...current,
    activeProjectId: id && current.spaces.some((s) => s.id === id) ? id : null,
  });
}

export function addSourceToProject(
  projectId: string,
  source: { title: string; kind: ProjectSourceKind; content: string; originUrl?: string }
): ProjectSpacesState {
  const current = loadProjectSpacesState();
  const cleanContent = source.content.trim().slice(0, 60_000);
  if (!cleanContent) return current;
  const item: ProjectSource = {
    id: `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: source.title.trim().slice(0, 90) || 'Untitled Source',
    kind: source.kind,
    content: cleanContent,
    originUrl: source.originUrl,
    wordCount: countWords(cleanContent),
    addedAt: Date.now(),
  };
  return saveProjectSpacesState({
    ...current,
    spaces: current.spaces.map((s) =>
      s.id === projectId
        ? { ...s, sources: [item, ...s.sources].slice(0, 30), updatedAt: Date.now() }
        : s
    ),
  });
}

export function removeSourceFromProject(projectId: string, sourceId: string): ProjectSpacesState {
  const current = loadProjectSpacesState();
  return saveProjectSpacesState({
    ...current,
    spaces: current.spaces.map((s) =>
      s.id === projectId
        ? { ...s, sources: s.sources.filter((src) => src.id !== sourceId), updatedAt: Date.now() }
        : s
    ),
  });
}

export function getActiveProjectSpace(): ProjectSpace | null {
  const state = loadProjectSpacesState();
  if (!state.activeProjectId) return null;
  return state.spaces.find((s) => s.id === state.activeProjectId) || null;
}

interface RetrievedPassage {
  tag: string;
  sourceTitle: string;
  originUrl?: string;
  text: string;
  score: number;
}

function tokenizeQuery(q: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'how', 'why', 'who',
    'when', 'where', 'are', 'was', 'were', 'have', 'has', 'had', 'not', 'but', 'about',
    'into', 'your', 'our', 'can', 'will', 'please', 'explain', 'give', 'make', 'tell',
  ]);
  return Array.from(
    new Set(
      q
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !stop.has(w))
    )
  );
}

/** Splits attached project sources into ~140-word chunks and scores them against the user prompt. */
export function retrieveProjectContextBlock(project: ProjectSpace | null, query: string): string {
  if (!project) return '';
  const lines: string[] = [`[ACTIVE PROJECT SPACE: "${project.name}"]`];
  if (project.instructions.trim()) {
    lines.push(`Project instructions: ${project.instructions.trim()}`);
  }
  if (project.sources.length === 0) {
    return lines.join('\n');
  }

  const terms = tokenizeQuery(query);
  const passages: RetrievedPassage[] = [];

  project.sources.forEach((src, sIdx) => {
    const words = src.content.split(/\s+/);
    const chunkSize = 140;
    const step = 110;
    for (let i = 0; i < words.length && passages.length < 180; i += step) {
      const slice = words.slice(i, i + chunkSize).join(' ');
      if (!slice.trim()) continue;
      const low = slice.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (low.includes(term)) score += 2;
      }
      // Prefer earlier intro chunks slightly when no exact term matches
      if (i === 0) score += 0.35;
      passages.push({
        tag: `S${sIdx + 1}`,
        sourceTitle: src.title,
        originUrl: src.originUrl,
        text: slice,
        score,
      });
    }
  });

  passages.sort((a, b) => b.score - a.score);
  const picked = passages.slice(0, 6);

  if (project.sourceLocked) {
    lines.push(
      'STRICT GROUNDING MODE: Answer PRIMARILY using the attached project sources below. Cite sources inline as [S1], [S2], etc. If the sources do not cover a detail, state clearly that it is not in the uploaded sources.'
    );
  } else {
    lines.push(
      'Attached project sources are provided below for context. Reference them inline as [S1], [S2], etc. whenever used.'
    );
  }

  lines.push('SOURCES INDEX:');
  project.sources.forEach((s, idx) => {
    lines.push(`- [S${idx + 1}] ${s.title}${s.originUrl ? ` (${s.originUrl})` : ''}`);
  });

  lines.push('RELEVANT EXCERPTS:');
  for (const p of picked) {
    lines.push(`[${p.tag} — ${p.sourceTitle}]: ${p.text}`);
  }

  return lines.join('\n');
}
