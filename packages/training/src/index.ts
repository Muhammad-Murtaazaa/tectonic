// Tectonic training-data pipeline (docs/06 §8) — public surface.
// Generators (gen-builder / gen-change / gen-onboarding) feed runPipeline;
// validate + leakage are the gates; teacher-prompts is the v1 path.
export * from './types';
export * from './prng';
export * from './prompts';
export * from './validate';
export * from './leakage';
export * from './pipeline';
export * from './teacher-prompts';
