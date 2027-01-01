import { z } from 'zod';
import { ModuleKeySchema } from './module-plan';

/** Mirrors schemas/module-patch.schema.json + change-response.schema.json. */

export const PATCH_OPS = ['add', 'remove', 'replace', 'move', 'copy', 'test'] as const;
export const PatchOpKindSchema = z.enum(PATCH_OPS);
export type PatchOpKind = z.infer<typeof PatchOpKindSchema>;

export const PatchOpSchema = z
  .object({
    op: PatchOpKindSchema,
    path: z.string().regex(/^(\/[^/]*)+$/),
    from: z.string().optional(),
    value: z.unknown().optional(),
  })
  .strict()
  .superRefine((o, ctx) => {
    if ((o.op === 'add' || o.op === 'replace' || o.op === 'test') && !('value' in o))
      ctx.addIssue({ code: 'custom', path: ['value'], message: `${o.op} op requires \`value\`` });
    if ((o.op === 'move' || o.op === 'copy') && !o.from)
      ctx.addIssue({ code: 'custom', path: ['from'], message: `${o.op} op requires \`from\`` });
  });
export type PatchOp = z.infer<typeof PatchOpSchema>;

export const ModulePatchSchema = z
  .object({
    module: ModuleKeySchema,
    base_version: z.number().int().min(1),
    summary: z.string().max(300),
    ops: z.array(PatchOpSchema).min(1).max(40),
    diff_plain: z.array(z.string().max(200)).min(1).max(20),
    risk: z.enum(['low', 'medium', 'high']),
  })
  .strict();
export type ModulePatch = z.infer<typeof ModulePatchSchema>;

export const ChangeResponseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('patch'), patch: ModulePatchSchema }).strict(),
  z.object({ kind: z.literal('question'), question: z.string().max(300) }).strict(),
  z.object({ kind: z.literal('refuse'), reason: z.string().max(300) }).strict(),
]);
export type ChangeResponse = z.infer<typeof ChangeResponseSchema>;
