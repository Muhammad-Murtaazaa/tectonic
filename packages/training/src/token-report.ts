/**
 * token-report.ts — measure SFT rows in REAL model tokens (standalone script,
 * not wired into the data pipeline; run it by hand / in CI as a gate).
 * Dataset v3: measure the train-ready mixes (builder-model-* incl.
 * function/Donut/CORD aux, onboard-model-* incl. MASSIVE/Aya/Tatoeba aux);
 * v2 token numbers do not carry over.
 *
 * Why: max_seq_length=4096 with completion-only loss only works if rows fit.
 * Character counts lie (Urdu script, compact JSON spec dumps and Roman Urdu
 * all tokenize very differently), so this counts tokens with the actual
 * Qwen3-14B (builder+change) and Gemma 4 E4B (onboarding) tokenizers.
 *
 * No new dependencies: it downloads each model's `tokenizer.json` from
 * Hugging Face once, caches it OUTSIDE the repo (default
 * $TMPDIR/tectonic-tokenizers/, override with --tokenizer-dir or
 * TECTONIC_TOKENIZER_DIR), and runs the BPE merges itself. Only the two
 * tokenizer shapes we ship are supported (Qwen byte-level BPE, Gemma
 * SentencePiece-style BPE with byte fallback); anything else fails loudly.
 * Counts were cross-checked against the reference `tokenizers` library
 * (see FIX-E-trainer.md).
 *
 * Rows are rendered through a hand-written copy of each model's chat
 * template (Qwen3 ChatML incl. the empty <think> scaffold the template
 * inserts before the final assistant turn; Gemma 4 <|turn> format incl.
 * <bos> and its trim of system/user/model content). If a future base model
 * changes its template, update renderQwen/renderGemma here AND
 * FAMILY_MARKERS in scripts/train_common.py together.
 *
 * "completion" = tokens the trainer puts loss on (assistant content +
 * end-of-turn token(s); Qwen also the <think> scaffold). "answer" = the
 * assistant content alone. prompt = total - completion.
 *
 * If the tokenizer download fails (offline), it falls back to a calibrated
 * chars/token approximation with a safety margin and labels every number
 * APPROXIMATE. Force that path with --approx.
 *
 * Usage (from packages/training/):
 *   npx tsx src/token-report.ts                  # all data/sft/*.jsonl
 *   npx tsx src/token-report.ts --json /tmp/tokens.json
 *   npx tsx src/token-report.ts data/sft/change-train.jsonl
 *   npx tsx src/token-report.ts --max-seq 2048 --max-seq 4096
 *   npx tsx src/token-report.ts --fail-if-over-pct 5   # CI gate, exit 2
 *   npx tsx src/token-report.ts --approx         # no download, estimate
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

type Role = "system" | "user" | "assistant";
interface Message { role: Role; content: string }
interface Row { id?: string; task?: string; language?: string; messages: Message[] }
type Family = "qwen" | "gemma";

const TOKENIZER_SOURCES: Record<Family, { file: string; url: string; label: string }> = {
  qwen: {
    file: "qwen3-14b-tokenizer.json",
    // Qwen3-14B tokenizer.json is byte-identical to Qwen3-0.6B's (verified
    // by md5, FIX-E-trainer.md); either source gives the same counts.
    url: "https://huggingface.co/Qwen/Qwen3-14B/resolve/main/tokenizer.json",
    label: "Qwen/Qwen3-14B",
  },
  gemma: {
    file: "gemma4-e4b-tokenizer.json",
    // google/gemma-4-E4B-it is ungated for tokenizer files (verified
    // 2026-12-25); the unsloth bnb-4bit mirror returned 401.
    url: "https://huggingface.co/google/gemma-4-E4B-it/resolve/main/tokenizer.json",
    label: "google/gemma-4-E4B-it",
  },
};

/* ------------------------------------------------------------------ BPE */

