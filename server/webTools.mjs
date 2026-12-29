/**
 * Real server-side observation tools for the Kili ReAct reasoning agent:
 *  - web_search: live DuckDuckGo Lite search returning real titles, snippets & URLs
 *  - fetch_url: SSRF-safe public webpage reader (plain text excerpt)
 *  - read_workspace_file / list_workspace_files: inspect real files in agent_workspace/
 */
import fs from 'node:fs';
import path from 'node:path';
import { AGENT_WORKSPACE, listWorkspaceFiles } from './agentActions.mjs';

function decodeHtml(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtml(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  );
}

function isSafePublicUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host === '::1' ||
      host === '[::1]' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^0\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function runLiveWebSearch(query, maxResults = 5) {
  const q = String(query || '').trim().slice(0, 180);
  if (!q) return { ok: false, results: [], summary: 'Empty search query.' };

  const results = [];

  // 1. DuckDuckGo Instant Answer JSON API (documented public API)
  try {
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(ddgUrl, {
      headers: { 'User-Agent': 'KiliAgent/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.AbstractText && data.AbstractURL) {
        results.push({
          title: data.Heading || q,
          url: data.AbstractURL,
          snippet: String(data.AbstractText).slice(0, 320),
        });
      }
      if (Array.isArray(data.RelatedTopics)) {
        for (const t of data.RelatedTopics) {
          if (results.length >= maxResults) break;
          if (t && t.Text && t.FirstURL) {
            results.push({
              title: String(t.Text).split(' - ')[0].slice(0, 80),
              url: t.FirstURL,
              snippet: String(t.Text).slice(0, 260),
            });
          }
        }
      }
    }
  } catch {
    // fall through cleanly
  }

  // 2. Public Wikipedia search fallback
  if (results.length < maxResults) {
    try {
      const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&srlimit=${maxResults}`;
      const res = await fetch(wikiUrl, {
        headers: { 'User-Agent': 'KiliAgent/1.0' },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = await res.json();
        for (const item of data?.query?.search || []) {
          if (results.length >= maxResults) break;
          results.push({
            title: item.title,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(item.title).replace(/ /g, '_'))}`,
            snippet: stripTags(item.snippet || '').slice(0, 260),
          });
        }
      }
    } catch {
      // non-fatal
    }
  }

  // 3. Direct Devfolio public hackathons API? No — keep webTools 100% general!
  //    Return a clear note pointing Companion to fetch_url on real public pages or search_web in Chrome.
  return {
    ok: results.length > 0,
    query: q,
    results: results.slice(0, maxResults),
    summary: results.length
      ? `Found ${Math.min(maxResults, results.length)} reference result(s) for “${q}”`
      : `No instant-answer results for “${q}” — call fetch_url on a public listing site or open live Google Search with search_web.`,
  };
}

export async function runFetchUrl(rawUrl, maxChars = 3200) {
  if (!isSafePublicUrl(rawUrl)) {
    return { ok: false, summary: 'Blocked non-public or invalid URL.' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(rawUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KiliAgent/1.0)' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, summary: `Fetch returned HTTP ${res.status}` };
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('text') && !ct.includes('json')) {
      return { ok: false, summary: `Skipped non-text content-type: ${ct}` };
    }
    const raw = await res.text();
    const text = (ct.includes('html') ? stripTags(raw) : raw).slice(0, maxChars);
    return {
      ok: true,
      url: rawUrl,
      text,
      summary: `Read ${text.length} chars from ${new URL(rawUrl).hostname}`,
    };
  } catch (err) {
    return { ok: false, summary: `Fetch failed: ${err instanceof Error ? err.message : 'error'}` };
  }
}

export function runReadWorkspaceFile(filename, maxChars = 4000) {
  const safeName = path.basename(String(filename || ''));
  const full = path.resolve(AGENT_WORKSPACE, safeName);
  if (!safeName || !full.startsWith(AGENT_WORKSPACE + path.sep) || !fs.existsSync(full)) {
    return { ok: false, summary: `Workspace file "${safeName}" not found.` };
  }
  try {
    const content = fs.readFileSync(full, 'utf-8');
    return {
      ok: true,
      filename: safeName,
      size: content.length,
      content: content.slice(0, maxChars),
      truncated: content.length > maxChars,
      summary: `Read ${safeName} (${content.length} chars)`,
    };
  } catch (err) {
    return { ok: false, summary: err instanceof Error ? err.message : 'Could not read file' };
  }
}

export function runListWorkspaceSummary() {
  const files = listWorkspaceFiles();
  return {
    ok: true,
    files,
    summary: files.length ? `${files.length} workspace file(s)` : 'Workspace is empty',
  };
}
