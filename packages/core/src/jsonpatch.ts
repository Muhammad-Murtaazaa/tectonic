// RFC 6902 JSON Patch — add / remove / replace / test subset (docs/04 §4).
// `move` and `copy` are deliberately unsupported: SafeApply never needs them
// and rejecting them keeps the rule-guard surface small.
// applyPatch never mutates its input; it applies to a deep clone.
import { err } from './errors';

export interface JsonPatchOp {
  op: 'add' | 'remove' | 'replace' | 'test' | 'move' | 'copy';
  path: string;
  value?: any;
  from?: string;
}

export const clone = <T>(x: T): T =>
  x === undefined ? x : JSON.parse(JSON.stringify(x));

export function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (typeof a === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

/** Split an RFC 6901 pointer into unescaped segments. "" => [] (root). */
export function parsePointer(path: string): string[] {
  if (path === '') return [];
  if (typeof path !== 'string' || !path.startsWith('/'))
    throw err('VALIDATION', `Invalid JSON pointer: ${String(path)}`);
  return path.slice(1).split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
}

export function getAtPointer(doc: any, path: string): any {
  let cur = doc;
  for (const seg of parsePointer(path)) {
    if (cur === null || typeof cur !== 'object') return undefined;
    if (seg === '__proto__' || seg === 'constructor' || seg === 'prototype') return undefined;
    // Own properties only: inherited members (toString, …) are not document data.
    cur = Array.isArray(cur) ? cur[arrayIndex(seg, cur.length, false)]
      : Object.prototype.hasOwnProperty.call(cur, seg) ? cur[seg] : undefined;
    if (cur === undefined) return undefined;
  }
  return cur;
}

function arrayIndex(seg: string, length: number, allowEnd: boolean): number {
  if (!/^(0|[1-9][0-9]*)$/.test(seg))
    throw err('VALIDATION', `Invalid array index "${seg}" in patch path`);
  const i = Number(seg);
  if (i > length || (!allowEnd && i === length))
    throw err('VALIDATION', `Patch path index ${i} is out of bounds (length ${length})`);
  return i;
}

function parentOf(doc: any, segs: string[], path: string): { parent: any; key: string } {
  let cur = doc;
  for (const seg of segs.slice(0, -1)) {
    if (cur === null || typeof cur !== 'object')
      throw err('VALIDATION', `Patch path ${path} does not exist`);
    cur = Array.isArray(cur) ? cur[arrayIndex(seg, cur.length, false)] : cur[seg];
    if (cur === undefined) throw err('VALIDATION', `Patch path ${path} does not exist`);
  }
  if (cur === null || typeof cur !== 'object')
    throw err('VALIDATION', `Patch path ${path} does not exist`);
  return { parent: cur, key: segs[segs.length - 1] };
}

export function applyOp(doc: any, op: JsonPatchOp): any {
  if (!op || typeof op.path !== 'string')
    throw err('VALIDATION', 'Patch operation needs a path');
  if (op.op === 'move' || op.op === 'copy')
    throw err('VALIDATION', `Patch operation "${op.op}" is not supported`);
  if (!['add', 'remove', 'replace', 'test'].includes(op.op))
    throw err('VALIDATION', `Unknown patch operation "${String((op as any).op)}"`);
  if ((op.op === 'add' || op.op === 'replace' || op.op === 'test') && !('value' in op))
    throw err('VALIDATION', `Patch operation "${op.op}" at ${op.path} needs a value`);

  const segs = parsePointer(op.path);
  if (segs.some((seg) => seg === '__proto__' || seg === 'constructor' || seg === 'prototype'))
    throw err('VALIDATION', `Patch path ${op.path} is not allowed`);
  if (segs.length === 0) { // root
    if (op.op === 'remove') throw err('VALIDATION', 'Cannot remove the document root');
    if (op.op === 'test') {
      if (!deepEqual(doc, op.value)) throw err('VALIDATION', `Patch test failed at ${op.path || '/'}`);
      return doc;
    }
    return clone(op.value);
  }

  const { parent, key } = parentOf(doc, segs, op.path);
  if (Array.isArray(parent)) {
    if (op.op === 'add') {
      if (key === '-') parent.push(clone(op.value));
      else parent.splice(arrayIndex(key, parent.length, true), 0, clone(op.value));
    } else {
      const i = arrayIndex(key, parent.length, false);
      if (op.op === 'remove') parent.splice(i, 1);
      else if (op.op === 'replace') parent[i] = clone(op.value);
      else if (!deepEqual(parent[i], op.value))
        throw err('VALIDATION', `Patch test failed at ${op.path}`);
    }
  } else {
    const exists = Object.prototype.hasOwnProperty.call(parent, key);
    if (op.op === 'add') parent[key] = clone(op.value);
    else {
      if (!exists) throw err('VALIDATION', `Patch path ${op.path} does not exist`);
      if (op.op === 'remove') delete parent[key];
      else if (op.op === 'replace') parent[key] = clone(op.value);
      else if (!deepEqual(parent[key], op.value))
        throw err('VALIDATION', `Patch test failed at ${op.path}`);
    }
  }
  return doc;
}

/** Apply ops in order to a clone of `doc`; the input is never mutated. */
export function applyPatch<T = any>(doc: T, ops: JsonPatchOp[]): T {
  if (!Array.isArray(ops)) throw err('VALIDATION', 'Patch ops must be an array');
  let out: any = clone(doc);
  for (const op of ops) out = applyOp(out, op);
  return out;
}
export const jsonpatch = { apply: applyPatch, applyOp, parsePointer, getAtPointer, deepEqual, clone };
