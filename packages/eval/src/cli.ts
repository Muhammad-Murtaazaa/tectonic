// Eval CLI: tsx packages/eval/src/cli.ts --suite builder|change|onboard|smoke|all
// Writes eval-report.json + eval-report.html into the current working
// directory (the repo root when run via `npm run eval` there; --out to
// override), prints the summary table, exits 1 when the overall verdict
// fails (missing agents/guard count as failures) unless --no-fail.
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runEval } from './runner';
import { reportHtml, summaryTable } from './report';
import type { SuiteName } from './types';

const SUITES: SuiteName[] = ['builder', 'change', 'onboard', 'smoke', 'all'];

export function parseArgs(argv: string[]): { suite: SuiteName; outDir: string; seed?: string; limit?: number; noFail: boolean; supplement: boolean } {
  let suite: SuiteName = 'all';
  let outDir = process.cwd();
  let seed: string | undefined;
  let limit: number | undefined;
  let noFail = false;
  let supplement = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const [flag, inline] = arg.split('=', 2);
    const value = inline ?? argv[i + 1];
    if (flag === '--suite') {
      if (!SUITES.includes(value as SuiteName)) {
        throw new Error(`--suite must be one of ${SUITES.join('|')}, got "${value}"`);
      }
      suite = value as SuiteName;
      if (inline === undefined) i++;
    } else if (flag === '--out') {
      outDir = resolve(value);
      if (inline === undefined) i++;
    } else if (flag === '--seed') {
      seed = value;
      if (inline === undefined) i++;
    } else if (flag === '--limit') {
      limit = Number(value);
      if (!Number.isInteger(limit) || limit < 1) throw new Error(`--limit must be a positive integer, got "${value}"`);
      if (inline === undefined) i++;
    } else if (flag === '--no-fail') {
      noFail = true;
    } else if (flag === '--supplement') {
      // Append agent-authored supplement cases (pending human review).
      supplement = true;
    } else if (flag === '--help' || flag === '-h') {
      console.log('Usage: tsx packages/eval/src/cli.ts --suite builder|change|onboard|smoke|all [--out DIR] [--seed SEED] [--limit N] [--supplement] [--no-fail]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { suite, outDir, seed, limit, noFail, supplement };
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const { suite, outDir, seed, limit, noFail, supplement } = parseArgs(argv);
  const report = await runEval(suite, { seed, limit, includeSupplement: supplement });
  const jsonPath = join(outDir, 'eval-report.json');
  const htmlPath = join(outDir, 'eval-report.html');
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(htmlPath, reportHtml(report), 'utf8');
  console.log(summaryTable(report));
  console.log(`\nWrote ${jsonPath}\nWrote ${htmlPath}`);
  return report.overall.pass || noFail ? 0 : 1;
}

const invokedAsScript =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedAsScript) {
  main().then(
    (code) => { process.exitCode = code; },
    (err) => { console.error(err); process.exitCode = 2; },
  );
}
