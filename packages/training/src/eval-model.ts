// Eval hook: run the frozen packages/eval suites against a live Ollama
// model tag (docs/09 promotion gate). Usage:
//   OLLAMA_URL=http://localhost:11434 MODEL_BUILDER=tectonic-builder:v1 \
//   MODEL_ONBOARDING=tectonic-onboard:v1 npm run train:eval-model
// Without OLLAMA_URL this refuses to run — the deterministic eval
// (`npm run eval`) is a different condition and must not be confused with
// a model score. Promotion rule: the model must beat the current
// deterministic condition on EVERY metric, else keep the fallback.
import { callJson, modelConfigured, configuredModels } from '../../model-gateway/src/index';
import { runEval } from '../../eval/src/runner';
import { summaryTable } from '../../eval/src/report';
import { BUILDER_SYSTEM_PROMPT, onboardingSystemPrompt, changeSystemPrompt } from './prompts';
import { missingSlots, mergeProfile } from '../../agents/src/onboarding';
import { pathToFileURL } from 'node:url';

async function builderAdapter(input: any) {
  // Fine-tuned builder expects owner free-text and returns {profile, plan}.
  // Frozen cases carry only a profile: send it as JSON text (adapter path,
  // labelled in docs — supplement cases carry real descriptions).
  const description = typeof input?.description === 'string' ? input.description
    : JSON.stringify(input?.profile ?? input);
  const { data } = await callJson<any>({
    model: 'builder', agent: 'builder', temperature: 0.1, timeoutMs: 30000,
    system: BUILDER_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: description }],
    schema: 'json',
  });
  return data?.plan ?? data;
}

async function changeAdapter(request: string, spec: any) {
  const { data } = await callJson<any>({
    model: 'builder', agent: 'change', temperature: 0.1, timeoutMs: 30000,
    system: changeSystemPrompt(spec, request),
    messages: [{ role: 'user', content: request }],
    schema: 'json',
  });
  return data;
}

async function onboardAdapter(input: any) {
  const profile = input?.profile ?? input?.draft ?? {};
  const message = input?.message ?? input?.text ?? '';
  const { data } = await callJson<any>({
    model: 'onboarding', agent: 'onboarding', temperature: 0.6, timeoutMs: 30000,
    system: onboardingSystemPrompt(profile, missingSlots(profile)),
    messages: [{ role: 'user', content: message }],
    schema: 'json',
  });
  // Runner expects the merged profile available for slot scoring.
  return { ...data, profile: mergeProfile(profile, data?.profile_update ?? {}) };
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  if (!modelConfigured()) {
    console.error('train:eval-model: OLLAMA_URL is not set. Start Ollama, create the '
      + 'tectonic-builder:v1 / tectonic-onboard:v1 tags (docs/ai-training.md), then rerun. '
      + 'For the deterministic condition use: npm run eval -- --suite all');
    return 1;
  }
  const limitArg = argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.split('=')[1]) : undefined;
  const models = configuredModels();
  console.log(`Evaluating builder=${models.builder} onboarding=${models.onboarding} `
    + `via ${process.env.OLLAMA_URL} (frozen eval sets, never trained on)`);
  const report: any = await runEval('all', {
    ...(limit ? { limit } : {}),
    adapters: { builder: builderAdapter, change: changeAdapter, onboard: onboardAdapter },
  });
  console.log(summaryTable(report));
  console.log('Promotion rule: beat the current condition on EVERY metric (docs/09), '
    + 'otherwise keep the deterministic fallback.');
  return report?.overall?.pass === false ? 1 : 0;
}

const invokedAsScript = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsScript) main().then((code) => process.exit(code));
