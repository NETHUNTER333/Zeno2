import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { apiFetch } from './apiBase';
import {
  auth,
  db,
  getAuthHeaders,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { KnowledgeVaultStore } from './growthStore';
import { UserAccountStore } from './userAccountStore';

export type SavedItemKind =
  | 'x'
  | 'reddit'
  | 'youtube'
  | 'tiktok'
  | 'linkedin'
  | 'mp4'
  | 'mp3'
  | 'web'
  | 'note';

export interface SavedLibraryItem {
  id: string;
  userId: string;
  kind: SavedItemKind;
  title: string;
  url: string;
  authorName?: string;
  authorHandle?: string;
  thumbnail?: string;
  text?: string;
  notes?: string;
  tags: string[];
  mediaUrls: string[];
  durationSec?: number;
  isFavorite: boolean;
  sourceId?: string;
  savedAt: number;
  updatedAt: number;
}

const STORAGE_KEY = 'kinich_saved_library_items_v1';
const UPDATE_EVENT = 'kinich-saved-items-updated';

function emitUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  }
}

export function onSavedItemsUpdated(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(UPDATE_EVENT, listener);
  return () => window.removeEventListener(UPDATE_EVENT, listener);
}

function sanitizeId(raw?: string): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  if (clean) return clean;
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function isSafeUrl(raw?: string): boolean {
  if (!raw) return false;
  if (raw.startsWith('note://')) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function detectKindFromUrl(rawUrl: string): SavedItemKind {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return 'note';
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|old|new)\./, '');
    const p = u.pathname.toLowerCase();
    if (p.endsWith('.mp3') || p.endsWith('.m4a') || p.endsWith('.wav')) return 'mp3';
    if (p.endsWith('.mp4') || p.endsWith('.webm') || p.endsWith('.mov')) return 'mp4';
    if (host === 'x.com' || host === 'twitter.com' || host === 'fxtwitter.com' || host === 'vxtwitter.com') return 'x';
    if (host === 'reddit.com' || host.endsWith('.reddit.com')) return 'reddit';
    if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') return 'youtube';
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
    if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
    return 'web';
  } catch {
    return 'note';
  }
}

function readLocal(): SavedLibraryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal(items: SavedLibraryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 250)));
  } catch {
    // Ignore storage quota issues
  }
}

function toFirestorePayload(item: SavedLibraryItem, uid: string): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: sanitizeId(item.id),
    userId: uid,
    kind: item.kind,
    title: String(item.title || 'Saved item').slice(0, 300),
    url: String(item.url || 'note://local').slice(0, 2048),
    tags: Array.isArray(item.tags) ? item.tags.filter((t) => typeof t === 'string').slice(0, 12).map((t) => t.slice(0, 48)) : [],
    mediaUrls: Array.isArray(item.mediaUrls) ? item.mediaUrls.filter(isSafeUrl).slice(0, 8).map((u) => u.slice(0, 1000)) : [],
    isFavorite: Boolean(item.isFavorite),
    savedAt: Number(item.savedAt) || Date.now(),
    updatedAt: Number(item.updatedAt) || Date.now(),
  };
  if (item.authorName) payload.authorName = String(item.authorName).slice(0, 160);
  if (item.authorHandle) payload.authorHandle = String(item.authorHandle).replace(/^@/, '').slice(0, 120);
  if (item.thumbnail && isSafeUrl(item.thumbnail)) payload.thumbnail = String(item.thumbnail).slice(0, 1000);
  if (item.text) payload.text = String(item.text).slice(0, 8000);
  if (item.notes) payload.notes = String(item.notes).slice(0, 2000);
  if (typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) && item.durationSec >= 0) {
    payload.durationSec = item.durationSec;
  }
  if (item.sourceId) payload.sourceId = String(item.sourceId).slice(0, 160);
  return payload;
}

async function mirrorBatchToServer(items: SavedLibraryItem[]): Promise<void> {
  if (!auth.currentUser || items.length === 0) return;
  try {
    const headers = await getAuthHeaders();
    await apiFetch('/api/saved-items/sync', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: items.slice(0, 200) }),
    });
  } catch {
    // Non-fatal: Firestore & localStorage retain the full library
  }
}

