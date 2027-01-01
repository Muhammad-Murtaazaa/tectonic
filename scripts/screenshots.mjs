#!/usr/bin/env node
/**
 * Tectonic screenshot harness — no dependencies.
 *
 * Reuses the CDP client + login from scripts/smoke.mjs to capture labelled
 * 1440x900 PNGs into screenshots/ and write screenshots/INDEX.md.
 *
 * Usage:
 *   BASE_URL=http://localhost:3000 DEMO_EMAIL=owner@rehman.example \
 *   DEMO_PASSWORD=... node scripts/screenshots.mjs [--only <regex>] [--list]
 *
 * Env: BASE_URL, DEMO_EMAIL, DEMO_PASSWORD, SMOKE_TENANT (default rehman),
 *      CHROME_PATH (default /opt/meta-chromium/chrome), SMOKE_TIMEOUT_MS,
 *      SCREENSHOTS_DIR (default <repo>/screenshots),
 *      SHOTS_FULL_PAGE=1  capture full page height instead of the viewport,
 *      SHOTS_STRICT=1     console errors also fail the run (default: noted only)
 *
 * Exit codes: 0 = every shot captured with HTTP 200, 1 = a shot failed,
 *             2 = preflight failure (app unreachable / login / browser).
 * A failed shot never stops the run; it is recorded in INDEX.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, login, preflight, launchBrowser, sleep } from './smoke.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Shot plan. `pre` shots run before login (landing/auth must not be captured
 * signed-in); `action` runs after navigation, before capture, and may return
 * a note string for INDEX.md; `setup` runs before navigation (theme/locale
 * are set in localStorage on the app origin, then the page reloads).
 */
function buildShots(cfg) {
  const t = cfg.tenant;
  const shots = [];
  const add = (name, p, opts = {}) => shots.push({ name, path: p, ...opts });
  const openAssistant = async (page) => {
    const clicked = await page.clickByText(['assistant', 'ask the agent', 'ask tectonic', '^agent$']);
    if (!clicked) await page.pressKey('j', { modifiers: 4 }); // Cmd+J (mac) — dock shortcut
    if (!clicked) await page.pressKey('j', { modifiers: 2 }); // Ctrl+J
    await sleep(700);
    const open = await page.evaluate(
      `!!document.querySelector('[data-assistant-dock], [data-dock="open"], aside[aria-label*="ssistant" i]') ` +
      `|| /ask (the agent|tectonic|anything)/i.test(document.body?.innerText || '')`,
    ).catch(() => false);
    return clicked
      ? `opened via "${clicked}"${open ? '' : ' (dock not detected after click)'}`
      : `no assistant button found; tried Cmd/Ctrl+J${open ? ', dock detected' : ', dock not detected'}`;
  };
  const posPayment = async (page) => {
    let clicked = await page.clickByText(['^charge', '^pay', 'checkout', 'take payment', 'complete sale']);
    if (!clicked) {
      // Empty cart usually disables Charge; add the first product tile, retry.
      const added = await page.evaluate(`(() => {
        const tile = document.querySelector('[data-product], [data-testid*="product" i], [class*="tile" i] button, [class*="product" i] button');
        if (tile) { tile.click(); return true; } return false;
      })()`).catch(() => false);
      if (added) { await sleep(500); clicked = await page.clickByText(['^charge', '^pay', 'checkout', 'take payment']); }
      if (!clicked) return added ? 'added a product but no payment step opened' : 'no charge/pay button found (cart may be empty)';
    }
    await sleep(700);
    return `payment step via "${clicked}" (sale not completed)`;
  };
  const setPrefs = (theme, locale) => async (page) => {
    await page.goto('/sign-in').catch(() => null); // any same-origin page to write localStorage
    await page.evaluate(
      `localStorage.setItem('tectonic-theme', ${JSON.stringify(theme)});` +
      `localStorage.setItem('tectonic-locale', ${JSON.stringify(locale)}); true`,
    );
  };

  // Public, signed out
  add('01-landing-dark', '/', { pre: true });
  add('02-waitlist', '/waitlist', { pre: true });
  add('03-sign-in', '/sign-in', { pre: true });
  // Onboarding (signed in)
  ['welcome', 'business-type', 'questions', 'modules', 'describe', 'follow-up', 'building', 'branding']
    .forEach((s, i) => add(`${String(i + 4).padStart(2, '0')}-onboarding-${s}`, `/onboarding/${s}`));
  add('12-onboarding-live', `/${t}/onboarding/live`);
  add('13-workspace-home', `/${t}`);
  add('14-assistant-dock-open', `/${t}`, { action: openAssistant });
  // Modules
  add('15-sales-dashboard', `/${t}/sales`);
  add('16-sales-pipeline', `/${t}/sales/pipeline`);
  add('17-sales-customers', `/${t}/sales/customers`);
  add('18-sales-invoices', `/${t}/sales/invoices`);
  add('19-pos-register', `/${t}/pos/register`);
  add('20-pos-payment', `/${t}/pos/register`, { action: posPayment });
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
  // Light theme (localStorage tectonic-theme=light, then navigate/reload)
  add('51-landing-light', '/', { setup: setPrefs('light', 'en') });
  add('52-workspace-light', `/${t}`);
  add('53-finance-accounts-light', `/${t}/finance/accounts`);
  add('54-pos-register-light', `/${t}/pos/register`);
  // Urdu RTL (localStorage tectonic-locale=ur, back to dark)
  add('55-workspace-urdu-rtl', `/${t}`, { setup: setPrefs('dark', 'ur') });
  add('56-sales-urdu-rtl', `/${t}/sales`);
  return shots;
}

