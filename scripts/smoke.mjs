#!/usr/bin/env node
/**
 * Tectonic smoke harness — no dependencies.
 *
 * Drives headless Chromium over the DevTools Protocol (CDP) using Node 24's
 * global WebSocket + fetch. No playwright/puppeteer required.
 *
 * Usage:
 *   BASE_URL=http://localhost:3000 DEMO_EMAIL=owner@rehman.example \
 *   DEMO_PASSWORD=... node scripts/smoke.mjs [--only <regex>] [--list]
 *                                            [--public-only] [--json <path>]
 *
 * Env:
 *   BASE_URL            default http://localhost:3000
 *   DEMO_EMAIL          demo login email (coordinator-supplied)
 *   DEMO_PASSWORD       demo login password (coordinator-supplied, never logged)
 *   SMOKE_TENANT        tenant slug, default rehman
 *   SMOKE_TENANT2       second tenant slug checked as optional, default alnoor
 *   CHROME_PATH         chromium binary, default /opt/meta-chromium/chrome
 *                       (CHROMIUM_PATH also accepted)
 *   SMOKE_TIMEOUT_MS    per-route navigation timeout, default 30000
 *   SMOKE_SETTLE_MS     max post-load settle wait, default 4000
 *   SMOKE_IGNORE_CONSOLE  regex of console errors to ignore
 *   SMOKE_EXTRA_ROUTES  comma-separated extra paths to check (authenticated)
 *   SMOKE_STRICT=1      optional-route failures also fail the run
 *   SMOKE_PUBLIC_ONLY=1 only unauthenticated routes (no credentials needed)
 *   SMOKE_HTTP_ONLY=1   no browser: assert HTTP 200 + landing path via fetch
 *                       only (console errors NOT checked). Fallback for
 *                       environments whose Chromium cannot reach the app —
 *                       note the VM's /opt/meta-chromium build hard-blocks
 *                       loopback navigation (ERR_BLOCKED_BY_LOCAL_NETWORK_
 *                       ACCESS_CHECKS, verified 2026-12-25); for full smoke
 *                       point CHROME_PATH at a stock Chromium or BASE_URL
 *                       at a reachable staging URL.
 *
 * Exit codes: 0 = pass (warnings/skips allowed), 1 = route failures,
 *             2 = preflight failure (app unreachable, login failed,
 *                 credentials missing, browser failed to start).
 *
 * scripts/screenshots.mjs imports the CDP client + login from this file;
 * importing it has no side effects (main() only runs when invoked directly).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function getConfig(env = process.env) {
  return {
    baseUrl: (env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
    email: env.DEMO_EMAIL || '',
    password: env.DEMO_PASSWORD || '',
    tenant: env.SMOKE_TENANT || env.TENANT || 'rehman',
    tenant2: env.SMOKE_TENANT2 || 'alnoor',
    chromePath: env.CHROME_PATH || env.CHROMIUM_PATH || '/opt/meta-chromium/chrome',
    timeoutMs: Number(env.SMOKE_TIMEOUT_MS || 30000),
    settleMs: Number(env.SMOKE_SETTLE_MS || 4000),
    strict: env.SMOKE_STRICT === '1',
    publicOnly: env.SMOKE_PUBLIC_ONLY === '1',
    ignoreConsole: env.SMOKE_IGNORE_CONSOLE ? new RegExp(env.SMOKE_IGNORE_CONSOLE, 'i') : null,
    extraRoutes: (env.SMOKE_EXTRA_ROUTES || '').split(',').map((s) => s.trim()).filter(Boolean),
    viewport: { width: 1440, height: 900 },
  };
}

/* ------------------------------------------------------------------ login */

