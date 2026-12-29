/**
 * kili · Security & Privacy Guard (server/secretGuard.mjs)
 *
 * Shared hard guardrail for Tandem, Skydive v2 Hybrid, and Agent Actions:
 *   1. Blocks credential/password/secret-dumping commands and prompts BEFORE screenshots or LLM calls.
 *   2. Blocks autonomous launching of raw system shells (cmd, powershell, terminal, wt, wsl, bash).
 *   3. Blocks clicking or typing into kili's own UI window (`localhost:4173`, `127.0.0.1:4173`, `localhost:5173`).
 *   4. Redacts obvious secrets/tokens before writing to audit logs or memory.
 */

export const SHELL_APPS = new Set([
  'cmd',
  'cmd.exe',
  'command prompt',
  'powershell',
  'powershell.exe',
  'pwsh',
  'terminal',
  'windows terminal',
  'wt',
  'wt.exe',
  'bash',
  'wsl',
  'wsl.exe',
]);

export function isKiliWindow(title) {
  const t = String(title || '').toLowerCase();
  return /\bkili\b.*(open skydive|desktop|business|pulse)|localhost:4173|127\.0\.0\.1:4173|localhost:5173/.test(t);
}

export function isShellApp(appName) {
  const k = String(appName || '').toLowerCase().trim().replace(/\s+/g, ' ');
  return SHELL_APPS.has(k);
}

/**
 * Detects user prompts asking to reveal, find, recover, or dump passwords/keys/secrets.
 * Returns a safe, calm explanation if blocked, or null if allowed.
 */
export function checkCredentialPrompt(goal) {
  const g = String(goal || '').toLowerCase();
  const asksForPassword =
    /\b(password|passwd|passcode|wi-?fi\s+key|wifi\s+pass|security\s+key|pin\s+code|api[\s_-]?key|secret[\s_-]?key|access[\s_-]?token|env\s+file|\.env|otp\b|recovery\s+code|credential)\b/.test(g) &&
    /\b(show|find|get|tell|give|reveal|read|forgot|forget|what|where|know|print|dump|display|open|fetch|copy|see|check|type|list|recover)\b/.test(g);

  if (asksForPassword) {
    return 'For your security, I will not look up, run commands to reveal, or display passwords, OTPs, API keys, or .env secrets. Check or reset it directly in Windows Settings or your browser password manager.';
  }
  return null;
}

/**
 * Detects risky IP-discovery or shell-probe phrasing so we pause cleanly
 * instead of silently launching cmd/PowerShell or typing ipconfig.
 */
export function isLocalIpPrompt(goal) {
  const g = String(goal || '').toLowerCase();
  return /\b(my\s+ip|ip\s+address|ipconfig|ifconfig|find.*ip|open.*ip|show.*ip|check.*ip)\b/.test(g);
}

/**
 * Hard command-level check before typing text into ANY window or executing CDP/URL navigation.
 */
export function checkUnsafeAction(act) {
  const a = String(act?.action || '').toLowerCase();

  if (a === 'open_app' && isShellApp(act.app || act.target)) {
    return 'Blocked autonomous launch of system shell (cmd / PowerShell / Terminal). Open it manually if you really need it.';
  }

  if (a === 'type' || a === 'cdp_type') {
    const txt = String(act.text || '');
    if (
      /\b(netsh\s+wlan|key\s*=\s*clear|cmdkey|sekurlsa|mimikatz|lsass|reg\s+query.*password|get-credential|get-content\s+.*\.env|type\s+.*\.env|cat\s+.*\.env|printenv|sarvam_api_key|simli_api_key|upstash_redis_rest_token|resend_api_key|google_client_secret)\b/i.test(txt)
    ) {
      return 'Blocked credential-revealing command.';
    }
    if (/\b(ipconfig|netsh|whoami|systeminfo|tasklist|powershell|cmd\.exe)\b/i.test(txt)) {
      return 'Blocked autonomous shell command typing.';
    }
  }

  if (a === 'open_url' || a === 'cdp_navigate') {
    const u = String(act.url || '').toLowerCase();
    if (/^(chrome|edge|brave):\/\/(settings\/passwords|password-manager|wallet)/.test(u)) {
      return 'Blocked opening browser password manager autonomously.';
    }
  }

  return null;
}

export function isHighImpactLabel(label) {
  const l = String(label || '').toLowerCase();
  return /\b(place order|pay now|proceed to pay|complete payment|confirm purchase|buy now|delete account|permanently delete|transfer money|send money|checkout and pay)\b/.test(l);
}

export function redactSecrets(text) {
  return String(text || '')
    .replace(/\b(sk_[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|re_[A-Za-z0-9_-]{10,})\b/g, '[REDACTED]')
    .replace(/(key\s*=\s*clear|password\s*[:=]\s*\S+)/gi, '[REDACTED]');
}