interface TokenizerJson {
  normalizer?: { type?: string } | null;
  pre_tokenizer?: unknown;
  model: {
    type: string;
    vocab: Record<string, number>;
    merges: [string, string][];
    byte_fallback?: boolean;
  };
  added_tokens: { id: number; content: string }[];
}

/** GPT-2 byte -> unicode alphabet used by byte-level BPE (Qwen). */
function byteAlphabet(): string[] {
  const bs: number[] = [];
  for (let b = 33; b <= 126; b++) bs.push(b);
  for (let b = 161; b <= 172; b++) bs.push(b);
  for (let b = 174; b <= 255; b++) bs.push(b);
  const cs = [...bs];
  let n = 0;
  for (let b = 0; b < 256; b++) {
    if (!bs.includes(b)) { bs.push(b); cs.push(256 + n++); }
  }
  const out = new Array<string>(256);
  bs.forEach((b, i) => { out[b] = String.fromCodePoint(cs[i]); });
  return out;
}
const BYTE_TO_CHAR = byteAlphabet();
// Case-insensitive contractions spelled out: the inline (?i:) group needs Node 24+/V8 12.5,
// and this must run on Node 22 (current LTS) too.
const QWEN_PRETOKEN =
  /'[sS]|'[tT]|'[rR][eE]|'[vV][eE]|'[mM]|'[lL][lL]|'[dD]|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu;

class BpeCounter {
  readonly family: Family;
  private vocab: Set<string>;
  private ranks = new Map<string, number>();
  private addedRe: RegExp;
  private addedSet: Set<string>;
  private cache = new Map<string, number>();

  constructor(json: TokenizerJson, family: Family) {
    if (json.model.type !== "BPE") {
      throw new Error(`unsupported tokenizer model type ${json.model.type}; use --approx`);
    }
    this.family = family;
    this.vocab = new Set(Object.keys(json.model.vocab));
    json.model.merges.forEach(([a, b], i) => this.ranks.set(a + "\u0000" + b, i));
    this.addedSet = new Set(json.added_tokens.map((t) => t.content));
    const added = [...this.addedSet]
      .sort((a, b) => b.length - a.length)
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    this.addedRe = new RegExp(`(${added.join("|")})`, "g");
  }

  /** Exact token count for `text` (added/special tokens count 1 each). */
  count(text: string): number {
    let total = 0;
    for (const part of text.split(this.addedRe)) {
      if (!part) continue;
      // A part equal to an added token came from the capture group. Plain
      // text can never contain one (split would have cut it out).
      if (this.addedSet.has(part)) { total += 1; continue; }
      total += this.family === "qwen" ? this.countQwen(part) : this.countGemma(part);
    }
    return total;
  }


  private countQwen(text: string): number {
    let total = 0;
    for (const m of text.normalize("NFC").matchAll(QWEN_PRETOKEN)) {
      const pre = m[0];
      let n = this.cache.get(pre);
      if (n === undefined) {
        const symbols = [...Buffer.from(pre, "utf8")].map((b) => BYTE_TO_CHAR[b]);
        n = this.bpeCount(symbols);
        this.remember(pre, n);
      }
      total += n;
    }
    return total;
  }

  private countGemma(text: string): number {
    // Normalizer: " " -> "▁". No vocab token contains "▁" anywhere but the
    // start (verified: only "▁▁…" runs), so BPE can never merge across a
    // "▁" boundary and chunking at "▁" is exact — and it turns an 11k-char
    // compact-JSON spec into cacheable chunks instead of one huge BPE run.
    const replaced = text.replace(/ /g, "▁");
    let total = 0;
    for (const m of replaced.matchAll(/▁*[^▁]+|▁+/g)) {
      const chunk = m[0];
      let n = this.cache.get(chunk);
      if (n === undefined) {
        const symbols: string[] = [];
        for (const ch of chunk) {
          if (this.vocab.has(ch)) symbols.push(ch);
          else {
            // Byte fallback: each UTF-8 byte is one <0xXX> token and byte
            // tokens never merge (no merge rule mentions them).
            for (const b of Buffer.from(ch, "utf8")) {
              symbols.push(`\u0001<0x${b.toString(16).toUpperCase().padStart(2, "0")}>`);
            }
          }
        }
        n = this.bpeCount(symbols);
        this.remember(chunk, n);
      }
      total += n;
    }
    return total;
  }

