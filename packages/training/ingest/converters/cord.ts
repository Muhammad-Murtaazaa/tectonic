// CORD v2 -> bill-reading pairs (receipt TEXT + structured bill JSON).
//
// Assumed source schema (naver-clova-ix/cord-v2):
//   { image: { path: string } | string,
//     ground_truth: JSON-string {
//        gt_parse: { menu: [{ nm, cnt, price, ... }] | { nm, cnt, price },
//                    sub_total?: { subtotal_price, tax_price, ... },
//                    total: { total_price, cashprice, changeprice, ... } },
//        valid_line: [{ words: [{ text, quad: {x1,y1,x2,y2,x3,y3,x4,y4},
//                                 row_id, is_key }], category, group_id }],
//        meta: {...} } }
// NO images are downloaded or embedded. The user turn is receipt text
// rebuilt from the ground_truth valid_line labelled words (grouped by
// row_id, words sorted by quad x, lines by quad y) so the assistant JSON
// is grounded in text the model can actually see. v2 rows carried only
// {image_ref} in the user turn — ungrounded, fixed in v3 (2026-12-25);
// rows without labelled words are dropped as no_labelled_words rather
// than emitted image_ref-only. The image reference survives only as
// provenance (meta.source_ref / raw.input.source_ref).
// Output: task builder, category external:cord-bill-ocr, auxiliary;
// assistant JSON is the structured bill {items:[{name,qty,price}],
// subtotal?, tax?, discount?, total, currency:null} — amounts kept as the
// source strings (CORD prices are formatted text, e.g. "60,000"; parsing
// them into numbers here would invent precision). total_numeric is added
// only when the total parses cleanly.
import {
  Collector, assertLicence, isMain, isObj, json, parseMaybeJson, smokeMain,
  type ConverterOpts, type ConverterResult,
} from './index';

export const CORD_SYSTEM = `You are Tectonic's bill reader. Given the OCR text lines of a receipt, extract the bill and reply
with only JSON {"items":[{"name":"…","qty":"…","price":"…"}],"subtotal":"…","tax":"…","total":"…"}.
Copy amounts exactly as printed in the receipt text. Never guess an item that is not in the text.`;

function imageRef(row: any): string | undefined {
  const img = row.image ?? row.image_path ?? row.file_name ?? row.filename;
  if (typeof img === 'string' && img.trim() && !img.startsWith('data:')) return img.trim();
  if (isObj(img) && typeof img.path === 'string' && img.path.trim()) return img.path.trim();
  return undefined;
}

function parseAmount(s: any): number | undefined {
  if (typeof s === 'number' && Number.isFinite(s)) return s;
  if (typeof s !== 'string') return undefined;
  const n = Number(s.replace(/[^0-9.\-]/g, ''));
  return s.trim() && Number.isFinite(n) ? n : undefined;
}

const quadVal = (w: any, k: string): number => {
  const v = isObj(w?.quad) ? Number(w.quad[k]) : NaN;
  return Number.isFinite(v) ? v : 0;
};

/**
 * Receipt text from ground_truth valid_line labelled words: words grouped
 * into physical lines by row_id, sorted left-to-right by quad x; lines
 * sorted top-to-bottom by quad y. Returns '' when no labelled words exist
 * (caller drops the row — never emit an image_ref-only example).
 */
export function receiptTextFromGroundTruth(gt: any): string {
  const validLine = isObj(gt) && Array.isArray(gt.valid_line) ? gt.valid_line : [];
  const lines = new Map<string, any[]>();
  validLine.forEach((vl: any, li: number) => {
    const words = (Array.isArray(vl?.words) ? vl.words : [])
      .filter((w: any) => isObj(w) && String(w.text ?? '').trim());
    if (!words.length) return;
    const rid = String(words[0].row_id ?? `line-${li}`);
    lines.set(rid, [...(lines.get(rid) ?? []), ...words]);
  });
  const rendered = [...lines.values()].map((words) => {
    const sorted = [...words].sort(
      (a, b) => Math.min(quadVal(a, 'x1'), quadVal(a, 'x4'))
        - Math.min(quadVal(b, 'x1'), quadVal(b, 'x4')),
    );
    return {
      y: Math.min(...sorted.map((w) => Math.min(quadVal(w, 'y1'), quadVal(w, 'y2')))),
      x: Math.min(...sorted.map((w) => quadVal(w, 'x1'))),
      text: sorted.map((w) => String(w.text).trim()).join(' '),
    };
  });
  rendered.sort((a, b) => a.y - b.y || a.x - b.x);
  return rendered.map((l) => l.text).join('\n');
}