/** POST /api/auth/sign-in, return { cookies: [{name,value,...}], data }. */
export async function login(cfg) {
  if (!cfg.email || !cfg.password) {
    throw Object.assign(
      new Error('DEMO_EMAIL / DEMO_PASSWORD not set (coordinator supplies them); ' +
        'use SMOKE_PUBLIC_ONLY=1 for unauthenticated routes only'),
      { preflight: true },
    );
  }
  let res;
  try {
    res = await fetch(`${cfg.baseUrl}/api/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: cfg.email, password: cfg.password }),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
  } catch (e) {
    throw Object.assign(new Error(`sign-in request failed: ${e.message}`), { preflight: true });
  }
  const text = await res.text().catch(() => '');
  let body = null;
  try { body = JSON.parse(text); } catch { /* non-JSON error page */ }
  if (!res.ok || body?.ok === false) {
    const msg = body?.error?.message || text.slice(0, 200) || res.statusText;
    throw Object.assign(new Error(`sign-in failed: HTTP ${res.status} ${msg}`), { preflight: true });
  }
  const raw = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  const cookies = raw.map(parseSetCookie).filter(Boolean);
  if (!cookies.some((c) => c.name === 'tectonic_session')) {
    console.warn(`warn: sign-in returned no tectonic_session cookie (got: ${cookies.map((c) => c.name).join(', ') || 'none'})`);
  }
  return { cookies, data: body?.data ?? body ?? {} };
}

function parseSetCookie(line) {
  const parts = String(line).split(';').map((s) => s.trim());
  const eq = parts[0]?.indexOf('=');
  if (!parts[0] || eq < 1) return null;
  const cookie = { name: parts[0].slice(0, eq), value: parts[0].slice(eq + 1) };
  for (const attr of parts.slice(1)) {
    const [k, v] = attr.split('=').map((s) => s?.trim());
    const key = k.toLowerCase();
    if (key === 'path') cookie.path = v;
    else if (key === 'domain') cookie.domain = v;
    else if (key === 'httponly') cookie.httpOnly = true;
    else if (key === 'secure') cookie.secure = true;
    else if (key === 'samesite') cookie.sameSite = v;
  }
  return cookie;
}

/** Cheap reachability probe; throws {preflight} if the app is not answering. */
export async function preflight(cfg) {
  let res;
  try {
    res = await fetch(`${cfg.baseUrl}/api/health`, { signal: AbortSignal.timeout(8000) });
  } catch (e) {
    throw Object.assign(
      new Error(`app unreachable at ${cfg.baseUrl} (${e.cause?.code || e.message}). ` +
        'Start it first (npm run dev / npm start) or set BASE_URL.'),
      { preflight: true },
    );
  }
  const body = await res.json().catch(() => null);
  if (res.status === 404) console.warn('warn: GET /api/health returned 404; continuing');
  else if (!res.ok) console.warn(`warn: GET /api/health returned HTTP ${res.status}; continuing`);
  return body;
}

/* ------------------------------------------------------------- CDP client */

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id != null && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result ?? {});
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) {
          try { fn(msg.params ?? {}, msg.sessionId); } catch { /* listener bug must not kill CDP */ }
        }
      }
    });
    ws.addEventListener('close', () => {
      for (const { reject } of this.pending.values()) reject(new Error('CDP websocket closed'));
      this.pending.clear();
    });
  }
  send(method, params = {}, sessionId, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }
  /** Resolve on the next matching event, or reject after timeoutMs. */
  once(method, { sessionId, timeoutMs = 30000, match } = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { off(); reject(new Error(`timed out waiting for ${method}`)); }, timeoutMs);
      const off = this.on(method, (params, sid) => {
        if (sessionId && sid !== sessionId) return;
        if (match && !match(params)) return;
        clearTimeout(timer); off(); resolve(params);
      });
    });
  }
}

const CONSOLE_IGNORE = [
  /favicon\.ico/i,
  /Download the React DevTools/i,
  /\[Fast Refresh\]/i,
  /webpack-hmr|hot-update/i,
];

class Page {
  constructor(cdp, sessionId, cfg) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.cfg = cfg;
    this.errors = [];
    this.warnings = 0;
    this.docStatus = null;
    this.pendingRequests = new Set();
    const mine = (fn) => (params, sid) => { if (sid === sessionId) fn(params); };
    cdp.on('Runtime.consoleAPICalled', mine((p) => {
      const text = (p.args ?? []).map(argText).join(' ').trim();
      if (p.type === 'error' || p.type === 'assert') this.pushError(`console: ${text}`);
      else if (p.type === 'warning') this.warnings++;
    }));
    cdp.on('Runtime.exceptionThrown', mine((p) => {
      const d = p.exceptionDetails ?? {};
      this.pushError(`exception: ${d.exception?.description || d.text || 'unknown'}`.split('\n')[0]);
    }));
    cdp.on('Log.entryAdded', mine((p) => {
      if (p.entry?.level === 'error') this.pushError(`log: ${p.entry.text}`);
    }));
    cdp.on('Network.requestWillBeSent', mine((p) => {
      if (!/^(data|blob|chrome):/.test(p.request?.url ?? '')) this.pendingRequests.add(p.requestId);
    }));
    const done = mine((p) => this.pendingRequests.delete(p.requestId));
    cdp.on('Network.loadingFinished', done);
    cdp.on('Network.loadingFailed', mine((p) => {
      this.pendingRequests.delete(p.requestId);
      // ERR_ABORTED is routine (cancelled prefetches, HMR); real failures matter.
      if (p.errorText && !/ERR_ABORTED|ERR_BLOCKED_BY_CLIENT/.test(p.errorText) && p.type === 'Document') {
        this.pushError(`network: document failed ${p.errorText}`);
      }
    }));
    cdp.on('Network.responseReceived', mine((p) => {
      if (p.type === 'Document') this.docStatus = p.response?.status ?? this.docStatus;
    }));
  }
  pushError(text) {
    const clean = String(text).replace(/\s+/g, ' ').slice(0, 300);
    if (CONSOLE_IGNORE.some((re) => re.test(clean))) return;
    if (this.cfg.ignoreConsole?.test(clean)) return;
    if (!this.errors.includes(clean)) this.errors.push(clean);
  }
  send(method, params, timeoutMs) {
    return this.cdp.send(method, params, this.sessionId, timeoutMs);
  }
  async evaluate(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (exceptionDetails) {
      throw new Error(`evaluate failed: ${exceptionDetails.exception?.description || exceptionDetails.text}`);
    }
    return result?.value;
  }
  async setCookies(cookies) {
    const url = this.cfg.baseUrl;
    const host = new URL(url).hostname;
    for (const c of cookies) {
      await this.send('Network.setCookie', {
        name: c.name, value: c.value, url,
        domain: c.domain || host, path: c.path || '/',
        httpOnly: !!c.httpOnly,
        secure: url.startsWith('https:') ? true : !!c.secure,
        ...(c.sameSite ? { sameSite: capitalise(c.sameSite) } : {}),
      }).catch((e) => console.warn(`warn: could not set cookie ${c.name}: ${e.message}`));
    }
  }
  /**
   * Navigate and wait robustly: load event, readyState complete, fonts ready,
   * then network-quiet (capped). Returns {status, finalUrl, title, links, errors, ms}.
   */
  async goto(pathOrUrl, { timeoutMs = this.cfg.timeoutMs, settleMs = this.cfg.settleMs } = {}) {
    const url = /^[a-z][a-z0-9+.-]*:/i.test(pathOrUrl) ? pathOrUrl : this.cfg.baseUrl + pathOrUrl;
    this.errors = [];
    this.warnings = 0;
    this.docStatus = null;
    this.pendingRequests.clear();
    const started = Date.now();
    const loaded = this.cdp.once('Page.loadEventFired', { sessionId: this.sessionId, timeoutMs })
      .catch(() => null); // a page can be usable without load firing (long-poll); readyState decides
    const nav = await this.send('Page.navigate', { url }, timeoutMs);
    if (nav.errorText && !/ERR_ABORTED/.test(nav.errorText)) {
      const hint = /LOCAL_NETWORK_ACCESS/.test(nav.errorText)
        ? ' — this Chromium build blocks local-network navigation; set CHROME_PATH to a stock Chromium, use a reachable BASE_URL, or SMOKE_HTTP_ONLY=1'
        : '';
      throw new Error(`navigation failed: ${nav.errorText}${hint}`);
    }
    await loaded;
    // readyState + a non-empty body, polled.
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const state = await this.evaluate(
        `({ready: document.readyState, text: (document.body?.innerText || '').trim().length})`,
      ).catch(() => null);
      if (state?.ready === 'complete' && state.text > 0) break;
      if (Date.now() > deadline) break;
      await sleep(150);
    }
    await this.evaluate(
      `Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise(r => setTimeout(r, 2000))]).then(() => true)`,
    ).catch(() => null);
    // Network-quiet: pending==0 sustained 250ms, capped at settleMs.
    const settleDeadline = Date.now() + settleMs;
    let quietSince = null;
    while (Date.now() < settleDeadline) {
      if (this.pendingRequests.size === 0) {
        quietSince ??= Date.now();
        if (Date.now() - quietSince >= 250) break;
      } else quietSince = null;
      await sleep(100);
    }
    const info = await this.evaluate(`({
      url: location.href, title: document.title,
      dir: document.documentElement.dir || '', theme: document.documentElement.dataset.theme || '',
      text: (document.body?.innerText || '').slice(0, 400),
      links: [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')),
    })`).catch(() => ({ url, title: '', links: [], text: '' }));
    if (/Application error|Unhandled Runtime Error|Internal Server Error/i.test(info.text ?? '')) {
      this.pushError('page renders an application-error screen');
    }
    return {
      status: this.docStatus, finalUrl: info.url, title: info.title,
      dir: info.dir, theme: info.theme, links: info.links ?? [],
      errors: [...this.errors], warnings: this.warnings, ms: Date.now() - started,
    };
  }
  /** Click first visible button/link whose text or aria-label matches; returns matched label or null. */
  async clickByText(patterns) {
    const pats = (Array.isArray(patterns) ? patterns : [patterns]).map(String);
    return this.evaluate(`(() => {
      const pats = ${JSON.stringify(pats)}.map(p => new RegExp(p, 'i'));
      const els = [...document.querySelectorAll('button, a, [role="button"], [role="tab"]')];
      for (const el of els) {
        const label = (el.getAttribute('aria-label') || el.innerText || el.textContent || '').trim();
        if (!label || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (pats.some(p => p.test(label))) { el.scrollIntoView({block: 'center'}); el.click(); return label.slice(0, 80); }
      }
      return null;
    })()`);
  }
  async pressKey(key, { modifiers = 0 } = {}) {
    const vk = { Enter: 13, Escape: 27, Tab: 9 }[key] ?? key.toUpperCase().charCodeAt(0);
    for (const type of ['rawKeyDown', 'keyUp']) {
      await this.send('Input.dispatchKeyEvent', {
        type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
        windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers,
      });
    }
  }
  async screenshot(filePath, { fullPage = false } = {}) {
    let clip;
    if (fullPage) {
      const m = await this.send('Page.getLayoutMetrics');
      const size = m.cssContentSize ?? m.contentSize;
      clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
    }
    const { data } = await this.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: fullPage, ...(clip ? { clip } : {}),
    }, 60000);
    const buf = Buffer.from(data, 'base64');
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, buf);
    return buf;
  }
}

function argText(a) {
  if (a.value !== undefined) return typeof a.value === 'string' ? a.value : JSON.stringify(a.value);
  return a.description || a.type || '';
}
const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** Launch headless Chromium; returns { page, close() }. */
export async function launchBrowser(cfg) {
  if (!fs.existsSync(cfg.chromePath)) {
    throw Object.assign(new Error(`chromium not found at ${cfg.chromePath}; set CHROME_PATH`), { preflight: true });
  }
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tectonic-chrome-'));
  const extraArgs = (process.env.CHROME_EXTRA_ARGS || '').split(/\s+/).filter(Boolean);
  // The VM's /opt/meta-chromium build refuses to start without a Hatch WebGL
  // domain policy (file + its SHA-256 as switches). An empty allow-list is
  // correct here: the ERP needs no WebGL. Stock Chromium ignores the switches,
  // but only pass them for the meta build (CHROME_WEBGL_POLICY=0 disables,
  // =1 forces for other builds).
  const webglPolicy = process.env.CHROME_WEBGL_POLICY === '1' ||
    (process.env.CHROME_WEBGL_POLICY !== '0' && cfg.chromePath.includes('meta-chromium'));
  const policyArgs = [];
  if (webglPolicy) {
    const policy = 'hatch-webgl-allowed-domains-v1\n';
    const policyFile = path.join(userDataDir, 'webgl-domains.txt');
    fs.writeFileSync(policyFile, policy);
    policyArgs.push(
      `--hatch-webgl-allowed-domains-file=${policyFile}`,
      `--hatch-webgl-allowed-domains-sha256=${createHash('sha256').update(policy).digest('hex')}`,
    );
  }
  const proc = spawn(cfg.chromePath, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`,
    `--window-size=${cfg.viewport.width},${cfg.viewport.height}`,
    '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions',
    '--no-first-run', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb',
    ...policyArgs, ...extraArgs,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(
      new Error(`chromium did not announce DevTools within 20s. stderr tail: ${stderr.slice(-500)}`),
      { preflight: true })), 20000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk;
      const m = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(Object.assign(new Error(`chromium exited early (code ${code}). stderr tail: ${stderr.slice(-500)}`),
        { preflight: true }));
    });
    proc.on('error', (e) => { clearTimeout(timer); reject(Object.assign(e, { preflight: true })); });
  }).catch((e) => { try { proc.kill('SIGKILL'); } catch { /* already gone */ } throw e; });

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', (e) => reject(Object.assign(
      new Error(`CDP websocket failed: ${e.message ?? 'unknown'}`), { preflight: true })), { once: true });
  });
  const cdp = new Cdp(ws);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const page = new Page(cdp, sessionId, cfg);
  for (const domain of ['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable']) {
    await page.send(domain).catch(() => null);
  }
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: cfg.viewport.width, height: cfg.viewport.height, deviceScaleFactor: 1, mobile: false,
  });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    .catch(() => null);
  // Best effort: pre-grant local-network access for the app origin (helps
  // stock Chromium builds that prompt; the meta build ignores it).
  for (const name of ['local-network-access', 'local-network']) {
    await cdp.send('Browser.setPermission',
      { permission: { name }, setting: 'granted', origin: cfg.baseUrl }).catch(() => null);
  }

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    try { await cdp.send('Browser.close', {}, undefined, 3000); } catch { /* fall through to kill */ }
    try { ws.close(); } catch { /* ignore */ }
    if (!proc.killed) proc.kill('SIGTERM');
    await Promise.race([new Promise((r) => proc.once('exit', r)), sleep(3000)]);
    if (!proc.killed) { try { proc.kill('SIGKILL'); } catch { /* ignore */ } }
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };
  return { page, close };
}

