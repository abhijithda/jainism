#!/usr/bin/env node
// check-webllm.js — Keeps src/ai/local-models.js honest against WebLLM's own model list.
//
//   node scripts/check-webllm.js --check
//       Every model id in local-models.js (current and `previous`, both builds) must exist in the model list of the
//       WebLLM version the page loads (WEBLLM_VERSION). Exit 1 and say which ids are missing when not.
//
//   node scripts/check-webllm.js --latest [--write] [--report FILE]
//       Finds the newest WebLLM release that is at least 14 days old (a brand-new release can carry a mistake or worse
//       before anyone notices) and newer than the pinned one. If every id still exists in its list, --write changes
//       ONLY the WEBLLM_VERSION line. The models themselves are never swapped by this script: whether a newer model
//       answers well from the book is a judgement (some families start with visible "thinking"), so new model ids
//       are only listed in the report. Exit 0 = nothing to do or bumped; exit 2 = an id is gone from the newer list
//       (a person has to choose); exit 1 = something broke.
//
// WebLLM is installed from npm into a temporary folder (--ignore-scripts) and its model list is read in Node.
// The weekly workflow runs this in a job that has no write access (.github/workflows/webllm-check.yml).
// When run in GitHub Actions it also writes `changed`, `version` and `blocked` to $GITHUB_OUTPUT.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const MODELS_FILE = path.join(ROOT, 'src', 'ai', 'local-models.js');
const MIN_AGE_DAYS = 14;

// ── Pure helpers (unit-tested) ───────────────────────────────────────────

/** '0.2.79' -> [0, 2, 79]; null for anything that is not a plain release (pre-releases such as 0.2.80-rc.1 are skipped). */
function parseVersion(v) {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v));
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareVersions(a, b) {
    const x = parseVersion(a), y = parseVersion(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
}

/**
 * The newest plain release that is newer than `current` and was published at least `minAgeDays` ago.
 * @param {Object<string,string>} times  npm's `time` map: version -> ISO date
 * @returns {string|null}
 */
function pickVersion(times, current, now = Date.now(), minAgeDays = MIN_AGE_DAYS) {
    const cutoff = now - minAgeDays * 24 * 60 * 60 * 1000;
    return Object.entries(times)
        .filter(([v, at]) => parseVersion(v) && compareVersions(v, current) > 0 && Date.parse(at) <= cutoff)
        .map(([v]) => v)
        .sort(compareVersions)
        .pop() || null;
}

/** Every id local-models.js uses: [{ id, where }]. */
function idsInUse(models) {
    const out = [];
    for (const [tierId, t] of Object.entries(models)) {
        out.push({ id: t.model, where: `${tierId} (model)` }, { id: t.compat, where: `${tierId} (compat)` });
        (t.previous || []).forEach((p, i) => out.push({ id: p.model, where: `${tierId} previous[${i}] (model)` }, { id: p.compat, where: `${tierId} previous[${i}] (compat)` }));
    }
    return out;
}

function missingIds(models, available) {
    const have = new Set(available);
    return idsInUse(models).filter(({ id }) => !have.has(id));
}

/** Changes the WEBLLM_VERSION line and nothing else. Throws when the line is not there exactly once. */
function rewriteVersion(source, version) {
    const re = /^(export const WEBLLM_VERSION = ')\d+\.\d+\.\d+(';)$/m;
    if (!re.test(source) || (source.match(/export const WEBLLM_VERSION =/g) || []).length !== 1) throw new Error('WEBLLM_VERSION line not found exactly once in local-models.js');
    return source.replace(re, `$1${version}$2`);
}

const SKIP_NEW = /embed|snowflake|vision|coder|math|jpn|base|reasoning|-1k$/i;
/** Chat models that the newer list has and the older one lacked (f16 builds only), for the report. */
function newModelIds(oldList, newList) {
    const had = new Set(oldList);
    return newList.filter(id => !had.has(id) && /-q4f16_1-MLC$/.test(id) && !SKIP_NEW.test(id)).sort();
}

function report({ pinned, version, models, available, previousList, missing }) {
    const lines = [`# WebLLM ${pinned} → ${version}`, ''];
    if (missing.length) {
        lines.push(`**Not bumped.** These ids are in \`src/ai/local-models.js\` but are not in WebLLM ${version}'s model list, so a person has to choose:`, '',
            ...missing.map(m => `- \`${m.id}\` — ${m.where}`), '',
            'Either keep the pinned version, or move the size to a model that exists in the newer list (see "newer models" below) and list the old build under `previous` only if it still exists there.', '');
    } else {
        lines.push(`Only the \`WEBLLM_VERSION\` line changes. All ${idsInUse(models).length} model ids in \`local-models.js\` (current and previous, normal and compatibility builds) exist in WebLLM ${version}'s list.`, '',
            '**Before merging:** open the site from this branch, switch to Local, load one size, and ask a question (a new WebLLM can change WebGPU behaviour, and the f16 shader problem is GPU-specific).', '');
    }
    const fresh = newModelIds(previousList, available);
    lines.push('## Newer models in this release (information only, nothing was changed)', '');
    lines.push(fresh.length ? fresh.map(id => `- \`${id}\``).join('\n') : '_None that look like chat models._', '',
        'To use one: follow the steps at the top of `src/ai/local-models.js` (move the current ids to `previous`, put the new ids in, update `size` and `gpu`), then try real questions first.');
    return lines.join('\n') + '\n';
}

// ── npm and the library ──────────────────────────────────────────────────

function npm(args, opts = {}) {
    return execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { encoding: 'utf8', ...opts });
}

