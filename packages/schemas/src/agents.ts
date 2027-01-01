import { z } from 'zod';
import {
  BusinessProfilePartialSchema,
  LanguageSchema,
  BUSINESS_PROFILE_KEYS,
} from './business-profile';
import { FieldTypeSchema } from './module-spec';

/** Agent I/O shapes from docs/06-ai-agents.md §2 (OnboardTurn) and §6 (ImportMapping). */

export const OnboardTurnSchema = z
  .object({
    reply: z.string().min(1).max(1000),
    language: LanguageSchema,
    profile_update: BusinessProfilePartialSchema,
    missing_slots: z.array(z.enum(BUSINESS_PROFILE_KEYS)),
    done: z.boolean(),
  })
  .strict();
export type OnboardTurn = z.infer<typeof OnboardTurnSchema>;

export const IMPORT_TRANSFORMS = [
  'trim', 'parse_money', 'parse_qty', 'parse_date_dmy', 'parse_date_mdy',
  'upper', 'lower', 'split_uom',
] as const;
export const ImportTransformSchema = z.enum(IMPORT_TRANSFORMS);
export type ImportTransform = z.infer<typeof ImportTransformSchema>;

export const ImportColumnMappingSchema = z
  .object({
    source: z.string().min(1),
    field: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    transform: ImportTransformSchema.optional(),
  })
  .strict();
export type ImportColumnMapping = z.infer<typeof ImportColumnMappingSchema>;

export const SuggestedFieldSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    label: z.string().min(1).max(60),
    type: FieldTypeSchema,
    ref: z.string().optional(),
    options: z.array(z.string()).optional(),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (f.type === 'ref' && !f.ref)
      ctx.addIssue({ code: 'custom', path: ['ref'], message: 'ref field requires `ref`' });
    if ((f.type === 'select' || f.type === 'multiselect') && !f.options)
      ctx.addIssue({ code: 'custom', path: ['options'], message: `${f.type} field requires \`options\`` });
  });
export type SuggestedField = z.infer<typeof SuggestedFieldSchema>;

export const ImportMappingSchema = z
  .object({
    entity: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    mapping: z.array(ImportColumnMappingSchema),
    unmapped: z.array(z.string()).optional(),
    new_fields_suggested: z.array(SuggestedFieldSchema).optional(),
  })
  .strict();
export type ImportMapping = z.infer<typeof ImportMappingSchema>;
