// Stream G + v3 classification: fetch licence-clean auxiliary datasets
// (docs/datasets.md YES verdicts only) and route them by v3 status:
// TRAIN-READY -> packages/training/data/auxiliary/ (function-calling 400 =
// Hermes 150 + Glaive 130 + ToolACE 120, MASSIVE 200, Aya 250, CORD 300
// grounded in labelled-word receipt text); EXCLUDED -> data/
// auxiliary-excluded/ (Taskmaster false-claim, Online Retail demo-only).
// Extra slices fetched by stream H (Tatoeba/Donut train-ready; Banking77/
// CLINC/AI4I/Wholesale/When2Call excluded; World Bank reference-only in
// data/reference/) are NOT fetched here — their converters/classification
// live in converters/extra-auxiliary.ts, and manifest generation below
// preserves their entries across partial runs.
//
//   npx tsx packages/training/ingest/aux-fetch.ts [--only=hermes,glaive] [--out DIR]
//
// Sources (all bounded slices, no multi-GB downloads):
//   Hermes json-mode / Glaive v2 / ToolACE  HF datasets-server rows API
//   MASSIVE ur-PK                           official Amazon S3 tarball (40 MB),
//                                           only the ur-PK file is extracted
//   Taskmaster-2                            canonical GitHub domain JSON files
//   Aya Urdu subset                         HF datasets-server filter API
//                                           (dataset only, NEVER Aya models)
//   CORD v2                                 ground_truth column only via
//                                           parquet range requests (hyparquet,
//                                           optional dep); no images fetched.
//                                           User turn = receipt text rebuilt
//                                           from valid_line labelled words
//                                           (never image_ref-only). Falls
//                                           back to validation rows API.
//   Online Retail II                        official UCI zip (45 MB), sampled
//                                           invoice windows from sheet 1.
//
// OUT by design (do not add without a new verdict in docs/datasets.md):
// share-alike SGD / Urdu-Instruct / Bitext; blocked/unclear SMEDA / xLAM /
// PSIC / Roman-Urdu-Parl / PURE.
//
// Every kept row: converter output -> credential scrub -> aux-validate ->
// eval-leakage check -> dedupe vs core data + within auxiliary -> cap.
// Function/JSON mix is hard-capped at 5-10% of core builder+change
// (assertFunctionMixCap). A source that fails is recorded in the manifest
// as failed with the error; rows are never fabricated.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, inflateRawSync } from 'node:zlib';
import {
  assertFunctionMixCap,
  auxLeakageReason,
  CORE_BUILDER_CHANGE,
  scrubExample,
  validateAuxExample,
  type AuxTask,
} from '../src/aux-validate';
import { canonicalJson, evalFingerprints, normalizeText, sha256 } from '../src/leakage';
import type { TrainExample } from '../src/types';
import {
  convertCord,
  convertFunctionCalling,
  convertMassive,
  convertOnlineRetail,
  convertTaskmaster,
  convertUrduSft,
  slugify,
  type ConverterResult,
} from './converters/index';

const FETCH_DATE = new Date().toISOString().slice(0, 10);
const UA = { 'User-Agent': 'tectonic-training-ingest (auxiliary fetch)' };

// --- source registry ---------------------------------------------------------

interface SourceSpec {
  key: string;
  name: string;
  licence: string;
  auxTask: AuxTask;
  file: string;
  keepCap: number;
  attribution: string;
  sourceUrl: string;
  trainingUse: string;
  /** v3 classification: train-ready rows go to auxiliary/, excluded rows
   * to auxiliary-excluded/ and are never SFT. */
  v3Status: 'train-ready' | 'excluded';
  exclusionReason?: string;
}

const OPENAI_GENERATED_NOTE =
  'OpenAI-generated content note: Hermes, Glaive and ToolACE rows are wholly or partly '
  + 'generated with OpenAI models. Their Apache-2.0 dataset licences are real, but OpenAI\'s '
  + 'terms restrict using OpenAI outputs to develop competing models; that residual terms '
  + 'risk is recorded and accepted as a posture decision for this capped 400-row slice, '
  + 'not cleared by the Apache licence alone. See docs/datasets.md (v3 auxiliary classification).';

