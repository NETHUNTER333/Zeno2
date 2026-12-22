import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { promisify } from 'node:util';
import { Router, type Request, type Response } from 'express';

const execFileAsync = promisify(execFile);

export type SandboxRuntimeMode = 'auto' | 'standard' | 'smolvm';

export interface SmolvmAvailability {
  configuredServerUrl: string | null;
  serverReachable: boolean;
  cliInstalled: boolean;
  cliPath: string | null;
  kvmAvailable: boolean;
  hvfSupported: boolean;
  platform: string;
  arch: string;
  available: boolean;
  mode: 'daemon' | 'cli' | 'unavailable';
  reason: string;
  mobileBridgeNote: string;
}

const DEFAULT_ALLOWED_IMAGES = new Set([
  'alpine:3.20',
  'alpine:latest',
  'python:3.12-alpine',
  'node:22-alpine',
  'node:20-alpine',
  'ubuntu:24.04',
]);

const userRuntimePrefs = new Map<string, SandboxRuntimeMode>();

function isSafeLoopbackOrConfiguredOrigin(urlStr: string): URL | null {
  try {
    const parsed = new URL(urlStr.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    // Explicitly block cloud metadata endpoints
    if (host === '169.254.169.254' || host === 'metadata.google.internal') return null;
    if (net.isIP(host) === 4 && host.startsWith('169.254.')) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getUserSandboxRuntime(userId: string): SandboxRuntimeMode {
  if (!userId) return 'auto';
  return userRuntimePrefs.get(userId) || 'auto';
}

export function setUserSandboxRuntime(userId: string, mode: SandboxRuntimeMode): SandboxRuntimeMode {
  const valid: SandboxRuntimeMode =
    mode === 'smolvm' || mode === 'standard' || mode === 'auto' ? mode : 'auto';
  if (userId) userRuntimePrefs.set(userId, valid);
  return valid;
}

async function detectSmolvmCli(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('which', ['smolvm'], { timeout: 2000 });
    const found = stdout.trim().split('\n')[0];
    return found || null;
  } catch {
    return null;
  }
}

export async function probeSmolvmAvailability(): Promise<SmolvmAvailability> {
  const platform = os.platform();
  const arch = os.arch();
  const kvmAvailable = platform === 'linux' && fs.existsSync('/dev/kvm');
  const hvfSupported = platform === 'darwin' && arch === 'arm64';
  const envUrl = (process.env.SMOLVM_SERVER_URL || '').trim();
  const parsedServer = envUrl ? isSafeLoopbackOrConfiguredOrigin(envUrl) : null;

  let serverReachable = false;
  if (parsedServer) {
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      const apiKey = (process.env.SMOLVM_API_KEY || '').trim();
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch(`${parsedServer.origin}/health`, {
        headers,
        signal: AbortSignal.timeout(2500),
      });
      serverReachable = res.ok;
    } catch {
      serverReachable = false;
    }
  }

  const cliPath = await detectSmolvmCli();
  const cliUsable = Boolean(cliPath && (kvmAvailable || hvfSupported));

  let mode: 'daemon' | 'cli' | 'unavailable' = 'unavailable';
  let reason =
    'No SmolVM daemon (SMOLVM_SERVER_URL) or local microVM hypervisor (/dev/kvm or Apple Silicon HVF) detected on this host.';
  if (serverReachable) {
    mode = 'daemon';
    reason = `Connected to SmolVM daemon at ${parsedServer!.origin}.`;
  } else if (cliUsable) {
    mode = 'cli';
    reason = `Local smolvm CLI ready at ${cliPath}.`;
  } else if (cliPath && !kvmAvailable && !hvfSupported) {
    reason = 'smolvm CLI is installed, but this container has no hardware hypervisor (/dev/kvm).';
  } else if (parsedServer && !serverReachable) {
    reason = `SMOLVM_SERVER_URL (${parsedServer.origin}) is configured but unreachable.`;
  }

  return {
    configuredServerUrl: parsedServer ? parsedServer.origin : null,
    serverReachable,
    cliInstalled: Boolean(cliPath),
    cliPath,
    kvmAvailable,
    hvfSupported,
    platform,
    arch,
    available: mode !== 'unavailable',
    mode,
    reason,
    mobileBridgeNote:
      'On Android and iOS builds, mobile OSes restrict raw hypervisor/KVM access. Connect the mobile app to a desktop or cloud host running smolvm (`SMOLVM_SERVER_URL=https://your-host`) to run hardware-isolated agent microVMs.',
  };
}

export async function runInSmolvmSandbox(input: {
  command: string[];
  image?: string;
  sandboxName?: string;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  runtime: 'smolvm-daemon' | 'smolvm-cli' | 'unavailable';
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  error?: string;
  setupHint?: string;
}> {
  const cmd = Array.isArray(input.command)
    ? input.command.map((c) => String(c)).filter((c) => c.length > 0 && c.length <= 2000).slice(0, 32)
    : [];
  if (cmd.length === 0) {
    return { ok: false, runtime: 'unavailable', error: 'Command array is required.' };
  }
  const image = String(input.image || 'alpine:3.20').trim();
  if (!DEFAULT_ALLOWED_IMAGES.has(image)) {
    return {
      ok: false,
      runtime: 'unavailable',
      error: `Image "${image}" is not in the allowlist. Allowed: ${Array.from(DEFAULT_ALLOWED_IMAGES).join(', ')}.`,
    };
  }
  const timeoutMs = Math.min(30_000, Math.max(1_000, Number(input.timeoutMs || 15_000)));
  const status = await probeSmolvmAvailability();

  if (status.mode === 'daemon' && status.configuredServerUrl) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      const apiKey = (process.env.SMOLVM_API_KEY || '').trim();
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const name = String(input.sandboxName || 'kinich-agent')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .slice(0, 40) || 'kinich-agent';

      const resp = await fetch(`${status.configuredServerUrl}/api/v1/sandboxes/run`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name, image, command: cmd, timeout_ms: timeoutMs }),
        signal: AbortSignal.timeout(timeoutMs + 3000),
      });
      const json: any = await resp.json().catch(() => null);
      if (!resp.ok) {
        return {
          ok: false,
          runtime: 'smolvm-daemon',
          error: json?.error || `SmolVM daemon returned HTTP ${resp.status}.`,
        };
      }
      return {
        ok: true,
        runtime: 'smolvm-daemon',
        stdout: String(json?.stdout || '').slice(0, 16_000),
        stderr: String(json?.stderr || '').slice(0, 8_000),
        exitCode: Number(json?.exit_code ?? json?.exitCode ?? 0),
      };
    } catch (err) {
      return {
        ok: false,
        runtime: 'smolvm-daemon',
        error: err instanceof Error ? err.message : 'SmolVM daemon call failed.',
      };
    }
  }

  if (status.mode === 'cli' && status.cliPath) {
    try {
      // Strictly execFile with argv array (no shell interpolation)
      const { stdout, stderr } = await execFileAsync(
        status.cliPath,
        ['machine', 'run', '--image', image, '--', ...cmd],
        { timeout: timeoutMs, maxBuffer: 512 * 1024 }
      );
      return {
        ok: true,
        runtime: 'smolvm-cli',
        stdout: String(stdout || '').slice(0, 16_000),
        stderr: String(stderr || '').slice(0, 8_000),
        exitCode: 0,
      };
    } catch (err: any) {
      return {
        ok: false,
        runtime: 'smolvm-cli',
        stdout: String(err?.stdout || '').slice(0, 16_000),
        stderr: String(err?.stderr || '').slice(0, 8_000),
        exitCode: typeof err?.code === 'number' ? err.code : 1,
        error: err?.message || 'SmolVM command failed.',
      };
    }
  }

  return {
    ok: false,
    runtime: 'unavailable',
    error: status.reason,
    setupHint:
      'Run SmolVM on macOS Apple Silicon or Linux KVM (`curl -fsSL https://smolmachines.com/install.sh | sh && smolvm serve`), then set SMOLVM_SERVER_URL as a server environment variable on your deployment host.',
  };
}

