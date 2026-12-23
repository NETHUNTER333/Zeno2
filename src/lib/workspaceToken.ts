/**
 * In-Memory Google Workspace OAuth Access Token Manager.
 *
 * SECURITY RULE (workspace-integration):
 * Never store the Google OAuth access token in localStorage or sessionStorage.
 * Keep it strictly in memory and clear it immediately when the user signs out.
 */

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/drive.readonly',
] as const;

let cachedWorkspaceAccessToken: string | null = null;
let cachedComposioApiKey: string | null = null;
let cachedComposioMcpUrl: string = 'https://connect.composio.dev/mcp';
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

const WORKSPACE_LINKED_UID_KEY = 'kinich_workspace_linked_uid';

export function markWorkspaceAuthorizedBefore(uid?: string | null): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    localStorage.setItem(WORKSPACE_LINKED_UID_KEY, uid);
  } catch {
    // ignore storage errors
  }
}

export function wasWorkspaceAuthorizedBefore(uid?: string | null): boolean {
  if (!uid || typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(WORKSPACE_LINKED_UID_KEY) === uid;
  } catch {
    return false;
  }
}

export function clearWorkspaceAuthorizedHint(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(WORKSPACE_LINKED_UID_KEY);
  } catch {
    // ignore storage errors
  }
}

export function setWorkspaceAccessToken(token: string | null): void {
  cachedWorkspaceAccessToken = token && token.trim() ? token.trim() : null;
  notifyListeners();
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function hasWorkspaceAccessToken(): boolean {
  return Boolean(cachedWorkspaceAccessToken);
}

export function clearWorkspaceAccessToken(): void {
  cachedWorkspaceAccessToken = null;
  notifyListeners();
}

export function setComposioSessionConfig(config: { apiKey?: string | null; mcpUrl?: string }): void {
  if (config.apiKey !== undefined) {
    cachedComposioApiKey = config.apiKey && config.apiKey.trim() ? config.apiKey.trim() : null;
  }
  if (config.mcpUrl && config.mcpUrl.trim()) {
    cachedComposioMcpUrl = config.mcpUrl.trim();
  }
  notifyListeners();
}

export function getComposioSessionConfig(): { apiKey: string | null; mcpUrl: string } {
  return {
    apiKey: cachedComposioApiKey,
    mcpUrl: cachedComposioMcpUrl,
  };
}

export function subscribeConnectorState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
