# Tectonic builder+change model (Qwen3-14B QLoRA -> GGUF Q4_K_M).
# export_gguf.py copies this next to the exported GGUF. FROM path is relative
# to where you run `ollama create`, so run it from the export dir:
#   cd exports/builder-v1
#   ollama create tectonic-builder:v1 -f Modelfile.builder
# If your GGUF lives elsewhere, edit the FROM line to its real path.
FROM ./model.gguf

# Builder/change must emit strict JSON: near-deterministic (docs/06: 0.1).
PARAMETER temperature 0.1
PARAMETER num_ctx 8192
# ChatML turn end for Qwen3. Confirm against the tokenizer if the base
# release changes its template.
PARAMETER stop "<|im_end|>"
PARAMETER stop "<|endoftext|>"