const SOURCES: Record<string, SourceSpec> = {
  hermes: {
    key: 'hermes', name: 'Hermes function-calling v1 (json-mode configs)',
    licence: 'Apache-2.0', auxTask: 'function-calling', file: 'function-calling.jsonl',
    keepCap: 150, sourceUrl: 'https://huggingface.co/datasets/NousResearch/hermes-function-calling-v1',
    attribution: 'NousResearch hermes-function-calling-v1, Apache-2.0. JSON-mode configs only; the glaive_func_calling config is not used (Glaive v2 is sampled directly, avoiding Hermes/Glaive overlap).',
    trainingUse: 'auxiliary-sft (builder JSON mix)', v3Status: 'train-ready',
  },
  glaive: {
    key: 'glaive', name: 'Glaive function-calling v2',
    licence: 'Apache-2.0', auxTask: 'function-calling', file: 'function-calling.jsonl',
    keepCap: 130, sourceUrl: 'https://huggingface.co/datasets/glaiveai/glaive-function-calling-v2',
    attribution: 'Glaive AI glaive-function-calling-v2, Apache-2.0 (HF metadata; README empty — see docs/datasets.md #9).',
    trainingUse: 'auxiliary-sft (builder JSON mix, incl. when-not-to-call rows)', v3Status: 'train-ready',
  },
  toolace: {
    key: 'toolace', name: 'ToolACE',
    licence: 'Apache-2.0', auxTask: 'function-calling', file: 'function-calling.jsonl',
    keepCap: 120, sourceUrl: 'https://huggingface.co/datasets/Team-ACE/ToolACE',
    attribution: 'Team-ACE ToolACE, Apache-2.0 (HF metadata). Cite ToolACE paper arXiv:2409.00920. Synthetic credential-like values scrubbed before keeping.',
    trainingUse: 'auxiliary-sft (builder JSON mix)', v3Status: 'train-ready',
  },
  massive: {
    key: 'massive', name: 'MASSIVE ur-PK',
    licence: 'CC-BY-4.0', auxTask: 'onboarding-aux', file: 'massive-urdu.jsonl',
    keepCap: 200, sourceUrl: 'https://huggingface.co/datasets/AmazonScience/massive',
    attribution: 'Amazon MASSIVE (ur-PK), CC BY 4.0. Cite FitzGerald et al. 2022. Text MASSIVE only — not Speech-MASSIVE (CC BY-NC-SA).',
    trainingUse: 'auxiliary-sft (Urdu utterance intent/slot extraction)', v3Status: 'train-ready',
  },
  taskmaster: {
    key: 'taskmaster', name: 'Taskmaster-2',
    licence: 'CC-BY-4.0', auxTask: 'onboarding-aux', file: 'taskmaster-dialogues.jsonl',
    keepCap: 300, sourceUrl: 'https://github.com/google-research-datasets/Taskmaster/tree/master/TM-2-2020',
    attribution: 'Google Taskmaster-2, CC BY 4.0 (Byrne, Krishnamoorthi, Ganesh, Dubey, Kim & Cedilnik, Google LLC). Sampled domains: food-ordering + music (smallest files; dialogue mechanics only).',
    trainingUse: 'excluded-from-training (v3)', v3Status: 'excluded',
    exclusionReason: 'false-claim: system prompt frames food-ordering/music dialogues as Tectonic onboarding with a business owner; content does not match the claim',
  },
  aya: {
    key: 'aya', name: 'Aya dataset — Urdu subset',
    licence: 'Apache-2.0', auxTask: 'urdu-sft', file: 'aya-urdu.jsonl',
    keepCap: 250, sourceUrl: 'https://huggingface.co/datasets/CohereLabs/aya_dataset',
    attribution: 'Cohere Labs Aya Dataset (Urdu subset, language_code=urd), Apache-2.0. Cite Singh et al. 2024, arXiv:2402.06619. Dataset only — Aya models are CC-BY-NC and were not used. Demographics config excluded; annotator user_id not carried into rows.',
    trainingUse: 'auxiliary-sft (Urdu instruction)', v3Status: 'train-ready',
  },
  cord: {
    key: 'cord', name: 'CORD v2 receipts (labelled-word text/JSON pairs)',
    licence: 'CC-BY-4.0', auxTask: 'bill-reading', file: 'cord-bills.jsonl',
    keepCap: 300, sourceUrl: 'https://huggingface.co/datasets/naver-clova-ix/cord-v2',
    attribution: 'NAVER Clova CORD v2, CC BY 4.0. Cite Park et al. 2019, CORD: A Consolidated Receipt Dataset for Post-OCR Parsing. User turn is receipt text rebuilt from ground_truth valid_line labelled words; no receipt images downloaded or embedded.',
    trainingUse: 'auxiliary-sft (bill reading from receipt text)', v3Status: 'train-ready',
  },
  retail: {
    key: 'retail', name: 'Online Retail II (UCI 502) — aggregated invoice sample',
    licence: 'CC-BY-4.0', auxTask: 'retail-sample', file: 'online-retail-invoices.jsonl',
    keepCap: 500, sourceUrl: 'https://archive.ics.uci.edu/dataset/502/online+retail+ii',
    attribution: 'Chen, D. (2012). Online Retail II [Dataset]. UCI Machine Learning Repository. https://doi.org/10.24432/C5CG6D — CC BY 4.0. UK 2009-2011 gift-ware retailer; sampled invoice windows aggregated to invoice rows, customer IDs dropped, not Pakistani data.',
    trainingUse: 'excluded-from-training (v3) — demo/testing only, never SFT', v3Status: 'excluded',
    exclusionReason: 'demo-only: UK 2009-2011 retail sample for demo/testing seed data, never SFT (online-retail-seed.json alongside, same status)',
  },
};

// --- http helpers ------------------------------------------------------------

