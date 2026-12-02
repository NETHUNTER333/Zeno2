import type {
  HitaishiAvatarFormat,
  HitaishiCatalogCharacter,
  HitaishiWardrobeAuraId,
  HitaishiWardrobeLookId,
  Keshin2dRigConfig,
} from './hitaishiCatalog';

export interface StoredCustomCharacter {
  id: string;
  name: string;
  tagline: string;
  format: HitaishiAvatarFormat;
  fullBody: boolean;
  avatarDataUrl: string;
  modelDataUrl?: string;
  modelBlob?: Blob;
  modelFileName?: string;
  accentColor: string;
  voicePitch: number;
  voiceRate: number;
  voiceGender?: 'female' | 'male';
  persona: string;
  style: string;
  greetingLines: string[];
  createdAt: number;
  source: 'prompt' | 'image' | 'vrm' | 'livliv';
  keshinConfig?: Keshin2dRigConfig;
}

export interface StoredVrmaClip {
  id: string;
  name: string;
  blob: Blob;
  createdAt: number;
}

export interface WardrobeCharacterPrefs {
  look: HitaishiWardrobeLookId;
  aura: HitaishiWardrobeAuraId;
  zoom?: number;
  fit?: 'frame' | 'knee' | 'whole';
  shadow?: boolean;
  flipHorizontal?: boolean;
  keshinConfig?: Keshin2dRigConfig;
}

const DB_NAME = 'hitaishi_studio_db_v1';
const DB_VERSION = 1;
const STORE_CHARACTERS = 'custom_characters';
const STORE_VRMA = 'vrma_clips';
const PREFS_KEY = 'hitaishi_wardrobe_prefs_v1';

function openStudioDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CHARACTERS)) {
          db.createObjectStore(STORE_CHARACTERS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_VRMA)) {
          db.createObjectStore(STORE_VRMA, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadCustomCharacters(): Promise<StoredCustomCharacter[]> {
  const db = await openStudioDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHARACTERS, 'readonly');
      const req = tx.objectStore(STORE_CHARACTERS).getAll();
      req.onsuccess = () => {
        const list = (req.result as StoredCustomCharacter[]) || [];
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveCustomCharacter(record: StoredCustomCharacter): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
      tx.objectStore(STORE_CHARACTERS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteCustomCharacter(id: string): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
      tx.objectStore(STORE_CHARACTERS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCustomVrmaClips(): Promise<StoredVrmaClip[]> {
  const db = await openStudioDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_VRMA, 'readonly');
      const req = tx.objectStore(STORE_VRMA).getAll();
      req.onsuccess = () => {
        const list = (req.result as StoredVrmaClip[]) || [];
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveCustomVrmaClip(clip: StoredVrmaClip): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_VRMA, 'readwrite');
      tx.objectStore(STORE_VRMA).put(clip);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteCustomVrmaClip(id: string): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_VRMA, 'readwrite');
      tx.objectStore(STORE_VRMA).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function storedCustomToCatalog(record: StoredCustomCharacter): HitaishiCatalogCharacter {
  const modelUrl =
    record.modelDataUrl ||
    record.avatarDataUrl ||
    '/hitaishi-assets/characters/n01/avatar.webp';
  return {
    id: record.id,
    name: record.name,
    tagline: record.tagline,
    category: 'custom',
    format: record.format,
    fullBody: record.fullBody,
    avatarUrl: record.avatarDataUrl,
    modelUrl,
    accentColor: record.accentColor || '#8B5CF6',
    voicePitch: record.voicePitch || 1.05,
    voiceRate: record.voiceRate || 1.0,
    voiceGender: record.voiceGender || 'female',
    persona: record.persona,
    style: record.style,
    greetingLines: record.greetingLines?.length
      ? record.greetingLines
      : [`Hey! I'm ${record.name}. Ready to hang out on Hitaishi Stage?`],
    isCustom: true,
    keshinConfig: record.keshinConfig,
  };
}

export function loadAllWardrobePrefs(): Record<string, WardrobeCharacterPrefs> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveWardrobePrefsForCharacter(catalogId: string, prefs: WardrobeCharacterPrefs): void {
  if (typeof window === 'undefined' || !catalogId) return;
  try {
    const all = loadAllWardrobePrefs();
    all[catalogId] = prefs;
    localStorage.setItem(PREFS_KEY, JSON.stringify(all));
  } catch {}
}

export function compressPortraitToDataUrl(fileOrBlob: Blob, maxDim = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const w = Math.max(64, Math.round(img.width * scale));
        const h = Math.max(64, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const mime = fileOrBlob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        resolve(canvas.toDataURL(mime, mime === 'image/jpeg' ? 0.9 : undefined));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.readAsDataURL(fileOrBlob);
  });
}
