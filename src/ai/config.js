// ai/config.js — The few values to edit when deploying the assistant.

// Cloud engine: URL of your proxy (see ai/proxy/worker.js and ai/proxy/README.md).
// It holds the API key; the browser never does. Leave empty and "Cloud" stays
// disabled in Settings, with an explanation. After deploying the proxy, paste
// the URL it printed, e.g. 'https://pooja-ai-proxy.<your-subdomain>.workers.dev'.
export const CLOUD_ENDPOINT = 'https://pooja-ai-proxy.abhijith-da.workers.dev';

// Local engine: runs in the browser on WebGPU through WebLLM.
// Loaded only when the reader picks "Local", from a CDN, pinned to an exact
// version. The version and the model ids live in local-models.js (data only);
// every id there must exist in that WebLLM version's own model list, which
// `node scripts/check-webllm.js --check` verifies. WebLLM's list changes between
// versions and nothing else checks it at build time.
import { WEBLLM_VERSION, LOCAL_MODELS } from './local-models.js';

export const WEBLLM_URL = `https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@${WEBLLM_VERSION}/+esm`;

// The three sizes a reader can choose (see local-models.js for what each field means).
export const LOCAL_TIERS = LOCAL_MODELS;
// The small tier under its older names (the default, and what older code and tests refer to).
export const LOCAL_MODEL_ID = LOCAL_TIERS.small.model;
export const LOCAL_MODEL_ID_COMPAT = LOCAL_TIERS.small.compat;
export const LOCAL_MODEL_SIZE_HINT = LOCAL_TIERS.small.size;
// Cache that WebLLM keeps its compiled model code in. A stale copy (left by an
// older WebLLM version) is one known cause of load failures; cleared on retry.
export const WEBLLM_WASM_CACHE = 'webllm/wasm';

export const MAX_ANSWER_TOKENS = 600;