function resolveUserId(req: Request): string {
  const authUid = req.auth?.uid || req.firebaseUid;
  if (authUid) return String(authUid);
  const clientId = typeof req.headers['x-zeno-client-id'] === 'string' ? req.headers['x-zeno-client-id'].trim() : '';
  return clientId ? `guest_${clientId.slice(0, 64)}` : '';
}

export function createSmolvmRouter(): Router {
  const router = Router();

  router.get('/api/sandbox/runtime', async (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    const smolvm = await probeSmolvmAvailability();
    return res.json({
      ok: true,
      selectedRuntime: getUserSandboxRuntime(userId),
      runtimes: [
        {
          id: 'standard',
          name: 'Standard Cloud Sandbox',
          available: true,
          description: 'Built-in safe tool execution & API sandbox (always available on web, Android, and iOS).',
        },
        {
          id: 'auto',
          name: 'Auto (SmolVM when ready)',
          available: true,
          description: 'Uses hardware-isolated SmolVM microVMs when connected; falls back seamlessly to Standard.',
        },
        {
          id: 'smolvm',
          name: 'SmolVM MicroVM',
          available: smolvm.available,
          description: 'Hardware-isolated Linux microVMs via libkrun/KVM/HVF (smol-machines/smolvm).',
          repository: 'https://github.com/smol-machines/smolvm',
        },
      ],
      smolvm,
      allowedImages: Array.from(DEFAULT_ALLOWED_IMAGES),
    });
  });

  router.post('/api/sandbox/runtime', async (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ ok: false, error: 'Sign in required.' });
    const mode = String(req.body?.mode || 'auto') as SandboxRuntimeMode;
    if (!['auto', 'standard', 'smolvm'].includes(mode)) {
      return res.status(400).json({ ok: false, error: 'Invalid runtime mode. Use auto, standard, or smolvm.' });
    }
    const saved = setUserSandboxRuntime(userId, mode);
    const smolvm = await probeSmolvmAvailability();
    return res.json({ ok: true, selectedRuntime: saved, smolvm });
  });

  router.post('/api/sandbox/smolvm/probe', async (_req: Request, res: Response) => {
    const smolvm = await probeSmolvmAvailability();
    return res.json({ ok: true, smolvm });
  });

  router.post('/api/sandbox/smolvm/exec', async (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ ok: false, error: 'Sign in required to run microVM commands.' });
    const command = Array.isArray(req.body?.command) ? req.body.command : [];
    const image = typeof req.body?.image === 'string' ? req.body.image : 'alpine:3.20';
    const result = await runInSmolvmSandbox({ command, image });
    return res.status(result.ok ? 200 : result.runtime === 'unavailable' ? 503 : 400).json(result);
  });

  return router;
}
