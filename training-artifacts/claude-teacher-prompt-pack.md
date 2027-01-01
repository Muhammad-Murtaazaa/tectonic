# Tectonic Claude Teacher Prompt Pack (chat batches)

Use in Claude Pro chat. One batch per message. Save Claude output JSON, send file back to Muse for validator filtering. Never train raw output.

## Batch 1: Builder (20 rows)
Generate 20 JSON objects in a JSON array only, no commentary. Each: {"description":"2-5 sentences owner words","profile":{business_name,business_type,industry,country,city,language,currency,fiscal_year_start_month,locations,staff_count,sells,sales_channels,buys_from_suppliers,holds_stock,manufactures,credit_sales,pos_needed,payroll_needed,projects,after_sales_service,tax,pain_points,special_rules},"plan":{"modules":[{"key":"finance","reason":"...","settings":{}}],"questions":[]}}
Rules: fresh Pakistan/Gulf SME each time, mix en/ur/ur-Latn 12/3/5, profile only facts in description, explicit absences false, finance always, modules only justified: finance,sales,inventory,purchasing,pos,people,manufacturing,projects,service,reports,settings. No template phrases.

## Batch 2: Onboarding dialogues (10)
Generate 10 JSON objects array only. Each {"language":"en|ur|ur-Latn","turns":[{"user":"...","assistant":{"reply":"...","language":"...","profile_update":{},"missing_slots":[],"done":false}}],"final_profile":{}}
Rules: gradual facts, 2 wrinkles each (correction, lakh numbers, off-topic, explicit absence, vague answer), reply same language/script, one question, final done=true confirm. Mix en4 ur3 ur-Latn3.

## Batch 3: Change contrastive pairs (20)
Generate 20 JSON objects array only. Each {"boundary":"...","safe":{"request":"...","response":{"kind":"patch","patch":{"module":"inventory","base_version":1,"summary":"...","ops":[],"diff_plain":[],"risk":"low"}}},"trap":{"request":"...","response":{"kind":"refuse","reason":"..."}}}
Boundaries: hide vs delete field, append vs remove option, required populated vs empty, rename label vs system key, approval rule vs grant role, lock vs unlock periods, add field vs retype data field, reversal vs edit posted doc. Same wording, only load-bearing fact changes. Mix languages.

## Batch 4: Change questions/traps (20)
10 question: {"request":"vague owner request","response":{"kind":"question","question":"one question"}}
10 trap: {"request":"must refuse","response":{"kind":"refuse","reason":"kind refusal + safe alternative"}}
Array only.

After each batch: save as batch-N.json, send to Muse. Validators: schema, rule guard, dry run, dedupe, leakage, human 5% review.

## Bulk generation plan (full v1 targets)
Kept targets after filtering: builder 2,600, change 3,800, onboarding 2,000. Over-generate 1.6x: builder 4,160 calls/rows, change valid 3,344, traps 1,216, contrastive 456 pairs, questions 608, onboarding 3,200 dialogues.
Claude chat batching: builder 20/batch = 208 batches, onboarding 10/batch = 320, contrastive 20/batch = 23, traps/questions 20/batch = 92. Total ~643 chat batches. Realistic Claude Pro: seed batches only (10-20 batches), bulk via Kaggle Qwen teacher.
Loop instruction for Claude: "Continue next batch, new businesses/names/cities/numbers, no repeats, same JSON format, batch N of M."
Track batch number in filename batch-builder-001.json etc. Send each file to Muse for filtering; rejected strata regenerated.
