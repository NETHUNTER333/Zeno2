import { onAuthStateChanged } from 'firebase/auth';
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
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export interface AutomationRule {
  id: string;
  userId?: string;
  title: string;
  triggerLabel: string;
  connectors: string[];
  prompt: string;
  requiresApproval: boolean;
  enabled: boolean;
  lastRunAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface AutomationLog {
  id: string;
  userId?: string;
  ruleId?: string;
  title: string;
  connectors: string[];
  status: 'completed' | 'needs_connection' | 'failed';
  summary: string;
  ranAt: number;
}

const RULES_KEY = 'kinich_automations_rules_v1';
const LOGS_KEY = 'kinich_automations_logs_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new CustomEvent('kinich-automations-updated'));
  } catch {
    // ignore storage quota errors gracefully
  }
}

function safeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

let authSyncInitialized = false;
let syncedUid: string | null = null;

async function pullFromFirestore(uid: string): Promise<void> {
  const rulesPath = `users/${uid}/automations`;
  const logsPath = `users/${uid}/automation_logs`;
  try {
    const rulesSnap = await getDocs(
      query(collection(db, rulesPath), where('userId', '==', uid), limit(50))
    );
    const remoteRules: AutomationRule[] = [];
    rulesSnap.forEach((d) => {
      const data = d.data() as AutomationRule;
      if (data && typeof data.id === 'string' && typeof data.title === 'string') {
        remoteRules.push(data);
      }
    });
    if (remoteRules.length > 0) {
      const localRules = readJson<AutomationRule[]>(RULES_KEY, []);
      const merged = new Map<string, AutomationRule>();
      for (const r of localRules) merged.set(r.id, r);
      for (const r of remoteRules) {
        const cur = merged.get(r.id);
        if (!cur || (r.updatedAt || 0) >= (cur.updatedAt || 0)) {
          merged.set(r.id, r);
        }
      }
      const list = Array.from(merged.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 40);
      writeJson(RULES_KEY, list);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, rulesPath);
  }

  try {
    const logsSnap = await getDocs(
      query(collection(db, logsPath), where('userId', '==', uid), limit(30))
    );
    const remoteLogs: AutomationLog[] = [];
    logsSnap.forEach((d) => {
      const data = d.data() as AutomationLog;
      if (data && typeof data.id === 'string' && typeof data.title === 'string') {
        remoteLogs.push(data);
      }
    });
    if (remoteLogs.length > 0) {
      const localLogs = readJson<AutomationLog[]>(LOGS_KEY, []);
      const merged = new Map<string, AutomationLog>();
      for (const l of localLogs) merged.set(l.id, l);
      for (const l of remoteLogs) merged.set(l.id, l);
      const list = Array.from(merged.values()).sort((a, b) => b.ranAt - a.ranAt).slice(0, 40);
      writeJson(LOGS_KEY, list);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, logsPath);
  }
}

export function initAutomationsCloudSync(): void {
  if (typeof window === 'undefined' || authSyncInitialized) return;
  authSyncInitialized = true;
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      syncedUid = null;
      return;
    }
    if (syncedUid === user.uid) return;
    syncedUid = user.uid;
    void pullFromFirestore(user.uid).catch(() => {
      // handled gracefully via local cache
    });
  });
}

