import { z } from 'zod';
import { ModuleKeySchema } from './module-plan';

/** Mirrors schemas/module-spec.schema.json, including its conditional rules:
 *  type=ref requires `ref`; type=select/multiselect requires `options`. */

export const FIELD_TYPES = [
  'text', 'longtext', 'number', 'money', 'qty', 'percent', 'date', 'datetime',
  'bool', 'select', 'multiselect', 'ref', 'file', 'email', 'phone', 'ntn', 'cnic',
] as const;
export const FieldTypeSchema = z.enum(FIELD_TYPES);
export type FieldType = z.infer<typeof FieldTypeSchema>;

const keyPattern = /^[a-z][a-z0-9_]{0,39}$/;

export const FieldSpecSchema = z
  .object({
    key: z.string().regex(keyPattern),
    label: z.string().max(60),
    type: FieldTypeSchema,
    ref: z.string().optional(),
    options: z.array(z.string()).optional(),
    unit: z.string().optional(),
    required: z.boolean().optional(),
    unique: z.boolean().optional(),
    system: z.boolean().optional(),
    custom: z.boolean().optional(),
    mono: z.boolean().optional(),
    hidden: z.boolean().optional(),
    added_in: z.number().int().min(1).optional(),
    default: z.unknown().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    pattern: z.string().optional(),
    help: z.string().max(200).optional(),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (f.type === 'ref' && !f.ref)
      ctx.addIssue({ code: 'custom', path: ['ref'], message: 'ref field requires `ref` (target entity key)' });
    if ((f.type === 'select' || f.type === 'multiselect') && !f.options)
      ctx.addIssue({ code: 'custom', path: ['options'], message: `${f.type} field requires \`options\`` });
    // Money is integer minor units (paisa) everywhere (CONTRACTS.md), so a
    // money field's default/min/max must be minor ints, never rupee floats.
    if (f.type === 'money') {
      for (const k of ['default', 'min', 'max'] as const) {
        const v = f[k];
        if (v !== undefined && !(typeof v === 'number' && Number.isInteger(v)))
          ctx.addIssue({
            code: 'custom', path: [k],
            message: `money field \`${k}\` must be an integer in minor units`,
          });
      }
    }
  });
export type FieldSpec = z.infer<typeof FieldSpecSchema>;

export const EntityListCfgSchema = z
  .object({
    columns: z.array(z.string()).optional(),
    filters: z.array(z.string()).optional(),
    search: z.array(z.string()).optional(),
  })
  .passthrough();
export type EntityListCfg = z.infer<typeof EntityListCfgSchema>;

export const FormSectionSchema = z
  .object({ title: z.string(), fields: z.array(z.string()) })
  .passthrough();
export type FormSection = z.infer<typeof FormSectionSchema>;

export const EntityFormCfgSchema = z
  .object({ sections: z.array(FormSectionSchema).optional() })
  .passthrough();
export type EntityFormCfg = z.infer<typeof EntityFormCfgSchema>;

export const EntitySpecSchema = z
  .object({
    key: z.string().regex(keyPattern),
    label: z.string(),
    plural: z.string().optional(),
    table: z.string().optional(),
    id_prefix: z.string().nullable().optional(),
    custom: z.boolean().optional(),
    fields: z.array(FieldSpecSchema),
    list: EntityListCfgSchema.optional(),
    form: EntityFormCfgSchema.optional(),
  })
  .strict();
export type EntitySpec = z.infer<typeof EntitySpecSchema>;

export const WorkflowTransitionSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    action: z.string(),
    permission: z.string().optional(),
    guards: z.array(z.string()).optional(),
  })
  .passthrough();
export type WorkflowTransition = z.infer<typeof WorkflowTransitionSchema>;

export const WorkflowSpecSchema = z
  .object({
    entity: z.string(),
    states: z.array(z.string()),
    transitions: z.array(WorkflowTransitionSchema).optional(),
  })
  .passthrough();
export type WorkflowSpec = z.infer<typeof WorkflowSpecSchema>;

export const RULE_OPS = ['=', '!=', '>', '>=', '<', '<=', 'in', 'empty', 'not_empty'] as const;
export const RuleOpSchema = z.enum(RULE_OPS);
export type RuleOp = z.infer<typeof RuleOpSchema>;

export const RuleThenSchema = z
  .object({
    require_approval: z.string().optional(),
    notify: z.string().optional(),
    set_default: z.record(z.string(), z.unknown()).optional(),
    block_if: z.string().optional(),
  })
  .strict()
  .refine((t) => Object.values(t).some((v) => v !== undefined), {
    message: 'rule `then` needs at least one action',
  });
export type RuleThen = z.infer<typeof RuleThenSchema>;

export const RuleSpecSchema = z
  .object({
    key: z.string(),
    entity: z.string(),
    when: z
      .object({ field: z.string(), op: RuleOpSchema, value: z.unknown() })
      .passthrough()
      // JSON schema requires `value`; z.unknown() alone accepts a missing
      // key, so check presence explicitly (null is a valid value).
      .superRefine((w, ctx) => {
        if (!('value' in w))
          ctx.addIssue({ code: 'custom', path: ['value'], message: 'rule `when` requires `value`' });
      }),
    then: RuleThenSchema,
  })
  .passthrough();
export type RuleSpec = z.infer<typeof RuleSpecSchema>;

export const ModuleSpecSchema = z
  .object({
    key: ModuleKeySchema,
    version: z.number().int().min(1),
    library_version: z.string().optional(),
    name: z.string(),
    icon: z.string().optional(),
    settings: z.record(z.string(), z.unknown()).optional(),
    entities: z.array(EntitySpecSchema),
    workflows: z.array(WorkflowSpecSchema).optional(),
    rules: z.array(RuleSpecSchema).optional(),
    permissions: z.array(z.string()).optional(),
    screens: z.array(z.string()).optional(),
    reports: z.array(z.string()).optional(),
  })
  .strict();
export type ModuleSpec = z.infer<typeof ModuleSpecSchema>;