async function fetchRetry(url: string, init?: RequestInit): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { ...init, headers: { ...UA, ...(init?.headers ?? {}) } });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function fetchJson(url: string): Promise<any> {
  const res = await fetchRetry(url);
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function fetchBuffer(url: string): Promise<Buffer> {
  const res = await fetchRetry(url);
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** HF repo revision + declared licence, cross-checked against the verdict. */
async function hfRevision(hfId: string, expectedLicence: string): Promise<{ revision: string; cardLicence: string }> {
  const meta = await fetchJson(`https://huggingface.co/api/datasets/${hfId}`);
  const card = meta.cardData?.license;
  const cardLicence = Array.isArray(card) ? card.join(',') : String(card ?? '');
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm(cardLicence).includes(norm(expectedLicence))) {
    throw new Error(
      `${hfId}: card licence ${JSON.stringify(cardLicence)} does not match verdict ${expectedLicence} — refusing to fetch`,
    );
  }
  if (meta.gated) throw new Error(`${hfId}: gated dataset — refusing (no gate click-through in this stream)`);
  return { revision: String(meta.sha ?? ''), cardLicence };
}

interface RowsPage { rows: any[]; total: number }

async function hfRows(hfId: string, config: string, split: string, offset: number, length: number): Promise<RowsPage> {
  const q = new URLSearchParams({ dataset: hfId, config, split, offset: String(offset), length: String(length) });
  const data = await fetchJson(`https://datasets-server.huggingface.co/rows?${q}`);
  return { rows: (data.rows ?? []).map((r: any) => r.row), total: data.num_rows_total ?? 0 };
}

async function hfFilter(hfId: string, where: string, offset: number, length: number): Promise<RowsPage> {
  const q = new URLSearchParams({
    dataset: hfId, config: 'default', split: 'train', where,
    offset: String(offset), length: String(length),
  });
  const data = await fetchJson(`https://datasets-server.huggingface.co/filter?${q}`);
  return { rows: (data.rows ?? []).map((r: any) => r.row), total: data.num_rows_total ?? 0 };
}

/** Evenly strided page offsets across a dataset, deterministic. */
function strideOffsets(total: number, pageSize: number, maxPages: number): number[] {
  if (total <= pageSize) return [0];
  const pages = Math.min(maxPages, Math.ceil(total / pageSize));
  const offsets: number[] = [];
  for (let i = 0; i < pages; i++) {
    offsets.push(Math.min(total - pageSize, Math.floor((i * total) / pages)));
  }
  return [...new Set(offsets)];
}

/** Deterministic stride sample of an in-memory list. */
function strideSample<T>(items: T[], want: number): T[] {
  if (items.length <= want) return items;
  const out: T[] = [];
  for (let i = 0; i < want; i++) out.push(items[Math.floor((i * items.length) / want)]);
  return out;
}

// --- collection pipeline -----------------------------------------------------

interface DatasetStats {
  key: string; name: string; status: 'fetched' | 'failed' | 'train-ready' | 'excluded';
  source_url: string; fetch_url?: string; revision?: string;
  licence: string; attribution: string; fetch_date: string;
  aux_task: AuxTask; file: string; training_use: string;
  v3_status: 'train-ready' | 'excluded'; exclusion_reason?: string;
  rows?: number; openai_generated_note?: string;
  fetched: number; kept: number; dropped: Record<string, number>;
  credentials_scrubbed_rows: number; credentials_scrubbed_values: number;
  notes?: string; error?: string;
  extra?: Record<string, unknown>;
}

class Collector {
  kept: TrainExample[] = [];
  dropped: Record<string, number> = {};
  scrubbedRows = 0;
  scrubbedValues = 0;
  private seq = 0;

  constructor(
    private spec: SourceSpec,
    private revision: string,
    private shared: {
      seenMessages: Set<string>;
      seenFunctionQueries: Set<string>;
      coreHashes: Set<string>;
      fps: Set<string>;
    },
  ) {}

  private drop(reason: string): void {
    this.dropped[reason] = (this.dropped[reason] ?? 0) + 1;
  }

  get full(): boolean { return this.kept.length >= this.spec.keepCap; }

  /** Convert-result -> scrub -> validate -> leakage -> dedupe -> keep. */
  ingest(result: ConverterResult): void {
    for (const [reason, n] of Object.entries(result.dropped)) {
      this.dropped[reason] = (this.dropped[reason] ?? 0) + n;
    }
    for (const rawEx of result.examples) {
      if (this.full) { this.drop('over_cap'); continue; }
      if (rawEx.meta?.arguments_unparsed === true) { this.drop('arguments_unparsed'); continue; }
      const { example, scrubbed } = scrubExample(rawEx);
      if (scrubbed > 0) { this.scrubbedRows++; this.scrubbedValues += scrubbed; }
      example.meta = {
        ...example.meta,
        aux_task: this.spec.auxTask,
        source_url: this.spec.sourceUrl,
        ...(this.revision ? { revision: this.revision } : {}),
        fetched_on: FETCH_DATE,
        training_use: this.spec.trainingUse,
        v3_status: this.spec.v3Status,
        ...(this.spec.exclusionReason ? { exclusion_reason: this.spec.exclusionReason } : {}),
      };
      const errors = validateAuxExample(example);
      if (errors.length) { this.drop(`aux_invalid:${errors[0].split(':')[0]}`); continue; }
      const leak = auxLeakageReason(example, this.shared.fps);
      if (leak) { this.drop(`eval_leakage:${leak}`); continue; }
      const hash = sha256(canonicalJson(example.messages));
      if (this.shared.coreHashes.has(hash)) { this.drop('duplicate_of_core'); continue; }
      if (this.shared.seenMessages.has(hash)) { this.drop('duplicate_auxiliary'); continue; }
      if (this.spec.auxTask === 'function-calling') {
        const user = example.messages.find((m) => m.role === 'user')?.content ?? '';
        const qHash = sha256(normalizeText(user));
        if (this.shared.seenFunctionQueries.has(qHash)) { this.drop('duplicate_function_query'); continue; }
        this.shared.seenFunctionQueries.add(qHash);
      }
      this.shared.seenMessages.add(hash);
      this.seq++;
      example.id = `ext-${slugify(this.spec.key)}-${String(this.seq).padStart(6, '0')}`;
      this.kept.push(example);
    }
  }
}

function coreMessageHashes(dataDir: string): Set<string> {
  const hashes = new Set<string>();
  for (const sub of ['raw', 'sft']) {
    for (const task of ['builder', 'change', 'onboarding']) {
      for (const part of ['train', 'val']) {
        const path = join(dataDir, sub, `${task}-${part}.jsonl`);
        if (!existsSync(path)) continue;
        for (const line of readFileSync(path, 'utf8').split('\n')) {
          if (!line.trim()) continue;
          try {
            const row = JSON.parse(line);
            if (Array.isArray(row.messages)) hashes.add(sha256(canonicalJson(row.messages)));
          } catch { /* core files are pipeline-written; ignore a torn line */ }
        }
      }
    }
  }
  return hashes;
}

// --- per-dataset fetchers ----------------------------------------------------

interface Shared {
  seenMessages: Set<string>; seenFunctionQueries: Set<string>;
  coreHashes: Set<string>; fps: Set<string>;
}

async function fetchHermes(shared: Shared): Promise<{ collector: Collector; stats: Partial<DatasetStats> }> {
  const spec = SOURCES.hermes;
  const hfId = 'NousResearch/hermes-function-calling-v1';
  const { revision } = await hfRevision(hfId, spec.licence);
  const collector = new Collector(spec, revision, shared);
  let fetched = 0;
  // json-mode configs only (see attribution). Alternate strided pages.
  const configs = ['json_mode_singleturn', 'json_mode_agentic'];
  const plans: { config: string; offsets: number[] }[] = [];
  for (const config of configs) {
    const probe = await hfRows(hfId, config, 'train', 0, 1);
    plans.push({ config, offsets: strideOffsets(probe.total, 100, 4) });
  }
  for (let page = 0; page < 4 && !collector.full; page++) {
    for (const plan of plans) {
      if (collector.full || plan.offsets[page] === undefined) break;
      const { rows } = await hfRows(hfId, plan.config, 'train', plan.offsets[page], 100);
      fetched += rows.length;
      collector.ingest(convertFunctionCalling(rows, {
        licence: spec.licence, source: hfId, sourceKind: 'hermes',
      }));
    }
  }
  return { collector, stats: { fetched, revision, fetch_url: 'https://datasets-server.huggingface.co/rows (json_mode_singleturn + json_mode_agentic, strided pages)' } };
}

async function fetchHfFunction(
  key: 'glaive' | 'toolace', hfId: string, kind: 'glaive' | 'toolace',
  maxPages: number, shared: Shared,
): Promise<{ collector: Collector; stats: Partial<DatasetStats> }> {
  const spec = SOURCES[key];
  const { revision } = await hfRevision(hfId, spec.licence);
  const collector = new Collector(spec, revision, shared);
  const probe = await hfRows(hfId, 'default', 'train', 0, 1);
  let fetched = 0;
  for (const offset of strideOffsets(probe.total, 100, maxPages)) {
    if (collector.full) break;
    const { rows } = await hfRows(hfId, 'default', 'train', offset, 100);
    fetched += rows.length;
    collector.ingest(convertFunctionCalling(rows, {
      licence: spec.licence, source: hfId, sourceKind: kind,
    }));
  }
  return {
    collector,
    stats: {
      fetched, revision,
      fetch_url: `https://datasets-server.huggingface.co/rows?dataset=${hfId}&config=default&split=train (strided pages of ${probe.total} total)`,
    },
  };
}

// Minimal tar reader (ustar): name/size/typeflag per 512-byte header.
function tarEntries(buf: Buffer): { name: string; data: Buffer }[] {
  const out: { name: string; data: Buffer }[] = [];
  let off = 0;
  while (off + 512 <= buf.length) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const size = parseInt(header.subarray(124, 136).toString('utf8').trim() || '0', 8) || 0;
    const type = String.fromCharCode(header[156]);
    const dataStart = off + 512;
    if ((type === '0' || type === '\0') && size > 0) {
      out.push({ name: prefix ? `${prefix}/${name}` : name, data: buf.subarray(dataStart, dataStart + size) });
    }
    off = dataStart + Math.ceil(size / 512) * 512;
  }
  return out;
}