export function convertCord(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const gt = parseMaybeJson(row.ground_truth ?? row.gt ?? row.parse);
    const parse = isObj(gt) ? (isObj(gt.gt_parse) ? gt.gt_parse : gt) : undefined;
    if (!isObj(parse)) { out.drop('bad_ground_truth'); continue; }
    const receiptText = receiptTextFromGroundTruth(gt);
    if (!receiptText) { out.drop('no_labelled_words'); continue; }
    const ref = imageRef(row);
    const menuRaw = Array.isArray(parse.menu) ? parse.menu : isObj(parse.menu) ? [parse.menu] : [];
    const items = menuRaw
      .filter(isObj)
      .map((m: any) => ({
        name: String(m.nm ?? m.name ?? '').trim(),
        ...(m.cnt !== undefined ? { qty: String(m.cnt) } : {}),
        ...(m.price !== undefined ? { price: String(m.price) } : {}),
      }))
      .filter((m: any) => m.name);
    const total = parse.total?.total_price ?? parse.total_price;
    if (!items.length && total === undefined) { out.drop('empty_parse'); continue; }
    const bill: Record<string, any> = {
      items,
      ...(parse.sub_total?.subtotal_price !== undefined ? { subtotal: String(parse.sub_total.subtotal_price) } : {}),
      ...(parse.sub_total?.tax_price !== undefined ? { tax: String(parse.sub_total.tax_price) } : {}),
      ...(parse.sub_total?.discount_price !== undefined ? { discount: String(parse.sub_total.discount_price) } : {}),
      ...(total !== undefined ? { total: String(total) } : {}),
      ...(parseAmount(total) !== undefined ? { total_numeric: parseAmount(total) } : {}),
      currency: null,
    };
    out.add({
      converter: 'cord', task: 'builder', language: 'en',
      category: 'external:cord-bill-ocr', auxiliary: true,
      messages: [
        { role: 'system', content: CORD_SYSTEM },
        { role: 'user', content: `Extract the bill from this receipt text:\n${receiptText}` },
        { role: 'assistant', content: json(bill) },
      ],
      raw: { input: { receipt_text: receiptText, ...(ref ? { source_ref: ref } : {}) }, output: bill },
      meta: {
        source_row: i + 1, items: items.length,
        grounded_in: 'valid_line labelled words (ground_truth)',
        receipt_text_lines: receiptText.split('\n').length,
        ...(ref ? { source_ref: ref } : {}),
      },
    });
  }
  return out.result();
}

const word = (text: string, x: number, y: number, rowId: number) => ({
  text, row_id: rowId, is_key: 0,
  quad: { x1: x, y1: y, x2: x + 40, y2: y, x3: x + 40, y3: y + 20, x4: x, y4: y + 20 },
});

export const CORD_SMOKE_FIXTURES: any[] = [
  {
    image: { path: 'cord-v2/train/receipt_0001.png' },
    ground_truth: JSON.stringify({
      gt_parse: { menu: [{ nm: 'ICE TEA', cnt: '2', price: '20,000' }, { nm: 'NASI GORENG', cnt: '1', price: '35,000' }], sub_total: { subtotal_price: '55,000', tax_price: '5,500' }, total: { total_price: '60,500' } },
      valid_line: [
        { category: 'menu.cnt', words: [word('2', 10, 100, 1)] },
        { category: 'menu.nm', words: [word('ICE', 60, 100, 1), word('TEA', 110, 100, 1)] },
        { category: 'menu.price', words: [word('20,000', 300, 100, 1)] },
        { category: 'menu.cnt', words: [word('1', 10, 140, 2)] },
        { category: 'menu.nm', words: [word('NASI', 60, 140, 2), word('GORENG', 130, 140, 2)] },
        { category: 'menu.price', words: [word('35,000', 300, 140, 2)] },
        { category: 'total.total_price', words: [word('TOTAL', 60, 220, 3), word('60,500', 300, 220, 3)] },
      ],
    }),
  },
  // No labelled words: dropped as no_labelled_words, never image_ref-only.
  { image: 'cord-v2/train/receipt_0002.png', ground_truth: { gt_parse: { menu: { nm: 'KOPI', cnt: '1', price: '15,000' }, total: { total_price: '15,000' } } } },
  { image: { bytes: '…' }, ground_truth: '{"gt_parse":{"menu":[],"total":{"total_price":"1"}}}' },
];

if (isMain(import.meta.url)) smokeMain('cord', convertCord, CORD_SMOKE_FIXTURES);