async function mirrorUpsertToServer(item: SavedLibraryItem): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const headers = await getAuthHeaders();
    await apiFetch('/api/saved-items', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
  } catch {
    // Non-fatal mirror
  }
}

async function mirrorDeleteFromServer(id: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const headers = await getAuthHeaders();
    await apiFetch(`/api/saved-items/${encodeURIComponent(sanitizeId(id))}`, {
      method: 'DELETE',
      headers,
    });
  } catch {
    // Non-fatal mirror
  }
}

export const SavedItemsStore = {
  getAll(): SavedLibraryItem[] {
    return readLocal().sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      return (b.updatedAt || b.savedAt) - (a.updatedAt || a.savedAt);
    });
  },

  hasUrl(rawUrl: string): boolean {
    const target = String(rawUrl || '').trim();
    if (!target) return false;
    return readLocal().some((it) => it.url === target);
  },

  async syncFromFirestore(): Promise<SavedLibraryItem[]> {
    const user = auth.currentUser;
    if (!user) return this.getAll();
    const path = `users/${user.uid}/saved_items`;
    try {
      const q = query(
        collection(db, 'users', user.uid, 'saved_items'),
        where('userId', '==', user.uid),
        limit(200)
      );
      const snap = await getDocs(q);
      const remote = snap.docs.map((d) => d.data() as SavedLibraryItem);
      const local = readLocal();
      const mergedMap = new Map<string, SavedLibraryItem>();
      for (const item of local) {
        if (item?.id) mergedMap.set(item.id, item);
      }
      for (const item of remote) {
        if (!item?.id) continue;
        const prev = mergedMap.get(item.id);
        if (!prev || (item.updatedAt || 0) >= (prev.updatedAt || 0)) {
          mergedMap.set(item.id, item);
        }
      }
      const merged = Array.from(mergedMap.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      writeLocal(merged);
      emitUpdated();
      void mirrorBatchToServer(merged);
      return merged;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
      return this.getAll();
    }
  },

  async saveItem(input: {
    id?: string;
    kind?: SavedItemKind;
    title: string;
    url: string;
    authorName?: string;
    authorHandle?: string;
    thumbnail?: string;
    text?: string;
    notes?: string;
    tags?: string[];
    mediaUrls?: string[];
    durationSec?: number;
    isFavorite?: boolean;
    sourceId?: string;
  }): Promise<SavedLibraryItem> {
    const cleanUrl = String(input.url || '').trim() || 'note://local';
    if (!isSafeUrl(cleanUrl)) {
      throw new Error('Only http(s) URLs or notes can be saved.');
    }
    const existing = readLocal().find(
      (it) => (input.id && it.id === input.id) || (cleanUrl !== 'note://local' && it.url === cleanUrl)
    );
    const now = Date.now();
    const uid = auth.currentUser?.uid || 'local_user';
    const item: SavedLibraryItem = {
      id: existing?.id || sanitizeId(input.id),
      userId: uid,
      kind: input.kind || existing?.kind || detectKindFromUrl(cleanUrl),
      title: String(input.title || existing?.title || input.authorName || cleanUrl).trim().slice(0, 300),
      url: cleanUrl.slice(0, 2048),
      authorName: input.authorName ?? existing?.authorName,
      authorHandle: input.authorHandle ? input.authorHandle.replace(/^@/, '') : existing?.authorHandle,
      thumbnail: input.thumbnail && isSafeUrl(input.thumbnail) ? input.thumbnail : existing?.thumbnail,
      text: input.text !== undefined ? String(input.text).slice(0, 8000) : existing?.text,
      notes: input.notes !== undefined ? String(input.notes).slice(0, 2000) : existing?.notes,
      tags: Array.isArray(input.tags)
        ? input.tags.filter((t) => typeof t === 'string' && t.trim()).slice(0, 12)
        : existing?.tags || [],
      mediaUrls: Array.isArray(input.mediaUrls)
        ? input.mediaUrls.filter(isSafeUrl).slice(0, 8)
        : existing?.mediaUrls || [],
      durationSec: input.durationSec ?? existing?.durationSec,
      isFavorite: input.isFavorite ?? existing?.isFavorite ?? false,
      sourceId: input.sourceId ?? existing?.sourceId,
      savedAt: existing?.savedAt || now,
      updatedAt: now,
    };

    const next = [item, ...readLocal().filter((it) => it.id !== item.id)];
    writeLocal(next);
    emitUpdated();

    if (auth.currentUser) {
      const path = `users/${auth.currentUser.uid}/saved_items/${item.id}`;
      try {
        await setDoc(doc(db, 'users', auth.currentUser.uid, 'saved_items', item.id), toFirestorePayload(item, auth.currentUser.uid));
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
      void mirrorUpsertToServer(item);
    }

    return item;
  },

  async toggleFavorite(id: string): Promise<SavedLibraryItem | null> {
    const items = readLocal();
    const target = items.find((it) => it.id === id);
    if (!target) return null;
    const updated: SavedLibraryItem = {
      ...target,
      isFavorite: !target.isFavorite,
      updatedAt: Date.now(),
    };
    writeLocal(items.map((it) => (it.id === id ? updated : it)));
    emitUpdated();

    if (auth.currentUser) {
      const path = `users/${auth.currentUser.uid}/saved_items/${updated.id}`;
      try {
        await setDoc(doc(db, 'users', auth.currentUser.uid, 'saved_items', updated.id), toFirestorePayload(updated, auth.currentUser.uid));
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
      void mirrorUpsertToServer(updated);
    }
    return updated;
  },

  async updateNotes(id: string, notes: string): Promise<SavedLibraryItem | null> {
    const items = readLocal();
    const target = items.find((it) => it.id === id);
    if (!target) return null;
    const updated: SavedLibraryItem = {
      ...target,
      notes: String(notes || '').slice(0, 2000),
      updatedAt: Date.now(),
    };
    writeLocal(items.map((it) => (it.id === id ? updated : it)));
    emitUpdated();

    if (auth.currentUser) {
      const path = `users/${auth.currentUser.uid}/saved_items/${updated.id}`;
      try {
        await setDoc(doc(db, 'users', auth.currentUser.uid, 'saved_items', updated.id), toFirestorePayload(updated, auth.currentUser.uid));
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
      void mirrorUpsertToServer(updated);
    }
    return updated;
  },

  async removeItem(id: string): Promise<void> {
    const safeId = sanitizeId(id);
    writeLocal(readLocal().filter((it) => it.id !== safeId));
    emitUpdated();

    if (auth.currentUser) {
      const path = `users/${auth.currentUser.uid}/saved_items/${safeId}`;
      try {
        await deleteDoc(doc(db, 'users', auth.currentUser.uid, 'saved_items', safeId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
      void mirrorDeleteFromServer(safeId);
    }
  },
};

export interface FullUserContextSnapshot {
  profileSummary: string;
  savedItems: Array<{
    id: string;
    kind: SavedItemKind;
    title: string;
    url: string;
    authorName?: string;
    authorHandle?: string;
    text?: string;
    notes?: string;
    tags: string[];
    isFavorite: boolean;
  }>;
  vaultHighlights: Array<{
    title: string;
    subject?: string;
    summary: string;
  }>;
  recentChats?: Array<{
    title: string;
    userPrompts: string[];
  }>;
}

/**
 * Ranks the user's saved bookmarks, favorites, profile, and Vault items against the active prompt
 * so AI agents always know the user's preferences and saved posts/media intelligently.
 */
export function buildFullUserContextSnapshot(
  promptText = '',
  threadsOverride?: Array<any>
): FullUserContextSnapshot {
  const profile = UserAccountStore.getProfile();
  const pref = UserAccountStore.getPersonalization();
  const profileBits: string[] = [];
  if (pref?.preferredName || profile?.nickname) profileBits.push(`Name: ${pref?.preferredName || profile?.nickname}`);
  if (profile?.occupation) profileBits.push(`Role: ${profile.occupation}`);
  if (pref?.preferredLanguage) profileBits.push(`Language: ${pref.preferredLanguage}`);
  if (profile?.bio) profileBits.push(`Bio: ${profile.bio.slice(0, 120)}`);

  const queryTokens = String(promptText || '')
    .toLowerCase()
    .split(/\W+/)
    .filter((t) => t.length >= 3)
    .slice(0, 10);

  const allSaved = SavedItemsStore.getAll();
  const scored = allSaved.map((item) => {
    const hay = `${item.title} ${item.text || ''} ${item.notes || ''} ${item.authorName || ''} ${item.authorHandle || ''} ${item.kind} ${item.tags.join(' ')}`.toLowerCase();
    let score = item.isFavorite ? 4 : 0;
    for (const tok of queryTokens) {
      if (hay.includes(tok)) score += 3;
    }
    return { item, score };
  });
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.item.updatedAt || 0) - (a.item.updatedAt || 0);
  });

  const savedItems = scored.slice(0, 10).map(({ item }) => ({
    id: item.id,
    kind: item.kind,
    title: item.title.slice(0, 140),
    url: item.url,
    authorName: item.authorName,
    authorHandle: item.authorHandle,
    text: item.text?.slice(0, 260),
    notes: item.notes?.slice(0, 200),
    tags: item.tags.slice(0, 6),
    isFavorite: item.isFavorite,
  }));

  let vaultHighlights: FullUserContextSnapshot['vaultHighlights'] = [];
  try {
    const vault = KnowledgeVaultStore.getItems() || [];
    const rankedVault = vault
      .map((v) => {
        const hay = `${v.title || ''} ${v.subject || ''} ${v.summary || ''} ${v.content || ''}`.toLowerCase();
        let s = v.isPinned ? 3 : 0;
        for (const tok of queryTokens) {
          if (hay.includes(tok)) s += 2;
        }
        return { v, s };
      })
      .sort((a, b) => b.s - a.s);
    vaultHighlights = rankedVault.slice(0, 6).map(({ v }) => ({
      title: String(v.title || 'Note').slice(0, 120),
      subject: v.subject ? String(v.subject).slice(0, 80) : undefined,
      summary: String(v.summary || v.content || '').replace(/\s+/g, ' ').trim().slice(0, 180),
    }));
  } catch {
    vaultHighlights = [];
  }

  let recentChats: FullUserContextSnapshot['recentChats'] = [];
  try {
    let sourceThreads: Array<any> = [];
    if (Array.isArray(threadsOverride) && threadsOverride.length > 0) {
      sourceThreads = threadsOverride;
    } else if (typeof localStorage !== 'undefined') {
      const rawThreads =
        localStorage.getItem('kinich_threads_v2') || localStorage.getItem('kinich_threads');
      if (rawThreads) {
        const parsed = JSON.parse(rawThreads);
        if (Array.isArray(parsed)) sourceThreads = parsed;
      }
    }
    if (sourceThreads.length > 0) {
      recentChats = [...sourceThreads]
        .filter((t: any) => t && Array.isArray(t.messages) && t.messages.length > 0)
        .sort((a: any, b: any) => {
          const ta = Number(a?.updatedAt || a?.createdAt || 0);
          const tb = Number(b?.updatedAt || b?.createdAt || 0);
          return tb - ta;
        })
        .slice(0, 15)
        .map((t: any) => {
          const userPrompts = t.messages
            .filter(
              (m: any) =>
                m?.role === 'user' &&
                typeof (m.content || m.text) === 'string'
            )
            .map((m: any) => String(m.content || m.text).replace(/\s+/g, ' ').trim().slice(0, 160))
            .filter((s: string) => s.length > 2)
            .slice(-5);
          return {
            title: String(t.title || 'Chat').slice(0, 100),
            userPrompts,
          };
        })
        .filter((t) => t.userPrompts.length > 0 || (t.title && t.title !== 'New Chat'));
    }
  } catch {
    recentChats = [];
  }

  return {
    profileSummary: profileBits.join(' · '),
    savedItems,
    vaultHighlights,
    recentChats,
  };
}