async function persistRuleRemote(rule: AutomationRule): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const path = `users/${uid}/automations/${rule.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'automations', rule.id), {
      id: rule.id,
      userId: uid,
      title: rule.title.slice(0, 140),
      triggerLabel: rule.triggerLabel.slice(0, 60),
      connectors: rule.connectors.slice(0, 6),
      prompt: rule.prompt.slice(0, 2000),
      requiresApproval: Boolean(rule.requiresApproval),
      enabled: Boolean(rule.enabled),
      ...(typeof rule.lastRunAt === 'number' ? { lastRunAt: rule.lastRunAt } : {}),
      createdAt: rule.createdAt,
      updatedAt: rule.updatedAt,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function persistLogRemote(entry: AutomationLog): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const path = `users/${uid}/automation_logs/${entry.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'automation_logs', entry.id), {
      id: entry.id,
      userId: uid,
      ...(entry.ruleId ? { ruleId: entry.ruleId.slice(0, 128) } : {}),
      title: entry.title.slice(0, 140),
      connectors: entry.connectors.slice(0, 6),
      status: entry.status,
      summary: entry.summary.slice(0, 4000),
      ranAt: entry.ranAt,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export const AutomationsStore = {
  getRules(): AutomationRule[] {
    return readJson<AutomationRule[]>(RULES_KEY, []);
  },

  getLogs(): AutomationLog[] {
    return readJson<AutomationLog[]>(LOGS_KEY, []);
  },

  saveRule(input: {
    id?: string;
    title: string;
    triggerLabel: string;
    connectors: string[];
    prompt: string;
    requiresApproval: boolean;
    enabled?: boolean;
  }): AutomationRule {
    const now = Date.now();
    const list = readJson<AutomationRule[]>(RULES_KEY, []);
    const existing = input.id ? list.find((r) => r.id === input.id) : undefined;
    const rule: AutomationRule = {
      id: existing?.id || input.id || safeId('auto'),
      userId: auth.currentUser?.uid,
      title: input.title.trim().slice(0, 140),
      triggerLabel: input.triggerLabel.trim().slice(0, 60) || 'On demand',
      connectors: input.connectors.slice(0, 6),
      prompt: input.prompt.trim().slice(0, 2000),
      requiresApproval: Boolean(input.requiresApproval),
      enabled: input.enabled ?? existing?.enabled ?? true,
      lastRunAt: existing?.lastRunAt,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    const next = [rule, ...list.filter((r) => r.id !== rule.id)].slice(0, 40);
    writeJson(RULES_KEY, next);
    void persistRuleRemote(rule).catch(() => {});
    return rule;
  },

  toggleRule(ruleId: string): void {
    const list = readJson<AutomationRule[]>(RULES_KEY, []);
    const hit = list.find((r) => r.id === ruleId);
    if (!hit) return;
    const updated: AutomationRule = { ...hit, enabled: !hit.enabled, updatedAt: Date.now() };
    writeJson(RULES_KEY, list.map((r) => (r.id === ruleId ? updated : r)));
    void persistRuleRemote(updated).catch(() => {});
  },

  markRuleRan(ruleId: string): void {
    const list = readJson<AutomationRule[]>(RULES_KEY, []);
    const hit = list.find((r) => r.id === ruleId);
    if (!hit) return;
    const now = Date.now();
    const updated: AutomationRule = { ...hit, lastRunAt: now, updatedAt: now };
    writeJson(RULES_KEY, list.map((r) => (r.id === ruleId ? updated : r)));
    void persistRuleRemote(updated).catch(() => {});
  },

  deleteRule(ruleId: string): void {
    const list = readJson<AutomationRule[]>(RULES_KEY, []).filter((r) => r.id !== ruleId);
    writeJson(RULES_KEY, list);
    const uid = auth.currentUser?.uid;
    if (uid) {
      void deleteDoc(doc(db, 'users', uid, 'automations', ruleId)).catch((err) => {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/automations/${ruleId}`);
      });
    }
  },

  recordLog(input: Omit<AutomationLog, 'id'>): AutomationLog {
    const entry: AutomationLog = {
      ...input,
      id: safeId('alog'),
      userId: auth.currentUser?.uid,
      title: input.title.slice(0, 140),
      connectors: input.connectors.slice(0, 6),
      summary: input.summary.slice(0, 4000),
    };
    const next = [entry, ...readJson<AutomationLog[]>(LOGS_KEY, [])].slice(0, 40);
    writeJson(LOGS_KEY, next);
    void persistLogRemote(entry).catch(() => {});
    return entry;
  },
};