async function fetchMassive(shared: Shared): Promise<{ collector: Collector; stats: Partial<DatasetStats> }> {
  const spec = SOURCES.massive;
  const { revision } = await hfRevision('AmazonScience/massive', spec.licence);
  const url = 'https://amazon-massive-nlu-dataset.s3.amazonaws.com/amazon-massive-dataset-1.1.tar.gz';
  const tar = gunzipSync(await fetchBuffer(url));
  const entries = tarEntries(tar);
  const urdu = entries.find((e) => /ur-PK.*\.jsonl$/i.test(e.name));
  if (!urdu) throw new Error(`ur-PK file not found in MASSIVE tarball (entries: ${entries.map((e) => e.name).slice(0, 8).join(', ')})`);
  const all = urdu.data.toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const train = all.filter((r: any) => !r.partition || r.partition === 'train');
  const sampled = strideSample(train, 1100);
  // Present in even-stride order so the v3 cap (200) keeps a scenario-spread
  // slice, not the file-order head (which is scenario-skewed); the rest are
  // dropped over_cap and counted.
  const headSlice = strideSample(sampled, spec.keepCap);
  const presented = [...headSlice, ...sampled.filter((r) => !headSlice.includes(r))];
  const collector = new Collector(spec, revision, shared);
  collector.ingest(convertMassive(presented, { licence: spec.licence, source: 'AmazonScience/massive' }));
  return {
    collector,
    stats: {
      fetched: sampled.length, revision, fetch_url: url,
      notes: `Official S3 tarball (40 MB) downloaded once; only ${urdu.name} extracted. ur-PK rows in file: ${all.length}, train partition: ${train.length}, stride-sampled ${sampled.length}, presented in even-stride order so the v3 cap of ${spec.keepCap} keeps a scenario-spread slice. HF rows API does not serve this script dataset, hence the official tarball.`,
    },
  };
}

async function fetchTaskmaster(shared: Shared): Promise<{ collector: Collector; stats: Partial<DatasetStats> }> {
  const spec = SOURCES.taskmaster;
  const domains = ['food-ordering', 'music'];
  const all: any[] = [];
  const domainCounts: Record<string, number> = {};
  for (const domain of domains) {
    const url = `https://raw.githubusercontent.com/google-research-datasets/Taskmaster/master/TM-2-2020/data/${domain}.json`;
    const rows = await fetchJson(url);
    if (!Array.isArray(rows)) throw new Error(`Taskmaster ${domain}: expected JSON array`);
    domainCounts[domain] = rows.length;
    for (const row of rows) all.push({ ...row, domain });
  }
  // Stride per domain so both are represented, then interleave by stride order.
  const sampled: any[] = [];
  for (const domain of domains) {
    sampled.push(...strideSample(all.filter((r) => r.domain === domain), 600));
  }
  // Interleave domains, ingest in chunks until the cap is reached so
  // 'fetched' counts dialogues actually presented to the converter.
  const interleaved: any[] = [];
  const perDomain = domains.map((d) => sampled.filter((r) => r.domain === d));
  for (let i = 0; i < Math.max(...perDomain.map((d) => d.length)); i++) {
    for (const list of perDomain) if (list[i]) interleaved.push(list[i]);
  }
  const collector = new Collector(spec, '', shared);
  let presented = 0;
  for (let i = 0; i < interleaved.length && !collector.full; i += 100) {
    const chunk = interleaved.slice(i, i + 100);
    presented += chunk.length;
    collector.ingest(convertTaskmaster(chunk, {
      licence: spec.licence, source: 'google-research-datasets/taskmaster2',
    }));
  }
  return {
    collector,
    stats: {
      fetched: presented,
      fetch_url: domains.map((d) => `https://raw.githubusercontent.com/google-research-datasets/Taskmaster/master/TM-2-2020/data/${d}.json`).join(' + '),
      notes: `Canonical GitHub files (HF script dataset has no rows API). Domain dialogues available: ${JSON.stringify(domainCounts)}; stride-sampled up to 600/domain, presented in chunks until cap. Other domains not fetched (19-23 MB each, off-topic).`,
    },
  };
}

async function fetchAya(shared: Shared): Promise<{ collector: Collector; stats: Partial<DatasetStats> }> {
  const spec = SOURCES.aya;
  const hfId = 'CohereLabs/aya_dataset';
  const { revision } = await hfRevision(hfId, spec.licence);
  // Prefer annotator-written originals; fall back to all Urdu if too few.
  const originalWhere = `"language_code"='urd' AND "annotation_type"='original-annotations'`;
  const allWhere = `"language_code"='urd'`;
  const probeOriginal = await hfFilter(hfId, originalWhere, 0, 1);
  const probeAll = await hfFilter(hfId, allWhere, 0, 1);
  const where = probeOriginal.total >= 700 ? originalWhere : allWhere;
  const total = where === originalWhere ? probeOriginal.total : probeAll.total;
  const collector = new Collector(spec, revision, shared);
  let fetched = 0;
  for (const offset of strideOffsets(total, 100, 10)) {
    if (collector.full) break;
    const { rows } = await hfFilter(hfId, where, offset, 100);
    fetched += rows.length;
    // Strip annotator user_id before conversion — never carried into rows.
    const clean = rows.map(({ user_id, ...rest }: any) => rest);
    collector.ingest(convertUrduSft(clean, { licence: spec.licence, source: hfId }));
  }
  return {
    collector,
    stats: {
      fetched, revision,
      fetch_url: `https://datasets-server.huggingface.co/filter?dataset=${hfId}&where=${encodeURIComponent(where)}`,
      notes: `Urdu rows total: ${probeAll.total} (original-annotations: ${probeOriginal.total}); sampled from ${where === originalWhere ? 'original-annotations only' : 'all Urdu (originals too few)'}, strided pages.`,
      extra: { urdu_total: probeAll.total, urdu_original_annotations: probeOriginal.total },
    },
  };
}

