import { z } from 'zod';

/** Mirrors schemas/business-profile.schema.json (additionalProperties: false). */

export const BUSINESS_TYPES = [
  'retail', 'wholesale_trading', 'manufacturing', 'services', 'restaurant',
  'distribution', 'pharmacy', 'construction', 'other',
] as const;
export const BusinessTypeSchema = z.enum(BUSINESS_TYPES);
export type BusinessType = z.infer<typeof BusinessTypeSchema>;

export const LANGUAGES = ['en', 'ur', 'ur-Latn'] as const;
export const LanguageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof LanguageSchema>;

export const LOCATION_KINDS = ['store', 'warehouse', 'factory', 'office'] as const;
export const LocationKindSchema = z.enum(LOCATION_KINDS);
export type LocationKind = z.infer<typeof LocationKindSchema>;

export const ProfileLocationSchema = z
  .object({ name: z.string(), kind: LocationKindSchema })
  .strict();
export type ProfileLocation = z.infer<typeof ProfileLocationSchema>;

export const BusinessProfileSchema = z
  .object({
    // Optional: an owner who never gave a name gets no placeholder name
    // (docs/06 §3 extraction) — the field is omitted, not invented.
    // When present it must still be a real, non-empty name.
    business_name: z.string().min(1).max(120).optional(),
    business_type: BusinessTypeSchema,
    industry: z.string().max(60).optional(),
    country: z.string().regex(/^[A-Z]{2}$/),
    city: z.string().optional(),
    language: LanguageSchema,
    currency: z.string().regex(/^[A-Z]{3}$/),
    fiscal_year_start_month: z.number().int().min(1).max(12).optional(),
    locations: z.array(ProfileLocationSchema).min(1).max(50),
    staff_count: z.number().int().min(1).optional(),
    sells: z.array(z.enum(['products', 'services'])).min(1),
    sales_channels: z
      .array(z.enum(['walk_in', 'wholesale', 'online', 'distributors', 'contracts']))
      .optional(),
    buys_from_suppliers: z.boolean(),
    holds_stock: z.boolean(),
    manufactures: z.boolean().optional(),
    credit_sales: z.boolean().optional(),
    pos_needed: z.boolean().optional(),
    payroll_needed: z.boolean().optional(),
    projects: z.boolean().optional(),
    after_sales_service: z.boolean().optional(),
    tax: z
      .object({
        sales_tax_registered: z.boolean().optional(),
        fbr_pos: z.boolean().optional(),
      })
      .strict()
      .optional(),
    pain_points: z.array(z.string().max(200)).max(10).optional(),
    special_rules: z.array(z.string().max(200)).max(10).optional(),
    confidence: z.record(z.string(), z.number().min(0).max(1)).optional(),
  })
  .strict();
export type BusinessProfile = z.infer<typeof BusinessProfileSchema>;

/** Draft profile during onboarding: every slot optional, same value rules. */
export const BusinessProfilePartialSchema = BusinessProfileSchema.partial();
export type BusinessProfilePartial = z.infer<typeof BusinessProfilePartialSchema>;

export const BUSINESS_PROFILE_KEYS = [
  'business_name', 'business_type', 'industry', 'country', 'city', 'language',
  'currency', 'fiscal_year_start_month', 'locations', 'staff_count', 'sells',
  'sales_channels', 'buys_from_suppliers', 'holds_stock', 'manufactures',
  'credit_sales', 'pos_needed', 'payroll_needed', 'projects',
  'after_sales_service', 'tax', 'pain_points', 'special_rules', 'confidence',
] as const satisfies readonly (keyof BusinessProfile)[];
export type BusinessProfileKey = (typeof BUSINESS_PROFILE_KEYS)[number];
