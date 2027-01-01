import { z } from 'zod';
import { BusinessProfileSchema } from './business-profile';
import { ModulePlanSchema } from './module-plan';

/**
 * Builder agent output (docs/06 §3). Mirrors
 * schemas/builder-output.schema.json (additionalProperties: false).
 *
 * The builder takes the owner's free-text description (English, Urdu
 * script, or Roman Urdu), first extracts a BusinessProfile from what they
 * actually said, then chooses a ModulePlan for it. Both halves are
 * returned together so the extraction can be confirmed/corrected before
 * the plan is installed. Field names are exactly `profile` and `plan`,
 * matching the training rows (packages/training gen-builder: assistant
 * JSON and raw.output are both `{ profile, plan }`).
 */
export const BuilderOutputSchema = z
  .object({
    profile: BusinessProfileSchema,
    plan: ModulePlanSchema,
  })
  .strict();
export type BuilderOutput = z.infer<typeof BuilderOutputSchema>;