async function fetchCord(shared: Shared): Promise<{ collector: Collector; stats: Partial<DatasetStats> }> {
  const spec = SOURCES.cord;
  const hfId = 'naver-clova-ix/cord-v2';
  const { revision } = await hfRevision(hfId, spec.licence);
  const collector = new Collector(spec, revision, shared);
  const shards = [
    'data/train-00000-of-00004-b4aaeceff1d90ecb.parquet',
    'data/train-00001-of-00004-7dbbe248962764c5.parquet',
  ];
  let fetched = 0;
  let method = '';
  try {
    // Optional dependency: ground_truth column only, via HTTP range requests
    // (train shards are ~450 MB with images; the text column is small).
    // Install ad hoc without touching package.json: npm i --no-save hyparquet
    // or point HYPARQUET_MODULE at an installed copy.
    const modName = process.env.HYPARQUET_MODULE ?? 'hyparquet';
    const hyparquet: any = await import(modName);
    let globalIdx = 0;
    for (const shard of shards) {
      if (collector.full) break;
      const url = `https://huggingface.co/datasets/${hfId}/resolve/main/${shard}`;
      const file = await hyparquet.asyncBufferFromUrl({ url });
      const rows = await hyparquet.parquetReadObjects({ file, columns: ['ground_truth'] });
      fetched += rows.length;
      collector.ingest(convertCord(
        rows.map((r: any, i: number) => ({
          image: `${hfId}:train:${globalIdx + i}`,
          ground_truth: r.ground_truth,
        })),
        { licence: spec.licence, source: hfId },
      ));
      globalIdx += rows.length;
    }
    method = 'parquet column projection (ground_truth only, HTTP range requests via hyparquet); no images downloaded; user turn rebuilt from valid_line labelled words';
  } catch (err) {
    // Fallback: validation split via rows API (100 rows; train shards exceed
    // the datasets-server scan limit). Recorded honestly in the manifest.
    const { rows, total } = await hfRows(hfId, 'default', 'validation', 0, 100);
    fetched = rows.length;
    collector.ingest(convertCord(
      rows.map((r: any, i: number) => ({ image: `${hfId}:validation:${i}`, ground_truth: r.ground_truth })),
      { licence: spec.licence, source: hfId },
    ));
    method = `validation rows API fallback (hyparquet unavailable: ${err instanceof Error ? err.message : err}); validation total ${total}`;
  }
  return {
    collector,
    stats: {
      fetched, revision,
      fetch_url: shards.map((s) => `https://huggingface.co/datasets/${hfId}/resolve/main/${s}`).join(' + '),
      notes: method,
    },
  };
}

// Minimal zip reader (stored + deflate entries) for the UCI zip and the
// xlsx inside it. Central directory gives sizes/offsets.
function zipEntries(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip: end of central directory not found');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('zip: bad central directory entry');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString('utf8');
    const localNameLen = buf.readUInt16LE(localOff + 26);
    const localExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    out.set(name, method === 0 ? Buffer.from(comp) : inflateRawSync(comp));
    off += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const xmlUnescape = (s: string): string => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&');

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    out.push(xmlUnescape([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  }
  return out;
}

function parseSheetRow(rowXml: string, sharedStrings: string[]): (string | number | undefined)[] {
  const cells: (string | number | undefined)[] = [];
  for (const m of rowXml.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>(?:<v>([\s\S]*?)<\/v>|<is><t[^>]*>([\s\S]*?)<\/t><\/is>)?<\/c>/g)) {
    const col = [...m[1]].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
    const isShared = /t="s"/.test(m[2]);
    const raw = m[3] ?? m[4];
    if (raw === undefined) { cells[col] = undefined; continue; }
    if (isShared) cells[col] = sharedStrings[Number(raw)];
    else if (m[4] !== undefined) cells[col] = xmlUnescape(raw);
    else {
      const num = Number(raw);
      cells[col] = Number.isFinite(num) ? num : xmlUnescape(raw);
    }
  }
  return cells;
}

const excelDate = (serial: number): string =>
  new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000)).toISOString().slice(0, 10);

