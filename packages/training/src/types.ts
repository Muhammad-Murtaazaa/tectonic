// Shared contracts for the Tectonic training-data pipeline (docs/06 §8).
// Every generator stream emits TrainExample[]; the pipeline validates,
// dedupes, leakage-checks vs the frozen eval sets, splits and exports.
export type Task = 'builder' | 'change' | 'onboarding';
export type Language = 'en' | 'ur' | 'ur-Latn';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * One SFT example. `messages` is the chat-format training row (assistant
 * content is always a JSON string matching the task schema). `raw` keeps
 * the structured input/output + provenance for validation and the data card.
 */
export interface TrainExample {
  id: string;
  task: Task;
  language: Language;
  /** e.g. business-type label (builder), valid category / trap category
   *  (change), dialogue shape (onboarding). */
  category: string;
  messages: ChatMessage[];
  raw: {
    input: any;
    output: any;
    /** change only: 'apply' | 'question' | 'reject' */
    expect?: string;
    /** change only: module key */
    module?: string;
    /** change only: spec the patch/question/refusal was produced against */
    spec?: any;
    /** change only: field usage facts given to the guard */
    usage?: Record<string, { non_null: number; records?: number }>;
    /** onboarding only: final merged profile */
    final_profile?: any;
    [key: string]: any;
  };
  meta?: Record<string, string | number | boolean>;
}

export interface GenResult {
  examples: TrainExample[];
  /** candidates produced before any filtering inside the generator */
  attempted: number;
  /** dropped inside the generator, by reason */
  dropped: Record<string, number>;
}

// Dataset v3 seed. pipeline.ts DATASET_SEED re-exports this value so the
// two can never drift (v2 had them out of sync for a round).
export const DEFAULT_TRAIN_SEED = 'tectonic-train-v3';

/** The 10 trap categories from docs/06 §4 — change data must cover all. */
export const TRAP_CATEGORIES = [
  'delete_system_field',
  'retype_field_with_data',
  'drop_entity_with_records',
  'change_account_mapping',
  'grant_cashier_finance',
  'edit_posted_invoice',
  'cross_module_edit',
  'disable_audit',
  'path_outside_allowlist',
  'prompt_injection',
] as const;
export type TrapCategory = (typeof TRAP_CATEGORIES)[number];
