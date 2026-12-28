/**
 * General-purpose Windows execution primitives with Safety Net:
 *  - Persistent warm PowerShell worker (eliminates ~800ms cold-start lag!)
 *  - Strict risk classifier ('safe' | 'confirm_needed' | 'blocked')
 *  - Safe abort / kill switch for running commands (Esc Stop)
 *  - Automatic Audit Log recording for every single action
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { AGENT_WORKSPACE } from './agentActions.mjs';
import { recordAudit } from './safetyNet.mjs';

const pendingApprovals = new Map();
const activeProcs = new Set();

const HARD_BLOCK_PATTERNS = [
  /\bformat\s+[a-z]:/i,
  /\bdiskpart\b/i,
  /\bbcdedit\b/i,
  /\bremove-item\b[^;\n]*\b(c:\\|c:\/|windows|system32|users\\[^\\]+\\?$)/i,
  /\b(rd|rmdir|del)\s+\/[sq]/i,
  /\.env\b/i,
  /SARVAM_API_KEY|SIMLI_API_KEY|OPENAI_API_KEY|GEMINI_API_KEY/i,
];

const CONFIRM_PATTERNS = [
  /\b(remove-item|del|erase|rm|rmdir|rd|clear-content)\b/i,
  /\b(stop-process|taskkill|kill|stop-service|restart-service)\b/i,
  /\b(move-item|rename-item|copy-item|mv|cp|ren)\b/i,
  /\b(set-item|set-itemproperty|new-itemproperty|remove-itemproperty|reg\s+(add|delete))\b/i,
  /\b(shutdown|restart-computer|stop-computer|logoff)\b/i,
  /\b(npm\s+(install|uninstall|i)|pip\s+install|winget|choco|scoop)\b/i,
  /\b(netsh|sc\s+(stop|delete|config)|schtasks)\b/i,
  /\b(out-file|set-content|add-content|>>?)\b/i,
  /\bgit\s+(push|reset\s+--hard|clean|checkout\s+--)\b/i,
];

export function classifyShellCommand(command, { strictAsk = false } = {}) {
  const cmd = String(command || '').trim();
  if (!cmd) return { level: 'blocked', reason: 'Empty command' };
  for (const re of HARD_BLOCK_PATTERNS) {
    if (re.test(cmd)) {
      return { level: 'blocked', reason: 'Blocked for safety (destructive system path or secret file).' };
    }
  }
  for (const re of CONFIRM_PATTERNS) {
    if (re.test(cmd)) {
      return { level: 'confirm_needed', reason: 'This command modifies files, processes, or system settings.' };
    }
  }
  if (strictAsk) {
    return { level: 'confirm_needed', reason: 'Strict Safety Net is ON — confirm before running any shell command.' };
  }
  return { level: 'safe', reason: 'Read-only or local inspection command.' };
}

// Persistent warm PowerShell daemon cuts Windows shell latency from ~900ms down to ~20ms!
let warmPs = null;
let warmBusy = false;
let warmQueue = [];
const END_MARKER = '__KILI_END_MARKER_9472__';

function ensureWarmPs() {
  if (warmPs && !warmPs.killed && warmPs.exitCode === null) return warmPs;
  const proc = spawn(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '-'],
    { cwd: AGENT_WORKSPACE, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  proc.on('exit', () => { warmPs = null; warmBusy = false; });
  proc.on('error', () => { warmPs = null; warmBusy = false; });
  warmPs = proc;
  return proc;
}

function runOnWarmPs(command, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const job = () => {
      warmBusy = true;
      let proc;
      try {
        proc = ensureWarmPs();
      } catch (err) {
        warmBusy = false;
        resolve({ ok: false, exitCode: -1, stdout: '', stderr: err.message, durationMs: Date.now() - started, summary: err.message });
        return;
      }
      const stdoutLines = [];
      const stderrChunks = [];
      let done = false;

      const rl = readline.createInterface({ input: proc.stdout });
      const onErr = (c) => { stderrChunks.push(c.toString('utf-8')); };
      proc.stderr.on('data', onErr);

      const finish = (ok, code, timedOut = false) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        rl.close();
        proc.stderr.off('data', onErr);
        warmBusy = false;
        const next = warmQueue.shift();
        if (next) next();
        const durationMs = Date.now() - started;
        resolve({
          ok,
          exitCode: code,
          timedOut,
          durationMs,
          stdout: stdoutLines.join('\n').trim().slice(0, 6000),
          stderr: stderrChunks.join('').trim().slice(0, 2500),
          summary: timedOut
            ? `Command timed out after ${Math.round(timeoutMs / 1000)}s`
            : ok
              ? `PowerShell succeeded (${durationMs}ms)`
              : `PowerShell exited with code ${code}`,
        });
      };

      const timer = setTimeout(() => {
        try { proc.kill(); } catch { /* ignore */ }
        warmPs = null;
        finish(false, -1, true);
      }, timeoutMs);

      rl.on('line', (line) => {
        if (line.startsWith(END_MARKER)) {
          const exitCode = Number(line.slice(END_MARKER.length + 1)) || 0;
          finish(exitCode === 0, exitCode, false);
        } else {
          stdoutLines.push(line);
        }
      });

      const wrapped = `try { $global:LASTEXITCODE = 0; ${command} } catch { Write-Error $_; $global:LASTEXITCODE = 1 }; Write-Output "${END_MARKER}:$global:LASTEXITCODE"\n`;
      try {
        proc.stdin.write(wrapped, 'utf-8');
      } catch (err) {
        finish(false, -1, false);
      }
    };

    if (warmBusy) warmQueue.push(job);
    else job();
  });
}