async function fetchRetail(
  shared: Shared,
): Promise<{ collector: Collector; stats: Partial<DatasetStats>; seed: unknown }> {
  const spec = SOURCES.retail;
  const url = 'https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip';
  const zip = zipEntries(await fetchBuffer(url));
  const xlsxName = [...zip.keys()].find((n) => n.endsWith('.xlsx'));
  if (!xlsxName) throw new Error('UCI zip: no xlsx inside');
  const book = zipEntries(zip.get(xlsxName)!);
  const sharedStrings = parseSharedStrings(book.get('xl/sharedStrings.xml')!.toString('utf8'));
  const sheet = book.get('xl/worksheets/sheet1.xml')!.toString('utf8');

  // Row offsets, then strided windows of contiguous lines so invoices are
  // (mostly) complete inside a window and can be aggregated.
  const rowStarts: number[] = [];
  for (const m of sheet.matchAll(/<row [^>]*>/g)) rowStarts.push(m.index!);
  const totalRows = rowStarts.length - 1; // minus header
  const header = parseSheetRow(sheet.slice(rowStarts[0], rowStarts[1]), sharedStrings)
    .map((c) => String(c ?? ''));
  const col = (name: string) => header.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const idx = {
    invoice: col('Invoice'), stock: col('StockCode'), desc: col('Description'),
    qty: col('Quantity'), date: col('InvoiceDate'), price: col('Price'),
    customer: col('Customer ID'), country: col('Country'),
  };
  if (Object.values(idx).some((i) => i < 0)) throw new Error(`retail header mismatch: ${header.join(',')}`);

  const WINDOWS = 70; const WINDOW_LINES = 220;
  const lines: Record<string, any>[] = [];
  for (let w = 0; w < WINDOWS; w++) {
    const startRow = 1 + Math.floor((w * totalRows) / WINDOWS);
    for (let r = startRow; r < Math.min(startRow + WINDOW_LINES, rowStarts.length); r++) {
      const end = rowStarts[r + 1] ?? sheet.length;
      const cells = parseSheetRow(sheet.slice(rowStarts[r], end), sharedStrings);
      lines.push({
        Invoice: cells[idx.invoice] !== undefined ? String(cells[idx.invoice]) : undefined,
        StockCode: cells[idx.stock] !== undefined ? String(cells[idx.stock]) : undefined,
        Description: cells[idx.desc] !== undefined ? String(cells[idx.desc]) : undefined,
        Quantity: Number(cells[idx.qty]),
        InvoiceDate: typeof cells[idx.date] === 'number' ? excelDate(cells[idx.date] as number) : String(cells[idx.date] ?? ''),
        Price: Number(cells[idx.price]),
        'Customer ID': cells[idx.customer] !== undefined ? String(cells[idx.customer]) : undefined,
        Country: cells[idx.country] !== undefined ? String(cells[idx.country]) : undefined,
      });
    }
  }

  // Aggregate sampled lines to invoice rows (customer IDs dropped).
  const byInvoice = new Map<string, Record<string, any>[]>();
  for (const line of lines) {
    if (!line.Invoice) continue;
    const arr = byInvoice.get(line.Invoice) ?? [];
    arr.push(line);
    byInvoice.set(line.Invoice, arr);
  }
  const collector = new Collector(spec, '', shared);
  const examples: TrainExample[] = [];
  let cancelled = 0;
  for (const [invoice, invLines] of byInvoice) {
    if (/^c/i.test(invoice)) { cancelled++; continue; }
    const cleanLines = invLines
      .filter((l) => l.StockCode && Number.isFinite(l.Quantity) && Number.isFinite(l.Price))
      .map((l) => ({
        stock_code: l.StockCode,
        ...(l.Description ? { description: l.Description } : {}),
        qty: l.Quantity, unit_price_gbp: l.Price,
        line_total_gbp: Math.round(l.Quantity * l.Price * 100) / 100,
      }));
    if (!cleanLines.length) continue;
    const total = Math.round(cleanLines.reduce((n, l) => n + l.line_total_gbp, 0) * 100) / 100;
    const output = {
      invoice, date: invLines[0].InvoiceDate, country: invLines[0].Country ?? null,
      currency: 'GBP', lines: cleanLines, total,
    };
    examples.push({
      id: 'pending', task: 'builder', language: 'en',
      category: 'external:online-retail-invoice',
      messages: [
        { role: 'system', content: 'You are Tectonic\'s demo-data summariser. Given sampled invoice lines, reply with only JSON {"invoice":"…","date":"…","country":"…","currency":"GBP","lines":[{"stock_code":"…","qty":0,"unit_price_gbp":0}],"total":0}.' },
        { role: 'user', content: JSON.stringify({ invoice, lines: cleanLines }) },
        { role: 'assistant', content: JSON.stringify(output) },
      ],
      raw: { input: { invoice, sampled_lines: cleanLines.length }, output },
      meta: {
        source_dataset: 'UCI Online Retail II (502)', licence: spec.licence,
        external: true, auxiliary: true, converter: 'online-retail-aggregate',
      },
    });
  }
  collector.ingest({ examples, dropped: cancelled ? { cancelled_invoice: cancelled } : {} });

  // Demo seed aggregates over the same sampled lines; customer ids anonymised.
  const seedResult = convertOnlineRetail(lines, {
    licence: spec.licence, source: 'UCI Online Retail II (502)', limit: 100,
  });
  const seed = {
    ...seedResult.seed,
    customers: seedResult.seed.customers.map((c, i) => ({
      customer: `anon-${i + 1}`, country: c.country, orders: c.orders, lines: c.lines, revenue: c.revenue,
    })),
    note: 'Aggregates over the sampled invoice windows only (not the full 1.07M lines). Customer IDs anonymised. Stock basis is net_qty_sold in sample.',
  };
  return {
    collector, seed,
    stats: {
      fetched: lines.length, fetch_url: url,
      notes: `Official UCI zip (45 MB) -> xlsx sheet 1 (Year 2009-2010, ${totalRows} lines). ${WINDOWS} strided windows x ${WINDOW_LINES} contiguous lines sampled (${lines.length} lines), aggregated to ${byInvoice.size} invoices, capped at ${spec.keepCap} kept. Sheet 2 (2010-2011) not sampled.`,
      extra: { sheet1_lines: totalRows, windows: WINDOWS, window_lines: WINDOW_LINES, invoices_in_sample: byInvoice.size },
    },
  };
}

// --- main --------------------------------------------------------------------

