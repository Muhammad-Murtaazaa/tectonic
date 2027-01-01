/**
 * @tectonic/schemas — Zod schemas + TS types for every AI/module document.
 * Hand-written to mirror schemas/*.json (docs/04); fixture parity is proven
 * in schemas.test.ts against schemas/examples/*.json + design/screens.json.
 * OnboardTurn / ImportMapping come from docs/06 §2 / §6 (no JSON schema).
 */
export * from './business-profile';
export * from './module-plan';
export * from './builder-output';
export * from './module-spec';
export * from './module-patch';
export * from './screen-cfg';
export * from './agents';

import { BusinessProfileSchema } from './business-profile';
import { ModulePlanSchema } from './module-plan';
import { BuilderOutputSchema } from './builder-output';
import { ModuleSpecSchema } from './module-spec';
import { ModulePatchSchema, ChangeResponseSchema } from './module-patch';
import { ScreenCfgSchema } from './screen-cfg';
import { OnboardTurnSchema, ImportMappingSchema } from './agents';

/** camelCase aliases for callers that prefer them. */
export const businessProfileSchema = BusinessProfileSchema;
export const modulePlanSchema = ModulePlanSchema;
export const builderOutputSchema = BuilderOutputSchema;
export const moduleSpecSchema = ModuleSpecSchema;
export const modulePatchSchema = ModulePatchSchema;
export const changeResponseSchema = ChangeResponseSchema;
export const screenCfgSchema = ScreenCfgSchema;
export const onboardTurnSchema = OnboardTurnSchema;
export const importMappingSchema = ImportMappingSchema;