function pngSize(buf) {
  // PNG IHDR: width/height are big-endian uint32 at bytes 16..24.
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
const fmtBytes = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function main() {
  const argv = process.argv.slice(2);
  let only = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') only = new RegExp(argv[++i], 'i');
    else if (argv[i] === '--list') {
      for (const s of buildShots(getConfig())) console.log(`${s.name}.png  ${s.path}${s.pre ? '  (signed out)' : ''}`);
      return 0;
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#![^\n]*\n\/\*\*/, ''));
      return 0;
    } else throw new Error(`unknown argument: ${argv[i]} (try --help)`);
  }
  const cfg = getConfig();
  const outDir = process.env.SCREENSHOTS_DIR
    ? path.resolve(process.env.SCREENSHOTS_DIR)
    : path.join(repoRoot, 'screenshots');
  const fullPage = process.env.SHOTS_FULL_PAGE === '1';
  const strict = process.env.SHOTS_STRICT === '1';
  const shots = buildShots(cfg).filter((s) => !only || only.test(`${s.name} ${s.path}`));
  if (!shots.length) throw new Error('--only matched no shots');

  await preflight(cfg);
  fs.mkdirSync(outDir, { recursive: true });
  console.log(`Tectonic screenshots — ${cfg.baseUrl} tenant=${cfg.tenant} -> ${outDir} ` +
    `(${shots.length} shots, ${cfg.viewport.width}x${cfg.viewport.height}${fullPage ? ', full page' : ''})`);
  const { page, close } = await launchBrowser(cfg);
  const rows = [];
  let signedIn = false;
  try {
    for (const shot of shots) {
      const file = `${shot.name}.png`;
      const row = { file, path: shot.path, http: null, bytes: 0, dims: null, note: '', errors: [] };
      try {
        if (!shot.pre && !signedIn) {
          const { cookies } = await login(cfg);
          await page.setCookies(cookies);
          signedIn = true;
          console.log(`signed in as ${cfg.email}`);
        }
        if (shot.setup) await shot.setup(page);
        const r = await page.goto(shot.path);
        row.http = r.status;
        row.errors = r.errors;
        if (r.finalUrl && new URL(r.finalUrl).pathname !== shot.path.split('?')[0]) {
          row.note = `landed on ${new URL(r.finalUrl).pathname}`;
        }
        if (shot.name.includes('urdu') && r.dir !== 'rtl') {
          row.note = [row.note, `dir="${r.dir || '(unset)'}" — expected rtl`].filter(Boolean).join('; ');
        }
        if (shot.name.includes('light') && r.theme && r.theme !== 'light') {
          row.note = [row.note, `data-theme="${r.theme}" — expected light`].filter(Boolean).join('; ');
        }
        if (shot.action) {
          const note = await shot.action(page).catch((e) => `action failed: ${e.message}`);
          if (note) row.note = [row.note, note].filter(Boolean).join('; ');
          row.errors = [...new Set([...row.errors, ...page.errors])];
        }
        await sleep(400); // let entrance animations settle
        const buf = await page.screenshot(path.join(outDir, file), { fullPage });
        row.bytes = buf.length;
        row.dims = pngSize(buf);
      } catch (e) {
        row.note = [row.note, `FAILED: ${e.message}`].filter(Boolean).join('; ');
      }
      row.ok = row.bytes > 0 && row.http === 200 && (!strict || row.errors.length === 0);
      rows.push(row);
      console.log(`${row.ok ? 'OK  ' : 'FAIL'} ${file.padEnd(34)} HTTP ${row.http ?? '-'} ` +
        `${row.bytes ? fmtBytes(row.bytes) : ''}${row.note ? ` — ${row.note}` : ''}` +
        `${row.errors.length ? ` [${row.errors.length} console error(s)]` : ''}`);
    }
  } finally {
    await close();
  }

  const failed = rows.filter((r) => !r.ok);
  const index = [
    '# Tectonic screenshots',
    '',
    `- Captured: ${new Date().toISOString()} from ${cfg.baseUrl} (tenant \`${cfg.tenant}\`)`,
    `- Viewport: ${cfg.viewport.width}x${cfg.viewport.height}${fullPage ? ', full-page capture' : ''}, dark theme unless labelled`,
    `- Result: ${rows.length - failed.length}/${rows.length} captured with HTTP 200` +
      (failed.length ? ` — failed: ${failed.map((r) => r.file).join(', ')}` : ''),
    '',
    '| File | Route | HTTP | Size | Dimensions | Notes |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| [${r.file}](${r.file}) | \`${r.path}\` | ${r.http ?? '-'} | ` +
      `${r.bytes ? fmtBytes(r.bytes) : '-'} | ${r.dims ? `${r.dims.width}x${r.dims.height}` : '-'} | ` +
      `${[r.note, r.errors.length ? `${r.errors.length} console error(s): ${r.errors[0]}` : '']
        .filter(Boolean).join('; ').replace(/\|/g, '\\|') || ''} |`),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'INDEX.md'), index);
  console.log(`\nwrote ${path.join(outDir, 'INDEX.md')} — ${rows.length - failed.length}/${rows.length} ok`);
  return failed.length ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e) => { console.error(`screenshots ${e.preflight ? 'preflight' : ''} failed: ${e.message}`); process.exit(2); });