/* ----------------------------------------------------------------- routes */

/**
 * Route table. entry: {label, path, auth, optional?, expect? (RegExp the final
 * pathname must match; default exact path), discover? {from:[paths], pattern,
 * fallback?} for record pages whose id is scraped from a list page's links}.
 */
export function buildRoutes(cfg) {
  const t = cfg.tenant;
  const R = (label, p, opts = {}) => ({ label, path: p, auth: true, ...opts });
  const pub = (label, p, opts = {}) => R(label, p, { auth: false, ...opts });
  const disc = (label, from, pattern, opts = {}) =>
    ({ label, auth: true, discover: { from, pattern, fallback: opts.fallback }, ...opts });
  const routes = [
    // Marketing + auth (unauthenticated, checked before login)
    pub('landing', '/'),
    pub('waitlist', '/waitlist'),
    pub('waitlist done', '/waitlist/done'),
    pub('sign-in', '/sign-in'),
    pub('sign-up', '/sign-up'),
    pub('verify', '/verify'),
    // Onboarding steps
    ...['welcome', 'business-type', 'questions', 'modules', 'describe', 'follow-up', 'branding']
      .map((s) => R(`onboarding ${s}`, `/onboarding/${s}`)),
    // Opened cold there is nothing to build, so the step sends you back to pick a business type.
    R('onboarding building', '/onboarding/building', { expect: /^\/onboarding\/(building|business-type)$/ }),
    // Dev harness
    R('dev ui', '/dev/ui'),
    R('dev screens index', '/dev/screens'),
    ...['Inventory_01_Dashboard', 'Sales_01_Dashboard', 'Onboarding_05_Describe',
      'POS_01_Register', 'Settings_03_Permissions', 'People_01_Dashboard']
      .map((n) => R(`dev screen ${n}`, `/dev/screens/${n}`)),
    // Workspace
    R('workspace home', `/${t}`),
    R('onboarding live', `/${t}/onboarding/live`),
    R('second tenant home', `/${cfg.tenant2}`, { optional: true }),
    // Sales
    R('sales dashboard', `/${t}/sales`),
    R('sales pipeline', `/${t}/sales/pipeline`),
    R('sales customers', `/${t}/sales/customers`),
    R('sales orders', `/${t}/sales/orders`),
    R('sales invoices', `/${t}/sales/invoices`),
    R('sales new invoice', `/${t}/sales/invoices/new`),
    disc('sales deal record', [`/${t}/sales/pipeline`], new RegExp(`^/${t}/sales/deals/[^/]+$`)),
    disc('sales customer record', [`/${t}/sales/customers`], new RegExp(`^/${t}/sales/customers/(?!new$)[^/]+$`)),
    disc('sales quote record', [`/${t}/sales/orders`], new RegExp(`^/${t}/sales/quotes/[^/]+$`)),
    // POS
    R('pos root', `/${t}/pos`, { expect: new RegExp(`^/${t}/pos(/register)?$`) }),
    R('pos register', `/${t}/pos/register`),
    R('pos orders', `/${t}/pos/orders`),
    R('pos day-end', `/${t}/pos/day-end`),
    disc('pos shift close', [`/${t}/pos/day-end`, `/${t}/pos/orders`],
      new RegExp(`^/${t}/pos/shifts/[^/]+/close$`)),
    // Inventory
    R('inventory dashboard', `/${t}/inventory`),
    R('inventory products', `/${t}/inventory/products`),
    R('inventory stock', `/${t}/inventory/stock`),
    R('inventory movements', `/${t}/inventory/movements`),
    R('inventory new transfer', `/${t}/inventory/transfers/new`),
    R('inventory reorder', `/${t}/inventory/reorder`),
    disc('inventory product record', [`/${t}/inventory/products`],
      new RegExp(`^/${t}/inventory/products/(?!new$)[^/]+$`)),
    disc('inventory stock count', [`/${t}/inventory`, `/${t}/inventory/stock`],
      new RegExp(`^/${t}/inventory/counts/[^/]+$`)),
    // Purchasing
    R('purchasing dashboard', `/${t}/purchasing`),
    R('purchasing requisitions', `/${t}/purchasing/requisitions`),
    R('purchasing orders', `/${t}/purchasing/orders`),
    R('purchasing bills', `/${t}/purchasing/bills`),
    R('purchasing suppliers', `/${t}/purchasing/suppliers`),
    disc('purchasing PO record', [`/${t}/purchasing/orders`],
      new RegExp(`^/${t}/purchasing/orders/(?!new$)[^/]+$`)),
    disc('purchasing RFQ compare', [`/${t}/purchasing/requisitions`, `/${t}/purchasing`],
      new RegExp(`^/${t}/purchasing/rfqs/[^/]+/compare$`)),
    disc('purchasing goods receipt', [`/${t}/purchasing/orders`, `/${t}/purchasing`],
      new RegExp(`^/${t}/purchasing/receipts/[^/]+$`)),
    // Finance + states (state query is a convention probe: page must not crash)
    R('finance dashboard', `/${t}/finance`),
    R('finance accounts', `/${t}/finance/accounts`),
    R('finance accounts empty state', `/${t}/finance/accounts?state=empty`, { optional: true }),
    R('finance accounts loading state', `/${t}/finance/accounts?state=loading`, { optional: true }),
    R('finance accounts error state', `/${t}/finance/accounts?state=error`, { optional: true }),
    R('finance journals', `/${t}/finance/journals`),
    R('finance trial balance', `/${t}/finance/trial-balance`),
    R('finance period close', `/${t}/finance/close`),
    disc('finance journal record', [`/${t}/finance/journals`],
      new RegExp(`^/${t}/finance/journals/(?!new$)[^/]+$`)),
    // Reports
    R('reports catalogue', `/${t}/reports`),
    R('reports pnl', `/${t}/reports/pnl`),
    R('reports ask', `/${t}/reports/ask`),
    R('reports builder', `/${t}/reports/builder`),
    R('reports scheduled', `/${t}/reports/scheduled`),
    disc('reports dashboard record', [`/${t}/reports`],
      new RegExp(`^/${t}/reports/dashboards/[^/]+$`)),
    // Settings
    R('settings company', `/${t}/settings/company`),
    R('settings users', `/${t}/settings/users`),
    R('settings roles/permissions', `/${t}/settings/roles`),
    R('settings branding', `/${t}/settings/branding`),
    R('settings modules', `/${t}/settings/modules`),
    R('settings integrations', `/${t}/settings/integrations`),
    R('settings audit', `/${t}/settings/audit`),
    R('settings billing', `/${t}/settings/billing`),
    disc('module builder', [`/${t}/settings/modules`],
      new RegExp(`^/${t}/settings/modules/[^/]+/builder$`),
      { fallback: `/${t}/settings/modules/sales/builder` }),
    // Later modules (render-only via renderer)
    R('people dashboard', `/${t}/people`),
    R('people directory', `/${t}/people/directory`),
    R('people attendance', `/${t}/people/attendance`),
    R('people leave', `/${t}/people/leave`),
    R('people payroll', `/${t}/people/payroll`),
    R('people recruiting', `/${t}/people/recruiting`),
    disc('people employee record', [`/${t}/people/directory`],
      new RegExp(`^/${t}/people/(?!(directory|attendance|leave|payroll|recruiting)$)[^/]+$`)),
    R('manufacturing dashboard', `/${t}/manufacturing`),
    R('manufacturing work orders', `/${t}/manufacturing/work-orders`),
    R('manufacturing planning', `/${t}/manufacturing/planning`),
    R('manufacturing quality', `/${t}/manufacturing/quality`),
    R('manufacturing maintenance', `/${t}/manufacturing/maintenance`),
    disc('manufacturing work order record', [`/${t}/manufacturing/work-orders`],
      new RegExp(`^/${t}/manufacturing/work-orders/[^/]+$`)),
    disc('manufacturing BOM record', [`/${t}/manufacturing`, `/${t}/manufacturing/work-orders`],
      new RegExp(`^/${t}/manufacturing/boms/[^/]+$`)),
    R('projects portfolio', `/${t}/projects`),
    R('projects tasks', `/${t}/projects/tasks`),
    R('projects timeline', `/${t}/projects/timeline`),
    R('projects timesheets', `/${t}/projects/timesheets`),
    R('projects billing', `/${t}/projects/billing`),
    R('projects resources', `/${t}/projects/resources`),
    disc('projects overview record', [`/${t}/projects`],
      new RegExp(`^/${t}/projects/(?!(tasks|timeline|timesheets|billing|resources)$)[^/]+$`)),
    R('service dashboard', `/${t}/service`),
    R('service tickets', `/${t}/service/tickets`),
    R('service field visits', `/${t}/service/visits`),
    R('service assets', `/${t}/service/assets`),
    R('service sla', `/${t}/service/sla`),
    R('service knowledge base', `/${t}/service/kb`),
    disc('service ticket record', [`/${t}/service/tickets`],
      new RegExp(`^/${t}/service/tickets/(?!new$)[^/]+$`)),
  ];
  for (const p of cfg.extraRoutes) routes.push(R(`extra ${p}`, p.startsWith('/') ? p : `/${p}`));
  return routes;
}

