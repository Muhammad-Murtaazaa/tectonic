#!/usr/bin/env node
/**
 * Snapshot screenshots fallback.
 *
 * The VM Chromium hard-blocks loopback navigation
 * (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS) and downloaded Chromium is
 * policy-blocked, so scripts/screenshots.mjs cannot drive the live app here.
 * This fallback fetches the real server-rendered HTML for each route from the
 * running production server (authenticated with the demo login), rewrites
 * asset URLs to file:// paths inside the build output, strips scripts
 * (no hydration), and screenshots the rendered HTML+CSS in Chromium.
 * INDEX.md states this method plainly; interactive states (assistant dock
 * open, POS payment step) cannot be captured this way and are labelled.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, launchBrowser, login, sleep } from './smoke.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repoRoot, 'screenshots');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tectonic-snap-'));

function buildShots(t) {
  const shots = [];
  const add = (name, p, opts = {}) => shots.push({ name, path: p, ...opts });
  add('01-landing-dark', '/', { pre: true });
  add('02-waitlist', '/waitlist', { pre: true });
  add('03-sign-in', '/sign-in', { pre: true });
  ['welcome', 'business-type', 'questions', 'modules', 'describe', 'follow-up', 'building', 'branding']
    .forEach((s, i) => add(`${String(i + 4).padStart(2, '0')}-onboarding-${s}`, `/onboarding/${s}`));
  add('12-onboarding-live', `/${t}/onboarding/live`);
  add('13-workspace-home', `/${t}`);
  add('14-assistant-dock-open', `/${t}`, { note: 'SSR snapshot: dock-open interaction not captured (JS stripped)' });
  add('15-sales-dashboard', `/${t}/sales`);
  add('16-sales-pipeline', `/${t}/sales/pipeline`);
  add('17-sales-customers', `/${t}/sales/customers`);
  add('18-sales-invoices', `/${t}/sales/invoices`);
  add('19-pos-register', `/${t}/pos/register`);
  add('20-pos-payment', `/${t}/pos/register`, { note: 'SSR snapshot: payment step interaction not captured (JS stripped)' });
  add('21-pos-orders', `/${t}/pos/orders`);
  add('22-pos-day-end', `/${t}/pos/day-end`);
  add('23-inventory-dashboard', `/${t}/inventory`);
  add('24-inventory-products', `/${t}/inventory/products`);
  add('25-inventory-stock', `/${t}/inventory/stock`);
  add('26-purchasing-dashboard', `/${t}/purchasing`);
  add('27-purchasing-orders', `/${t}/purchasing/orders`);
  add('28-purchasing-suppliers', `/${t}/purchasing/suppliers`);
  add('29-finance-dashboard', `/${t}/finance`);
  add('30-finance-accounts', `/${t}/finance/accounts`);
  add('31-finance-journals', `/${t}/finance/journals`);
  add('32-finance-trial-balance', `/${t}/finance/trial-balance`);
  add('33-finance-close', `/${t}/finance/close`);
  add('34-reports-catalogue', `/${t}/reports`);
  add('35-reports-pnl', `/${t}/reports/pnl`);
  add('36-reports-ask', `/${t}/reports/ask`);
  add('37-settings-company', `/${t}/settings/company`);
  add('38-settings-users', `/${t}/settings/users`);
  add('39-settings-permissions', `/${t}/settings/roles`);
  add('40-settings-modules', `/${t}/settings/modules`);
  add('41-module-builder', `/${t}/settings/modules/sales/builder`);
  add('42-settings-audit', `/${t}/settings/audit`);
  add('43-settings-billing', `/${t}/settings/billing`);
  add('44-people-dashboard', `/${t}/people`);
  add('45-manufacturing-dashboard', `/${t}/manufacturing`);
  add('46-projects-portfolio', `/${t}/projects`);
  add('47-service-dashboard', `/${t}/service`);
  add('48-dev-ui', '/dev/ui');
  add('49-dev-screens-index', '/dev/screens');
  add('50-dev-screen-inventory', '/dev/screens/Inventory_01_Dashboard');
  add('51-landing-light', '/', { theme: 'light' });
  add('52-workspace-light', `/${t}`, { theme: 'light' });
  add('53-finance-accounts-light', `/${t}/finance/accounts`, { theme: 'light' });
  add('54-pos-register-light', `/${t}/pos/register`, { theme: 'light' });
  add('55-workspace-urdu-rtl', `/${t}`, { locale: 'ur' });
  add('56-sales-urdu-rtl', `/${t}/sales`, { locale: 'ur' });
  return shots;
}

function rewrite(html, shot) {
  let s = html;
  s = s.replaceAll('"/_next/', `"file://${repoRoot}/apps/web/.next/`);
  s = s.replaceAll("'/ _next/", `'file://${repoRoot}/apps/web/.next/`);
  s = s.replaceAll('"/brand/', `"file://${repoRoot}/apps/web/public/brand/`);
  if (process.env.SNAPSHOT_JS === '1') {
    // Keep hydration: route relative fetches to the running server. Needs
    // CHROME_EXTRA_ARGS="--disable-web-security --allow-file-access-from-files".
    const base = process.env.BASE_URL || 'http://127.0.0.1:3000';
    const inject = `<script>window.__TECTONIC_BASE=${JSON.stringify(base)};` +
      `const __f=window.fetch.bind(window);window.fetch=(u,o={})=>{` +
      `if(typeof u==='string'&&u.startsWith('/'))u=window.__TECTONIC_BASE+u;` +
      `return __f(u,{credentials:'include',...o});};</script>`;
    s = s.replace(/<head([^>]*)>/i, `<head$1>${inject}`);
  } else {
    s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  }
  s = s.replace(/<link[^>]+rel="preload"[^>]*>/gi, '');
  if (shot.theme === 'light') {
    s = s.replace(/<html([^>]*)>/i, (m, attrs) =>
      `<html${attrs.replace(/\sdata-theme="[^"]*"/, '')} data-theme="light">`);
  }
  if (shot.locale === 'ur') {
    s = s.replace(/<html([^>]*)>/i, (m, attrs) =>
      `<html${attrs.replace(/\slang="[^"]*"/, '').replace(/\sdir="[^"]*"/, '')} lang="ur" dir="rtl">`);
  }
  return s;
}

const pngSize = (buf) => (buf.length >= 24 && buf.toString('ascii', 1, 4) === 'PNG'
  ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) } : null);
const fmtBytes = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function main() {
  const cfg = getConfig();
  const onlyIdx = process.argv.indexOf('--only');
  const only = onlyIdx >= 0 ? new RegExp(process.argv[onlyIdx + 1], 'i') : null;
  const shots = buildShots(cfg.tenant).filter((s) => !only || only.test(s.name));
  const { cookies } = await login(cfg);
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  fs.mkdirSync(outDir, { recursive: true });
  const { page, close } = await launchBrowser(cfg);
  if (process.env.SNAPSHOT_JS === '1') {
    // file:// origin is cross-site: Lax cookies would not ride POST fetches.
    await page.setCookies(cookies.map((c) => ({ ...c, sameSite: 'None', secure: true }))).catch(() => null);
  }
  const rows = [];
  try {
    for (const shot of shots) {
      const row = { file: `${shot.name}.png`, path: shot.path, http: null, bytes: 0, dims: null, note: shot.note || '' };
      try {
        const res = await fetch(cfg.baseUrl + shot.path, {
          headers: shot.pre ? {} : { cookie: cookieHeader },
          redirect: 'follow',
        });
        row.http = res.status;
        const html = await res.text();
        const finalPath = new URL(res.url).pathname;
        if (finalPath !== shot.path) row.note = [row.note, `landed on ${finalPath}`].filter(Boolean).join('; ');
        const file = path.join(tmpDir, `${shot.name}.html`);
        fs.writeFileSync(file, rewrite(html, shot));
        await page.goto(`file://${file}`);
        await sleep(process.env.SNAPSHOT_JS === '1' ? 2500 : 350);
        const buf = await page.screenshot(path.join(outDir, row.file));
        row.bytes = buf.length;
        row.dims = pngSize(buf);
      } catch (e) {
        row.note = [row.note, `FAILED: ${e.message}`].filter(Boolean).join('; ');
      }
      row.ok = row.bytes > 10000 && row.http === 200;
      rows.push(row);
      console.log(`${row.ok ? 'OK  ' : 'FAIL'} ${row.file.padEnd(34)} HTTP ${row.http ?? '-'} ${row.bytes ? fmtBytes(row.bytes) : ''}${row.note ? ` — ${row.note}` : ''}`);
    }
  } finally {
    await close();
  }
  const failed = rows.filter((r) => !r.ok);
  const index = [
    '# Tectonic screenshots',
    '',
    `- Captured: ${new Date().toISOString()} from ${cfg.baseUrl} (tenant \`${cfg.tenant}\`, signed in as demo owner unless labelled pre-login)`,
    '- Method: SSR snapshot screenshots. The VM Chromium hard-blocks loopback navigation and downloaded Chromium is policy-blocked, so each route\'s real server-rendered HTML was fetched from the running production server, asset URLs rewritten to the build output, scripts stripped (no hydration), and the rendered HTML+CSS screenshotted in Chromium at 1440x900. Interactive states (assistant dock open, POS payment step) are labelled as not captured. Live-browser screenshots remain owed on a machine with stock Chromium: `npm run screenshots`.',
    `- Result: ${rows.length - failed.length}/${rows.length} captured with HTTP 200` +
      (failed.length ? ` — failed: ${failed.map((r) => r.file).join(', ')}` : ''),
    '',
    '| File | Route | HTTP | Size | Dimensions | Notes |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| [${r.file}](${r.file}) | \`${r.path}\` | ${r.http ?? '-'} | ${r.bytes ? fmtBytes(r.bytes) : '-'} | ${r.dims ? `${r.dims.width}x${r.dims.height}` : '-'} | ${r.note.replace(/\|/g, '\\|')} |`),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'INDEX.md'), index);
  console.log(`\nwrote ${path.join(outDir, 'INDEX.md')} — ${rows.length - failed.length}/${rows.length} ok`);
  return failed.length ? 1 : 0;
}

main().then((code) => process.exit(code)).catch((e) => { console.error(e); process.exit(2); });
