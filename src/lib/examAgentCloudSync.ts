import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { ExamAgentStore, type ExamAgentState } from './examAgentStore';

const STORAGE_KEY = 'kinich_exam_agent_state_v1';
const SHARD_ID = 'state_v1';
const MAX_PAYLOAD_LEN = 195_000;

let initialized = false;
let syncedUid: string | null = null;
let pushTimer: number | null = null;
let applyingRemote = false;

function compactStateForCloud(state: ExamAgentState): ExamAgentState {
  // Keep payload comfortably inside the 200kB Firestore shard guard while preserving all progress & FSRS cards.
  return {
    researchPacks: state.researchPacks.slice(0, 12).map((p) => ({
      ...p,
      resources: p.resources.slice(0, 10).map((r) => ({
        ...r,
        extractedText: r.extractedText ? r.extractedText.slice(0, 1800) : undefined,
      })),
    })),
    mockAttempts: state.mockAttempts.slice(0, 25),
    topicMastery: state.topicMastery,
    feynmanHistory: state.feynmanHistory.slice(0, 20),
    vivaHistory: state.vivaHistory.slice(0, 15),
    skillGraphs: state.skillGraphs.slice(0, 12),
    scannedDocs: state.scannedDocs.slice(0, 10).map((d) => ({
      ...d,
      markdown: d.markdown.slice(0, 5000),
    })),
    fsrsSettings: state.fsrsSettings,
  };
}

async function pullExamAgentState(uid: string): Promise<void> {
  const path = `users/${uid}/exam_agent/${SHARD_ID}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'exam_agent', SHARD_ID));
    if (!snap.exists()) return;
    const raw = snap.data()?.payloadJson;
    if (typeof raw !== 'string' || !raw.trim()) return;
    const remote = JSON.parse(raw) as Partial<ExamAgentState>;
    const local = ExamAgentStore.getState();

    // Merge conservatively: keep whichever has records without wiping local progress
    const merged: ExamAgentState = {
      researchPacks:
        Array.isArray(remote.researchPacks) && remote.researchPacks.length > 0
          ? remote.researchPacks
          : local.researchPacks,
      mockAttempts:
        Array.isArray(remote.mockAttempts) && remote.mockAttempts.length >= local.mockAttempts.length
          ? remote.mockAttempts
          : local.mockAttempts,
      topicMastery: {
        ...(remote.topicMastery && typeof remote.topicMastery === 'object' ? remote.topicMastery : {}),
        ...local.topicMastery,
      },
      feynmanHistory:
        Array.isArray(remote.feynmanHistory) && remote.feynmanHistory.length >= local.feynmanHistory.length
          ? remote.feynmanHistory
          : local.feynmanHistory,
      vivaHistory:
        Array.isArray(remote.vivaHistory) && remote.vivaHistory.length >= local.vivaHistory.length
          ? remote.vivaHistory
          : local.vivaHistory,
      skillGraphs:
        Array.isArray(remote.skillGraphs) && remote.skillGraphs.length >= local.skillGraphs.length
          ? remote.skillGraphs
          : local.skillGraphs,
      scannedDocs:
        Array.isArray(remote.scannedDocs) && remote.scannedDocs.length >= local.scannedDocs.length
          ? remote.scannedDocs
          : local.scannedDocs,
      fsrsSettings: local.fsrsSettings.targetExamDate
        ? local.fsrsSettings
        : remote.fsrsSettings || local.fsrsSettings,
    };

    applyingRemote = true;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent('kinich-exam-agent-updated'));
    } finally {
      applyingRemote = false;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

async function pushExamAgentState(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || applyingRemote) return;
  const path = `users/${uid}/exam_agent/${SHARD_ID}`;
  try {
    const compact = compactStateForCloud(ExamAgentStore.getState());
    let payloadJson = JSON.stringify(compact);
    if (payloadJson.length > MAX_PAYLOAD_LEN) {
      payloadJson = JSON.stringify({
        ...compact,
        researchPacks: compact.researchPacks.slice(0, 5),
        mockAttempts: compact.mockAttempts.slice(0, 10),
        scannedDocs: compact.scannedDocs.slice(0, 4),
      });
    }
    if (payloadJson.length > MAX_PAYLOAD_LEN) return;

    await setDoc(doc(db, 'users', uid, 'exam_agent', SHARD_ID), {
      id: SHARD_ID,
      userId: uid,
      payloadJson,
      updatedAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function initExamAgentCloudSync(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  onAuthStateChanged(auth, (user) => {
    if (!user) {
      syncedUid = null;
      return;
    }
    if (syncedUid === user.uid) return;
    syncedUid = user.uid;
    void pullExamAgentState(user.uid).catch(() => {});
  });

  window.addEventListener('kinich-exam-agent-updated', () => {
    if (applyingRemote || !auth.currentUser?.uid) return;
    if (pushTimer) window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => {
      pushTimer = null;
      void pushExamAgentState().catch(() => {});
    }, 1500);
  });
}