/* ------------------------------------------------------------------- main */

function parseArgs(argv) {
  const args = { only: null, list: false, publicOnly: false, json: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--only') args.only = new RegExp(argv[++i], 'i');
    else if (a === '--list') args.list = true;
    else if (a === '--public-only') args.publicOnly = true;
    else if (a === '--json') args.json = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown argument: ${a} (try --help)`);
  }
  return args;
}

const normPath = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

async function checkRoute(page, cfg, route, linksByPath) {
  let target = route.path;
  if (route.discover) {
    target = null;
    for (const from of route.discover.from) {
      let links = linksByPath.get(from);
      if (!links) {
        const r = await page.goto(from).catch(() => null);
        links = r?.links ?? [];
        linksByPath.set(from, links);
      }
      const hit = links
        .map((h) => { try { return new URL(h, cfg.baseUrl).pathname; } catch { return h; } })
        .find((p) => route.discover.pattern.test(p));
      if (hit) { target = hit; break; }
    }
    target ??= route.discover.fallback ?? null;
    if (!target) {
      return { label: route.label, path: '(discovered)', status: 'SKIP', http: null, ms: 0,
        note: `no record link found on ${route.discover.from.join(', ')}` };
    }
  }
  const started = Date.now();
  let r;
  try {
    r = await page.goto(target);
  } catch (e) {
    return { label: route.label, path: target, status: route.optional && !cfg.strict ? 'WARN' : 'FAIL',
      http: null, ms: Date.now() - started, note: e.message };
  }
  linksByPath.set(normPath(target.split('?')[0]), r.links);
  const finalPath = (() => { try { return normPath(new URL(r.finalUrl).pathname); } catch { return r.finalUrl; } })();
  const problems = [];
  if (r.status !== 200) problems.push(`HTTP ${r.status ?? 'none captured'}`);
  if (route.auth && finalPath === '/sign-in') problems.push('redirected to /sign-in (session not accepted)');
  else if (route.expect ? !route.expect.test(finalPath)
    : finalPath !== normPath(target.split('?')[0])) {
    problems.push(`landed on ${finalPath}`);
  }
  if (r.errors.length) problems.push(`${r.errors.length} console error(s): ${r.errors[0]}`);
  const failed = problems.length > 0;
  return {
    label: route.label, path: target, http: r.status, ms: r.ms, finalUrl: r.finalUrl,
    errors: r.errors, warnings: r.warnings,
    status: failed ? (route.optional && !cfg.strict ? 'WARN' : 'FAIL') : 'PASS',
    note: problems.join('; ') || (r.warnings ? `${r.warnings} console warning(s)` : ''),
  };
}

/** SMOKE_HTTP_ONLY fallback: same route table, fetch instead of a browser. */
async function checkRouteHttp(cfg, route, cookieHeader, linksByPath) {
  let target = route.path;
  if (route.discover) {
    target = null;
    for (const from of route.discover.from) {
      const links = linksByPath.get(from) ?? [];
      const hit = links
        .map((h) => { try { return new URL(h, cfg.baseUrl).pathname; } catch { return h; } })
        .find((p) => route.discover.pattern.test(p));
      if (hit) { target = hit; break; }
    }
    target ??= route.discover.fallback ?? null;
    if (!target) {
      return { label: route.label, path: '(discovered)', status: 'SKIP', http: null, ms: 0,
        note: `no record link found on ${route.discover.from.join(', ')}` };
    }
  }
  const started = Date.now();
  try {
    const res = await fetch(cfg.baseUrl + target, {
      headers: cookieHeader ? { cookie: cookieHeader } : {},
      redirect: 'follow', signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    const html = await res.text();
    linksByPath.set(normPath(target.split('?')[0]),
      [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]));
    const finalPath = normPath(new URL(res.url).pathname);
    const problems = [];
    if (res.status !== 200) problems.push(`HTTP ${res.status}`);
    if (route.auth && finalPath === '/sign-in') problems.push('redirected to /sign-in (session not accepted)');
    else if (route.expect ? !route.expect.test(finalPath)
      : finalPath !== normPath(target.split('?')[0])) problems.push(`landed on ${finalPath}`);
    if (/Application error|Unhandled Runtime Error/i.test(html)) problems.push('application-error screen');
    return { label: route.label, path: target, http: res.status, ms: Date.now() - started,
      status: problems.length ? (route.optional && !cfg.strict ? 'WARN' : 'FAIL') : 'PASS',
      note: problems.join('; ') };
  } catch (e) {
    return { label: route.label, path: target, http: null, ms: Date.now() - started,
      status: route.optional && !cfg.strict ? 'WARN' : 'FAIL', note: e.message };
  }
}

export async function runSmoke(cfg, args) {
  const routes = buildRoutes(cfg).filter((r) =>
    (!args.only || args.only.test(`${r.label} ${r.path ?? ''}`)) &&
    (!(cfg.publicOnly || args.publicOnly) || !r.auth));
  if (args.list) {
    for (const r of routes) {
      console.log(`${r.auth ? 'auth ' : 'public'} ${r.optional ? 'optional ' : ''}${r.label.padEnd(36)} ${r.path ?? `(discover from ${r.discover.from.join(', ')})`}`);
    }
    console.log(`\n${routes.length} routes`);
    return 0;
  }
  const health = await preflight(cfg);
  const httpOnly = process.env.SMOKE_HTTP_ONLY === '1';
  console.log(`Tectonic smoke — ${cfg.baseUrl} tenant=${cfg.tenant}` +
    (health ? ` health=${JSON.stringify(health)}` : '') +
    (httpOnly ? ' [HTTP-only: console errors not checked]' : ''));
  const results = [];
  const linksByPath = new Map();
  const publicRoutes = routes.filter((r) => !r.auth);
  const authRoutes = routes.filter((r) => r.auth);
  if (httpOnly) {
    for (const route of publicRoutes) results.push(await checkRouteHttp(cfg, route, '', linksByPath));
    if (authRoutes.length) {
      const { cookies } = await login(cfg);
      const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
      console.log(`signed in as ${cfg.email} (${cookies.length} cookie(s))`);
      for (const route of authRoutes) results.push(await checkRouteHttp(cfg, route, cookieHeader, linksByPath));
    }
  } else {
    const { page, close } = await launchBrowser(cfg);
    try {
      for (const route of publicRoutes) results.push(await checkRoute(page, cfg, route, linksByPath));
      if (authRoutes.length) {
        const { cookies, data } = await login(cfg);
        if (data?.tenantSlug && data.tenantSlug !== cfg.tenant) {
          console.warn(`warn: sign-in tenantSlug=${data.tenantSlug} but checking tenant=${cfg.tenant} (set SMOKE_TENANT to change)`);
        }
        await page.setCookies(cookies);
        console.log(`signed in as ${cfg.email} (${cookies.length} cookie(s))`);
        for (const route of authRoutes) results.push(await checkRoute(page, cfg, route, linksByPath));
      }
    } finally {
      await close();
    }
  }
  const w = Math.max(...results.map((r) => r.path.length), 4);
  console.log(`\n${'RESULT'.padEnd(6)} ${'HTTP'.padEnd(5)} ${'MS'.padStart(6)}  ${'ROUTE'.padEnd(w)}  LABEL / NOTE`);
  for (const r of results) {
    console.log(`${r.status.padEnd(6)} ${String(r.http ?? '-').padEnd(5)} ${String(r.ms).padStart(6)}  ` +
      `${r.path.padEnd(w)}  ${r.label}${r.note ? ` — ${r.note}` : ''}`);
  }
  const count = (s) => results.filter((r) => r.status === s).length;
  console.log(`\n${count('PASS')} passed, ${count('FAIL')} failed, ${count('WARN')} warnings, ` +
    `${count('SKIP')} skipped, ${results.length} total`);
  if (args.json) {
    fs.writeFileSync(args.json, JSON.stringify(
      { baseUrl: cfg.baseUrl, tenant: cfg.tenant, at: new Date().toISOString(), results }, null, 2));
    console.log(`wrote ${args.json}`);
  }
  return count('FAIL') ? 1 : 0;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  if (args.help) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#![^\n]*\n\/\*\*/, ''));
    process.exit(0);
  }
  runSmoke(getConfig(), args)
    .then((code) => process.exit(code))
    .catch((e) => { console.error(`smoke ${e.preflight ? 'preflight' : ''} failed: ${e.message}`); process.exit(2); });
}