async function listModels(version) {
    const dir = path.join(os.tmpdir(), `webllm-${version}`);
    if (!fs.existsSync(path.join(dir, 'node_modules', '@mlc-ai', 'web-llm', 'package.json'))) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
        npm(['install', `@mlc-ai/web-llm@${version}`, '--ignore-scripts', '--no-audit', '--no-fund', '--prefix', dir], { stdio: 'inherit' });
    }
    const entry = createRequire(path.join(dir, 'x.js')).resolve('@mlc-ai/web-llm');
    const lib = await import(pathToFileURL(entry).href);
    const list = (lib.prebuiltAppConfig || lib.default?.prebuiltAppConfig)?.model_list;
    if (!Array.isArray(list) || !list.length) throw new Error(`WebLLM ${version} has no model_list: its layout may have changed`);
    return list.map(m => m.model_id);
}

async function loadModels() {
    return import(pathToFileURL(MODELS_FILE).href);
}

function setOutput(name, value) {
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

// ── Commands ─────────────────────────────────────────────────────────────

async function check() {
    const { WEBLLM_VERSION, LOCAL_MODELS } = await loadModels();
    const missing = missingIds(LOCAL_MODELS, await listModels(WEBLLM_VERSION));
    if (missing.length) {
        console.error(`These ids are not in WebLLM ${WEBLLM_VERSION}'s model list:\n` + missing.map(m => `  ${m.id}  (${m.where})`).join('\n'));
        return 1;
    }
    console.log(`OK: all ${idsInUse(LOCAL_MODELS).length} model ids exist in WebLLM ${WEBLLM_VERSION}.`);
    return 0;
}

async function latest({ write, reportPath }) {
    const { WEBLLM_VERSION: pinned, LOCAL_MODELS } = await loadModels();
    const times = JSON.parse(npm(['view', '@mlc-ai/web-llm', 'time', '--json']));
    const version = pickVersion(times, pinned);
    if (!version) {
        console.log(`WebLLM ${pinned} is the newest release that is at least ${MIN_AGE_DAYS} days old. Nothing to do.`);
        setOutput('changed', 'false'); setOutput('blocked', 'false');
        return 0;
    }
    const [available, previousList] = [await listModels(version), await listModels(pinned)];
    const missing = missingIds(LOCAL_MODELS, available);
    const text = report({ pinned, version, models: LOCAL_MODELS, available, previousList, missing });
    if (reportPath) fs.writeFileSync(reportPath, text);
    console.log(text);
    setOutput('version', version);
    if (missing.length) {
        setOutput('changed', 'false'); setOutput('blocked', 'true');
        return 2;
    }
    if (write) fs.writeFileSync(MODELS_FILE, rewriteVersion(fs.readFileSync(MODELS_FILE, 'utf8'), version));
    setOutput('changed', write ? 'true' : 'false'); setOutput('blocked', 'false');
    return 0;
}

async function main() {
    const argv = process.argv.slice(2);
    const flag = n => argv.includes(n);
    const value = n => (argv.indexOf(n) >= 0 ? argv[argv.indexOf(n) + 1] : null);
    if (flag('--check')) return check();
    if (flag('--latest')) return latest({ write: flag('--write'), reportPath: value('--report') });
    console.error('Use --check, or --latest [--write] [--report FILE]. See the top of this file.');
    return 1;
}

module.exports = { parseVersion, compareVersions, pickVersion, idsInUse, missingIds, rewriteVersion, newModelIds, report };

if (require.main === module) {
    main().then(code => process.exit(code), err => { console.error(err); process.exit(1); });
}