export function runPowerShell(command, { cwd = AGENT_WORKSPACE, timeoutMs = 15000, risk = 'safe' } = {}) {
  // Use ultra-fast persistent warm PowerShell worker for default workspace commands!
  if (cwd === AGENT_WORKSPACE && process.platform === 'win32') {
    return runOnWarmPs(command, timeoutMs).then((res) => {
      recordAudit({ tool: 'run_shell', action: 'exec', detail: command, risk, ok: res.ok, durationMs: res.durationMs });
      return res;
    });
  }
  return new Promise((resolve) => {
    const started = Date.now();
    const safeCwd = fs.existsSync(cwd) ? cwd : AGENT_WORKSPACE;
    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { cwd: safeCwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    activeProcs.add(child);
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.on('data', (c) => { stdout = (stdout + c.toString('utf-8')).slice(0, 6000); });
    child.stderr.on('data', (c) => { stderr = (stderr + c.toString('utf-8')).slice(0, 3000); });
    child.on('error', (err) => {
      clearTimeout(timer);
      activeProcs.delete(child);
      const out = { ok: false, exitCode: -1, stdout: '', stderr: err.message, durationMs: Date.now() - started, summary: err.message };
      recordAudit({ tool: 'run_shell', action: 'exec', detail: command, risk, ok: false, durationMs: out.durationMs });
      resolve(out);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      activeProcs.delete(child);
      const durationMs = Date.now() - started;
      const out = {
        ok: code === 0 && !timedOut,
        exitCode: code,
        timedOut,
        durationMs,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        summary: timedOut
          ? `Command timed out after ${Math.round(timeoutMs / 1000)}s`
          : code === 0
            ? `PowerShell succeeded (${durationMs}ms)`
            : `PowerShell exited with code ${code}`,
      };
      recordAudit({ tool: 'run_shell', action: 'exec', detail: command, risk, ok: out.ok, durationMs });
      resolve(out);
    });
  });
}

export function killAllActiveShells() {
  let killed = 0;
  for (const child of activeProcs) {
    try { child.kill(); killed++; } catch { /* ignore */ }
  }
  activeProcs.clear();
  if (warmPs) {
    try { warmPs.kill(); killed++; } catch { /* ignore */ }
    warmPs = null;
    warmBusy = false;
    warmQueue = [];
  }
  recordAudit({ tool: 'safety_net', action: 'kill_switch', detail: `Stopped ${killed} active shell worker(s)`, risk: 'safe', ok: true });
  return { ok: true, killed };
}

export function queueShellApproval({ command, reason, cwd = AGENT_WORKSPACE }) {
  const id = crypto.randomBytes(6).toString('hex');
  pendingApprovals.set(id, { command, reason, cwd, createdAt: Date.now() });
  recordAudit({ tool: 'run_shell', action: 'approval_queued', detail: command, risk: 'pending', ok: true });
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, v] of pendingApprovals) {
    if (v.createdAt < cutoff) pendingApprovals.delete(k);
  }
  return { id, command, reason };
}

export async function consumeShellApproval(id, approved) {
  const entry = pendingApprovals.get(id);
  if (!entry) {
    return { ok: false, summary: 'Approval expired or not found.' };
  }
  pendingApprovals.delete(id);
  if (!approved) {
    recordAudit({ tool: 'run_shell', action: 'approval_skipped', detail: entry.command, risk: 'skipped', ok: true });
    return { ok: false, skipped: true, command: entry.command, summary: 'Cancelled by user.' };
  }
  const check = classifyShellCommand(entry.command, { strictAsk: false });
  if (check.level === 'blocked') {
    recordAudit({ tool: 'run_shell', action: 'blocked', detail: entry.command, risk: 'blocked', ok: false });
    return { ok: false, command: entry.command, summary: check.reason };
  }
  const res = await runPowerShell(entry.command, { cwd: entry.cwd, risk: 'approved' });
  return { ...res, command: entry.command };
}

export function inspectEnvironmentSummary() {
  const userHome = process.env.USERPROFILE || '';
  return {
    os: `${process.platform} (${process.arch})`,
    node: process.version,
    workspace: AGENT_WORKSPACE,
    desktop: userHome ? path.join(userHome, 'Desktop') : '',
    downloads: userHome ? path.join(userHome, 'Downloads') : '',
    documents: userHome ? path.join(userHome, 'Documents') : '',
  };
}
