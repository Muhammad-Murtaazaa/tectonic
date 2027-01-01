import { z } from 'zod';

/** Mirrors schemas/module-plan.schema.json. */

export const MODULE_KEYS = [
  'finance', 'sales', 'inventory', 'purchasing', 'pos',
  'people', 'manufacturing', 'projects', 'service',
] as const;
export const ModuleKeySchema = z.enum(MODULE_KEYS);
export type ModuleKey = z.infer<typeof ModuleKeySchema>;

export const PlannedModuleSchema = z
  .object({
    key: ModuleKeySchema,
    reason: z.string().min(5).max(200),
    settings: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type PlannedModule = z.infer<typeof PlannedModuleSchema>;

export const ModulePlanSchema = z
  .object({
    modules: z.array(PlannedModuleSchema).min(1).max(9),
    questions: z.array(z.string()).max(3).optional(),
    notes: z.string().max(400).optional(),
  })
  .strict();
export type ModulePlan = z.infer<typeof ModulePlanSchema>;