  private remember(key: string, n: number): void {
    if (this.cache.size > 400_000) this.cache.clear();
    this.cache.set(key, n);
  }

  /** Token count after BPE merges. Linked list + pair-rank heap, so long
   *  space-free JSON chunks stay near O(n log n) instead of O(n^2). */
  private bpeCount(symbols: string[]): number {
    const n = symbols.length;
    if (n <= 1) return n;
    const sym = [...symbols];
    const prev = new Int32Array(n).map((_, i) => i - 1);
    const next = new Int32Array(n).map((_, i) => (i + 1 < n ? i + 1 : -1));
    const alive = new Array<boolean>(n).fill(true);
    // Binary heap of [rank, leftIndex].
    const heapRank: number[] = [];
    const heapLeft: number[] = [];
    const push = (rank: number, left: number) => {
      heapRank.push(rank); heapLeft.push(left);
      let i = heapRank.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapRank[p] <= heapRank[i]) break;
        [heapRank[p], heapRank[i]] = [heapRank[i], heapRank[p]];
        [heapLeft[p], heapLeft[i]] = [heapLeft[i], heapLeft[p]];
        i = p;
      }
    };
    const rankOf = (l: number): number | undefined =>
      next[l] === -1 ? undefined : this.ranks.get(sym[l] + "\u0000" + sym[next[l]]);
    for (let i = 0; i + 1 < n; i++) {
      const r = rankOf(i);
      if (r !== undefined) push(r, i);
    }
    let remaining = n;
    while (heapRank.length) {
      // Pop min.
      const rank = heapRank[0], left = heapLeft[0];
      const lastR = heapRank.pop()!, lastL = heapLeft.pop()!;
      if (heapRank.length) {
        heapRank[0] = lastR; heapLeft[0] = lastL;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let smallest = i;
          if (l < heapRank.length && heapRank[l] < heapRank[smallest]) smallest = l;
          if (r < heapRank.length && heapRank[r] < heapRank[smallest]) smallest = r;
          if (smallest === i) break;
          [heapRank[smallest], heapRank[i]] = [heapRank[i], heapRank[smallest]];
          [heapLeft[smallest], heapLeft[i]] = [heapLeft[i], heapLeft[smallest]];
          i = smallest;
        }
      }
      if (!alive[left] || next[left] === -1) continue;
      if (rankOf(left) !== rank) continue; // stale heap entry
      const right = next[left];
      sym[left] += sym[right];
      alive[right] = false;
      remaining--;
      next[left] = next[right];
      if (next[left] !== -1) prev[next[left]] = left;
      const p = prev[left];
      if (p !== -1) { const r = rankOf(p); if (r !== undefined) push(r, p); }
      const r2 = rankOf(left);
      if (r2 !== undefined) push(r2, left);
    }
    return remaining;
  }
}

/* ------------------------------------------------------- approximation */

/**
 * Calibrated chars/token fallback (only when no tokenizer is available).
 * Constants fitted on dataset v0 against the real tokenizers; see
 * FIX-E-trainer.md for the fit. Arabic-script chars are counted separately
 * because Urdu script tokenizes far denser in Qwen than in Gemma.
 * A safety margin is applied on top: overestimating length is the safe
 * direction for a max_seq_length decision.
 */
// Fitted on v0: Qwen rows are compact-JSON-heavy (4.07-4.11 chars/token
// overall); Gemma onboarding is prose/JSON mix (3.45). Urdu script is
// ~1.5 chars/token in Qwen but ~4.4 in Gemma (its vocab covers it well).
const APPROX: Record<Family, { latin: number; arabic: number }> = {
  qwen: { latin: 4.05, arabic: 1.5 },
  gemma: { latin: 3.4, arabic: 4.2 },
};
const APPROX_MARGIN = 1.15;

