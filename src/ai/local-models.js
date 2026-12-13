// ai/local-models.js — Which on-device models the Local engine offers. DATA ONLY: nothing here runs.
//
// This is the one file to edit (by hand, or by scripts/check-webllm.js) when a model or the WebLLM version changes.
// config.js builds WEBLLM_URL and LOCAL_TIERS from it.
//
// Before changing anything, check every id against the model list inside the WebLLM version named below:
//   node scripts/check-webllm.js --check
// (the unit tests run the same check on the shape; the weekly "WebLLM check" workflow runs it against WebLLM itself).
//
// WEBLLM_VERSION : exact WebLLM release the page loads from the CDN. Never a range or "latest".
//
// Per size (setting `aiLocalModel`, ids in core/settings.js):
//   label    : shown to the reader.
//   model    : the normal build (half-precision shaders).
//   compat   : the f32 build of the same model, for GPUs/drivers whose f16 shaders fail to compile
//              ("compatibility mode", see engines/local.js). Larger download, more graphics memory.
//   size     : rough one-time download, shown before the reader picks it.
//   gpu      : rough graphics memory needed while it runs (WebLLM's own figures for the f16 build, rounded up).
//   previous : builds this size used before, newest first, as { model, compat }. A reader who already holds one of
//              them is OFFERED the current model (Update / Skip this version) instead of a silent re-download, and
//              "Skip this version" keeps running the old one. List an old build here only while it still exists in
//              WEBLLM_VERSION's model list (check-webllm.js drops the ones that no longer do), because a skipped
//              reader keeps loading it. An older build that is not listed is simply ignored.
//
// When you swap a size to a newer model: move the current { model, compat } to the front of `previous`, then put the
// new ids in `model` and `compat`, and update `size` and `gpu`. Judge real answers first: a model can behave
// differently from the one rag.js's prompts were tuned on (some newer families start with visible "thinking").

export const WEBLLM_VERSION = '0.2.79';

export const LOCAL_MODELS = {
    small:  { label: 'Small',  model: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', compat: 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC', size: 'about 1 GB', gpu: 'about 2 GB', previous: [] },
    medium: { label: 'Medium', model: 'Qwen2.5-3B-Instruct-q4f16_1-MLC',   compat: 'Qwen2.5-3B-Instruct-q4f32_1-MLC',   size: 'about 2 GB', gpu: 'about 3 GB', previous: [] },
    large:  { label: 'Large',  model: 'Qwen2.5-7B-Instruct-q4f16_1-MLC',   compat: 'Qwen2.5-7B-Instruct-q4f32_1-MLC',   size: 'about 5 GB', gpu: 'about 6 GB', previous: [] },
};