const FETCHERS: Record<string, (shared: Shared) => Promise<{ collector: Collector; stats: Partial<DatasetStats>; seed?: unknown }>> = {
  hermes: fetchHermes,
  glaive: (s) => fetchHfFunction('glaive', 'glaiveai/glaive-function-calling-v2', 'glaive', 15, s),
  toolace: (s) => fetchHfFunction('toolace', 'Team-ACE/ToolACE', 'toolace', 12, s),
  massive: fetchMassive,
  taskmaster: fetchTaskmaster,
  aya: fetchAya,
  cord: fetchCord,
  retail: fetchRetail,
};

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
  const outArg = args.find((a) => a.startsWith('--out='))?.slice(6);
  const trainingDir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dataDir = join(trainingDir, 'data');
  const outDir = outArg ? resolve(outArg) : join(dataDir, 'auxiliary');
  const excludedDir = join(dirname(outDir), 'auxiliary-excluded');
  mkdirSync(outDir, { recursive: true });
  mkdirSync(excludedDir, { recursive: true });

  const shared: Shared = {
    seenMessages: new Set(), seenFunctionQueries: new Set(),
    coreHashes: coreMessageHashes(dataDir), fps: evalFingerprints(),
  };
  console.log(`core message hashes: ${shared.coreHashes.size}, eval fingerprints: ${shared.fps.size}`);

  const keys = Object.keys(SOURCES).filter((k) => !only || only.includes(k));
  const statsList: DatasetStats[] = [];
  // Rows keyed by "<v3Status>:<file>" so excluded sources route to
  // auxiliary-excluded/ and never land in the train-ready directory.
  const rowsByFile = new Map<string, TrainExample[]>();
  let retailSeed: unknown;

  for (const key of keys) {
    const spec = SOURCES[key];
    console.log(`\n== ${key}: ${spec.name} (${spec.licence}, cap ${spec.keepCap}, ${spec.v3Status})`);
    try {
      const { collector, stats, seed } = await FETCHERS[key](shared);
      if (seed !== undefined) retailSeed = seed;
      const mapKey = `${spec.v3Status}:${spec.file}`;
      const rows = rowsByFile.get(mapKey) ?? [];
      rows.push(...collector.kept);
      rowsByFile.set(mapKey, rows);
      const entry: DatasetStats = {
        key, name: spec.name, status: spec.v3Status === 'train-ready' ? 'fetched' : 'excluded',
        source_url: spec.sourceUrl, licence: spec.licence,
        attribution: spec.attribution, fetch_date: FETCH_DATE,
        aux_task: spec.auxTask, file: spec.file, training_use: spec.trainingUse,
        v3_status: spec.v3Status,
        ...(spec.exclusionReason ? { exclusion_reason: spec.exclusionReason } : {}),
        ...(spec.auxTask === 'function-calling' ? { openai_generated_note: OPENAI_GENERATED_NOTE } : {}),
        fetched: stats.fetched ?? 0, kept: collector.kept.length,
        dropped: Object.fromEntries(Object.entries(collector.dropped).sort()),
        credentials_scrubbed_rows: collector.scrubbedRows,
        credentials_scrubbed_values: collector.scrubbedValues,
        ...(stats.fetch_url ? { fetch_url: stats.fetch_url } : {}),
        ...(stats.revision ? { revision: stats.revision } : {}),
        ...(stats.notes ? { notes: stats.notes } : {}),
        ...(stats.extra ? { extra: stats.extra } : {}),
      };
      // Train-ready manifest status is the v3 status, not the fetch verb.
      if (spec.v3Status === 'train-ready') entry.status = 'train-ready' as DatasetStats['status'];
      statsList.push(entry);
      console.log(`   fetched=${entry.fetched} kept=${entry.kept} dropped=${JSON.stringify(entry.dropped)} scrubbed_rows=${entry.credentials_scrubbed_rows}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      statsList.push({
        key, name: spec.name, status: 'failed', source_url: spec.sourceUrl,
        licence: spec.licence, attribution: spec.attribution, fetch_date: FETCH_DATE,
        aux_task: spec.auxTask, file: spec.file, training_use: spec.trainingUse,
        v3_status: spec.v3Status,
        ...(spec.exclusionReason ? { exclusion_reason: spec.exclusionReason } : {}),
        fetched: 0, kept: 0, dropped: {}, credentials_scrubbed_rows: 0,
        credentials_scrubbed_values: 0, error: message,
      });
      console.error(`   FAILED: ${message}`);
    }
  }

  // Preserve manifest entries for datasets this run did not fetch (extra
  // stream-H slices, and sources skipped by --only): a partial refetch must
  // not silently drop Tatoeba/Donut from the train-ready manifest or the
  // excluded sets from theirs. Carried files are re-hashed from disk.
  const fetchedKeys = new Set(statsList.map((s) => s.key));
  const carried = (dir: string, status: string): any[] => {
    const path = join(dir, 'manifest.json');
    if (!existsSync(path)) return [];
    try {
      const prev = JSON.parse(readFileSync(path, 'utf8'));
      return (Array.isArray(prev.datasets) ? prev.datasets : [])
        .filter((d: any) => d.v3_status === status && !fetchedKeys.has(d.key)
          && typeof d.file === 'string' && existsSync(join(dir, d.file)));
    } catch { return []; }
  };
  const trainDatasets: any[] = [
    ...statsList.filter((s) => s.v3_status === 'train-ready'),
    ...carried(outDir, 'train-ready'),
  ];
  const excludedDatasets: any[] = [
    ...statsList.filter((s) => s.v3_status === 'excluded')
      .map((s) => ({ ...s, rows: s.kept, kept: 0 })),
    ...carried(excludedDir, 'excluded'),
  ];

  // Function mix cap — 400 rows is the only function count (Hermes 150 +
  // Glaive 130 + ToolACE 120); excluded When2Call never counts. Enforced
  // against the merged train-ready manifest before anything is written.
  const functionRows = trainDatasets
    .filter((s) => s.aux_task === 'function-calling')
    .reduce((n, s) => n + Number(s.kept ?? 0), 0);
  const cap = functionRows > 0
    ? assertFunctionMixCap(functionRows, CORE_BUILDER_CHANGE)
    : { ratio: 0, minRows: 250, maxRows: 500 };
  console.log(`\nfunction mix: ${functionRows} rows = ${(cap.ratio * 100).toFixed(1)}% of core builder+change ${CORE_BUILDER_CHANGE} (band ${cap.minRows}-${cap.maxRows})${functionRows > 0 ? ' OK' : ' (no function rows in manifest, cap not enforced)'}`);

  const writeRows = (dir: string, status: string): Record<string, { rows: number; sha256: string }> => {
    const files: Record<string, { rows: number; sha256: string }> = {};
    for (const [mapKey, rows] of [...rowsByFile.entries()].sort()) {
      if (!mapKey.startsWith(`${status}:`)) continue;
      const file = mapKey.slice(status.length + 1);
      const content = rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
      writeFileSync(join(dir, file), content, 'utf8');
      files[file] = { rows: rows.length, sha256: sha256(content) };
    }
    return files;
  };
  const trainFiles = writeRows(outDir, 'train-ready');
  const excludedFiles = writeRows(excludedDir, 'excluded');
  if (retailSeed !== undefined) {
    const content = `${JSON.stringify(retailSeed, null, 2)}\n`;
    writeFileSync(join(excludedDir, 'online-retail-seed.json'), content, 'utf8');
    excludedFiles['online-retail-seed.json'] = { rows: 0, sha256: sha256(content) };
  }
  // Re-hash carried files so manifest hashes always match disk.
  const rehash = (dir: string, datasets: any[], files: Record<string, { rows: number; sha256: string }>) => {
    for (const d of datasets) {
      if (files[d.file] || !existsSync(join(dir, d.file))) continue;
      const content = readFileSync(join(dir, d.file), 'utf8');
      files[d.file] = {
        rows: d.file.endsWith('.jsonl') ? content.split('\n').filter((l) => l.trim()).length : 0,
        sha256: sha256(content),
      };
    }
    return Object.fromEntries(Object.entries(files).sort());
  };

  const totalKept = trainDatasets.reduce((n, s) => n + Number(s.kept ?? 0), 0);
  const manifest = {
    generated_by: 'packages/training/ingest/aux-fetch.ts (stream-G sources) + v3 auxiliary cleanup (classification, slicing, CORD rebuild, extra slices merged from former manifest-extra.json)',
    fetch_date: FETCH_DATE,
    v3_classification_date: '2026-12-25',
    scope: 'TRAIN-READY auxiliary rows only. Excluded rows live in ../auxiliary-excluded/ (manifest.json there, with reasons); World Bank WDI is reference lookup only in ../reference/, never SFT. Share-alike SGD/Urdu-Instruct/Bitext and blocked/unclear SMEDA/xLAM/PSIC/Roman-Urdu-Parl/PURE were not fetched.',
    core_reference: {
      builder: 2000, change: 3000, onboarding: 1700, total: 6700,
      note: 'Core synthetic/gold counts unchanged; auxiliary rows are additional and separately tagged.',
    },
    function_mix: {
      rows: functionRows, core_builder_change: CORE_BUILDER_CHANGE,
      ratio_of_core: Number(cap.ratio.toFixed(4)),
      band_rows: [cap.minRows, cap.maxRows], band_pct: '5-10%',
      enforced_by: 'assertFunctionMixCap in packages/training/src/aux-validate.ts',
      note: '400 is the ONLY function-calling row count: Hermes 150 + Glaive 130 + ToolACE 120. When2Call (100) is excluded as mislabelled and does not count toward this mix.',
    },
    openai_generated_note: OPENAI_GENERATED_NOTE,
    ratios: Object.fromEntries(trainDatasets.map((s) => [s.key, {
      kept: Number(s.kept ?? 0),
      pct_of_core_total: Number(((100 * Number(s.kept ?? 0)) / 6700).toFixed(2)),
    }])),
    total_kept: totalKept,
    datasets: trainDatasets,
    files: rehash(outDir, trainDatasets, trainFiles),
  };
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  writeFileSync(join(outDir, 'README.md'), readme(manifest), 'utf8');

  const excludedManifest = {
    generated_by: 'packages/training/ingest/aux-fetch.ts (Taskmaster/Online Retail routing) + v3 auxiliary cleanup (stream-H excluded slices preserved across runs)',
    v3_classification_date: '2026-12-25',
    scope: 'EXCLUDED from training. Nothing in this directory is SFT data; do not merge into training mixes. Rows keep source+licence tags and meta.v3_status="excluded" with meta.exclusion_reason.',
    function_calling_rows: 0,
    function_mix_note: 'Function-calling rows are 400 total, all in ../auxiliary/function-calling.jsonl (Hermes 150 + Glaive 130 + ToolACE 120 = 8% of core 5000). When2Call rows here are mislabelled, excluded, and do not count.',
    total_rows: excludedDatasets.reduce((n, s) => n + Number(s.rows ?? 0), 0),
    datasets: excludedDatasets,
    files: rehash(excludedDir, excludedDatasets, excludedFiles),
  };
  writeFileSync(join(excludedDir, 'manifest.json'), `${JSON.stringify(excludedManifest, null, 2)}\n`, 'utf8');
  writeFileSync(join(excludedDir, 'README.md'), excludedReadme(excludedManifest), 'utf8');
  console.log(`\nwrote train-ready manifest/README to ${outDir}, excluded manifest/README to ${excludedDir}`);
  console.log(`total train-ready kept: ${totalKept}; excluded rows: ${excludedManifest.total_rows}`);
}

function readme(manifest: any): string {
  const rows = manifest.datasets.map((d: any) =>
    `| ${d.name} | ${d.licence} | ${d.kept} | \`${d.file}\` |`).join('\n');
  const attributions = manifest.datasets.map((d: any) =>
    `- **${d.name}** (${d.source_url}${d.revision ? `, revision \`${d.revision}\`` : ''}): ${d.attribution}`).join('\n');
  return `# Auxiliary external datasets — TRAIN-READY only (v3)

This directory holds **only** train-ready auxiliary rows
(${manifest.total_kept}). Excluded rows live in \`../auxiliary-excluded/\`
(with per-dataset reasons in its \`manifest.json\`); World Bank WDI is
reference lookup only in \`../reference/\`, never SFT. Former
\`manifest-extra.json\` / \`README-extra.md\` are merged into
\`manifest.json\` here and \`../auxiliary-excluded/manifest.json\`.

| dataset | licence | rows | file |
| --- | --- | ---: | --- |
${rows}

Function-calling rows total **${manifest.function_mix.rows}**
(Hermes 150 + Glaive 130 + ToolACE 120; 8.0% of core builder+change
5000, hard band 5-10% = 250-500). That is the **only** function count:
When2Call's 100 rows are excluded as mislabelled and do not count.

**OpenAI-generated note:** ${manifest.openai_generated_note}

CORD user turns are receipt text rebuilt from \`valid_line\` labelled
words (0 image_ref-only rows). MASSIVE's system prompt describes Urdu
utterance slot extraction over general assistant utterances, not a
small-business owner. Every row carries \`meta.v3_status="train-ready"\`
plus source, licence, \`aux_task\`, \`source_url\`, revision and
\`training_use\` tags; per-dataset fetched/kept/dropped provenance is in
\`manifest.json\`. Share-alike sets (SGD, Urdu-Instruct, Bitext) and
blocked/unclear sets (SMEDA, xLAM, PSIC, Roman-Urdu-Parl, PURE) were
**not** fetched.

## Attribution

${attributions}

## Re-running

\`\`\`bash
npx tsx packages/training/ingest/aux-fetch.ts
# CORD ground-truth column projection needs hyparquet (optional, not in
# package.json): npm i --no-save hyparquet   (or HYPARQUET_MODULE=/path)
\`\`\`

\`aux-fetch.ts\` reproduces the v3 classification for the sources it
fetches (train-ready caps, Taskmaster/Online Retail routed to
\`../auxiliary-excluded/\`, manifest entries preserved for sources a
partial run did not fetch). Extra slices (Tatoeba, Donut, excluded
stream-H sets, World Bank reference) were fetched by stream H, not
\`aux-fetch.ts\`; converters/classification live in
\`ingest/converters/extra-auxiliary.ts\`. Re-running refetches live
sources; revisions in the manifest pin what was used — check the
manifest diff before merging a refetch.
`;
}

function excludedReadme(manifest: any): string {
  const rows = manifest.datasets.map((d: any) =>
    `| ${d.name} | ${d.rows} | \`${d.file}\` | ${d.exclusion_reason ?? ''} |`).join('\n');
  return `# Auxiliary data EXCLUDED from training (v3)

**Nothing in this directory is SFT data. Do not merge it into training
mixes.** These ${manifest.total_rows} rows are kept with provenance and
reasons so the exclusion decision is auditable and reversible. Every row
carries \`meta.v3_status="excluded"\` and \`meta.exclusion_reason\`;
per-dataset provenance is in \`manifest.json\` here.

| dataset | rows | file | exclusion reason |
| --- | ---: | --- | --- |
${rows}

Function-calling rows are **400 total**, all in
\`../auxiliary/function-calling.jsonl\` (Hermes 150 + Glaive 130 +
ToolACE 120 = 8% of core builder+change 5000). No file here counts
toward that mix — in particular When2Call, whose v2 manifest entry
wrongly counted its 100 rows toward the function cap.

Re-including any slice needs a new decision recorded in
\`docs/datasets.md\`, a cap/prompt fix where the reason demands one, and
moving the file back to \`../auxiliary/\` with manifest updates in both
places.
`;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