export function approxCount(text: string, family: Family): number {
  let arabic = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if ((c >= 0x0600 && c <= 0x06ff) || (c >= 0x0750 && c <= 0x077f) ||
        (c >= 0x08a0 && c <= 0x08ff) || (c >= 0xfb50 && c <= 0xfdff) ||
        (c >= 0xfe70 && c <= 0xfeff)) arabic++;
  }
  const rest = [...text].length - arabic;
  const k = APPROX[family];
  return Math.ceil((rest / k.latin + arabic / k.arabic) * APPROX_MARGIN);
}

/* ------------------------------------------------------------ rendering */

interface Rendered { full: string; completionParts: string[]; answerParts: string[] }

function renderQwen(messages: Message[]): Rendered {
  let full = "";
  const completionParts: string[] = [];
  const answerParts: string[] = [];
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  messages.forEach((m, i) => {
    if (m.role === "assistant") {
      full += "<|im_start|>assistant\n";
      // Qwen3 template inserts an empty think scaffold before the final
      // assistant turn (the one after the last user turn).
      const scaffold = i > lastUser && i === messages.length - 1
        ? "<think>\n\n</think>\n\n" : "";
      const completion = scaffold + m.content + "<|im_end|>\n";
      full += completion;
      completionParts.push(completion);
      answerParts.push(m.content);
    } else {
      full += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`;
    }
  });
  return { full, completionParts, answerParts };
}

function renderGemma(messages: Message[]): Rendered {
  let full = "<bos>";
  const completionParts: string[] = [];
  const answerParts: string[] = [];
  messages.forEach((m, i) => {
    if (m.role === "system" && i === 0) {
      full += `<|turn>system\n${m.content.trim()}<turn|>\n`;
    } else if (m.role === "assistant") {
      const content = m.content.trim();
      full += "<|turn>model\n";
      const completion = content + "<turn|>\n";
      full += completion;
      completionParts.push(completion);
      answerParts.push(content);
    } else {
      full += `<|turn>${m.role}\n${m.content.trim()}<turn|>\n`;
    }
  });
  return { full, completionParts, answerParts };
}

/* ---------------------------------------------------------------- stats */

interface RowMeasure { total: number; completion: number; answer: number }
interface GroupStats {
  file: string; task: string; tokenizer: string; approximate: boolean;
  rows: number; totalTokens: number; meanTotal: number; p50: number;
  p95: number; p99: number; max: number; meanPrompt: number;
  meanCompletion: number; maxCompletion: number;
  completionSharePct: number; answerSharePct: number;
  over: Record<string, { count: number; pct: number }>;
}

function percentile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function summarise(file: string, task: string, tokenizer: string,
                   approximate: boolean, rows: RowMeasure[],
                   thresholds: number[]): GroupStats {
  const totals = rows.map((r) => r.total).sort((a, b) => a - b);
  const sum = (f: (r: RowMeasure) => number) => rows.reduce((s, r) => s + f(r), 0);
  const totalTokens = sum((r) => r.total);
  const over: GroupStats["over"] = {};
  for (const t of thresholds) {
    const count = rows.filter((r) => r.total > t).length;
    over[String(t)] = { count, pct: rows.length ? (100 * count) / rows.length : 0 };
  }
  return {
    file, task, tokenizer, approximate,
    rows: rows.length,
    totalTokens,
    meanTotal: rows.length ? totalTokens / rows.length : 0,
    p50: percentile(totals, 0.5),
    p95: percentile(totals, 0.95),
    p99: percentile(totals, 0.99),
    max: totals.length ? totals[totals.length - 1] : 0,
    meanPrompt: rows.length ? sum((r) => r.total - r.completion) / rows.length : 0,
    meanCompletion: rows.length ? sum((r) => r.completion) / rows.length : 0,
    maxCompletion: rows.reduce((m, r) => Math.max(m, r.completion), 0),
    completionSharePct: totalTokens ? (100 * sum((r) => r.completion)) / totalTokens : 0,
    answerSharePct: totalTokens ? (100 * sum((r) => r.answer)) / totalTokens : 0,
    over,
  };
}

/* ------------------------------------------------------------------ cli */

interface Args {
  files: string[]; thresholds: number[]; jsonOut: string | null;
  approx: boolean; tokenizerDir: string; failIfOverPct: number | null;
  overrides: Partial<Record<Family, string>>;
}

function parseArgs(argv: string[]): Args {
  const here = dirname(fileURLToPath(import.meta.url));
  const args: Args = {
    files: [], thresholds: [], jsonOut: null, approx: false,
    tokenizerDir: process.env.TECTONIC_TOKENIZER_DIR
      ?? join(tmpdir(), "tectonic-tokenizers"),
    failIfOverPct: null, overrides: {},
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--approx") args.approx = true;
    else if (a === "--max-seq") args.thresholds.push(Number(next()));
    else if (a === "--json") args.jsonOut = next();
    else if (a === "--tokenizer-dir") args.tokenizerDir = next();
    else if (a === "--qwen-tokenizer") args.overrides.qwen = next();
    else if (a === "--gemma-tokenizer") args.overrides.gemma = next();
    else if (a === "--fail-if-over-pct") args.failIfOverPct = Number(next());
    else if (a === "--help" || a === "-h") {
      console.log("Usage: npx tsx src/token-report.ts [files...] [--max-seq N]... " +
        "[--json path] [--approx] [--tokenizer-dir dir] [--fail-if-over-pct N]");
      process.exit(0);
    } else if (a.startsWith("--")) throw new Error(`unknown flag ${a}`);
    else args.files.push(a);
  }
  if (!args.thresholds.length) args.thresholds = [2048, 4096];
  if (!args.files.length) {
    const sft = resolve(here, "..", "data", "sft");
    args.files = readdirSync(sft).filter((f) => f.endsWith(".jsonl")).sort()
      .map((f) => join(sft, f));
  }
  return args;
}

function familyForFile(file: string): Family {
  return /onboard/.test(basename(file)) ? "gemma" : "qwen";
}

async function loadCounter(family: Family, args: Args):
    Promise<{ count: (t: string) => number; label: string; approximate: boolean }> {
  const src = TOKENIZER_SOURCES[family];
  if (!args.approx) {
    const path = args.overrides[family] ?? join(args.tokenizerDir, src.file);
    try {
      if (!existsSync(path)) {
        mkdirSync(dirname(path), { recursive: true });
        console.error(`downloading ${src.label} tokenizer -> ${path}`);
        const res = await fetch(src.url);
        if (!res.ok) throw new Error(`HTTP ${res.status} from ${src.url}`);
        writeFileSync(path, Buffer.from(await res.arrayBuffer()));
      }
      const json = JSON.parse(readFileSync(path, "utf8")) as TokenizerJson;
      const counter = new BpeCounter(json, family);
      return { count: (t) => counter.count(t), label: src.label, approximate: false };
    } catch (err) {
      console.error(`WARNING: ${src.label} tokenizer unavailable (${(err as Error).message}); ` +
        "falling back to APPROXIMATE chars/token with safety margin.");
    }
  }
  return {
    count: (t) => approxCount(t, family),
    label: `${src.label} APPROXIMATE (chars/token x${APPROX_MARGIN})`,
    approximate: true,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const counters = new Map<Family, Awaited<ReturnType<typeof loadCounter>>>();
  const groups: GroupStats[] = [];

  for (const file of args.files) {
    const family = familyForFile(file);
    if (!counters.has(family)) counters.set(family, await loadCounter(family, args));
    const { count, label, approximate } = counters.get(family)!;
    const render = family === "qwen" ? renderQwen : renderGemma;
    const byTask = new Map<string, RowMeasure[]>();
    const lines = readFileSync(file, "utf8").split("\n").filter((l) => l.trim());
    for (const line of lines) {
      const row = JSON.parse(line) as Row;
      const r = render(row.messages);
      const measure: RowMeasure = {
        total: count(r.full),
        // Completion parts start/end on special tokens (Qwen) or end on one
        // (Gemma), so segment counts match the full-text count to within
        // the one header-newline merge on Gemma. prompt = total-completion.
        completion: r.completionParts.reduce((s, p) => s + count(p), 0),
        answer: r.answerParts.reduce((s, p) => s + count(p), 0),
      };
      const task = row.task ?? "unknown";
      if (!byTask.has(task)) byTask.set(task, []);
      byTask.get(task)!.push(measure);
    }
    const all = [...byTask.values()].flat();
    groups.push(summarise(basename(file), "ALL", label, approximate, all, args.thresholds));
    if (byTask.size > 1) {
      for (const [task, rows] of [...byTask.entries()].sort()) {
        groups.push(summarise(basename(file), task, label, approximate, rows, args.thresholds));
      }
    }
  }

  const gateThreshold = Math.max(...args.thresholds);
  console.log("file / task".padEnd(38) + "rows".padStart(7) + "mean".padStart(8) +
    "p50".padStart(7) + "p95".padStart(7) + "p99".padStart(7) + "max".padStart(8) +
    args.thresholds.map((t) => `>${t}`.padStart(13)).join("") +
    "compl%".padStart(8) + "answer%".padStart(9) + "  tokenizer");
  for (const g of groups) {
    console.log(
      `${g.file} [${g.task}]`.padEnd(38) +
      String(g.rows).padStart(7) +
      g.meanTotal.toFixed(0).padStart(8) +
      String(g.p50).padStart(7) + String(g.p95).padStart(7) +
      String(g.p99).padStart(7) + String(g.max).padStart(8) +
      args.thresholds.map((t) => {
        const o = g.over[String(t)];
        return `${o.count} (${o.pct.toFixed(1)}%)`.padStart(13);
      }).join("") +
      g.completionSharePct.toFixed(1).padStart(8) +
      g.answerSharePct.toFixed(1).padStart(9) +
      `  ${g.tokenizer}${g.approximate ? " APPROXIMATE" : ""}`);
  }
  console.log("\nmean prompt / completion tokens (loss is on completion only):");
  for (const g of groups) {
    console.log(`  ${g.file} [${g.task}]: prompt ${g.meanPrompt.toFixed(0)}, ` +
      `completion ${g.meanCompletion.toFixed(0)} (max ${g.maxCompletion}), ` +
      `total tokens ${g.totalTokens.toLocaleString("en-US")}`);
  }

  if (args.jsonOut) {
    const payload = JSON.stringify({ thresholds: args.thresholds, groups }, null, 2);
    if (args.jsonOut === "-") console.log(payload);
    else { writeFileSync(args.jsonOut, payload + "\n"); console.error(`wrote ${args.jsonOut}`); }
  }

  if (args.failIfOverPct !== null) {
    const limit = args.failIfOverPct;
    const bad = groups.filter((g) => g.task === "ALL" &&
      g.over[String(gateThreshold)].pct > limit);
    if (bad.length) {
      console.error(`FAIL: ${bad.map((g) =>
        `${g.file} ${g.over[String(gateThreshold)].pct.toFixed(1)}% > ${gateThreshold}`).join(", ")}` +
        ` exceeds --fail-if-over-pct ${args.failIfOverPct}`);
      process.exit(2);
    }
  }
}

// Guarded so tests can import approxCount (chars/token proxy) without
// running the CLI (which would scan data/sft and download tokenizers).
const invokedAsScript = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsScript) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
