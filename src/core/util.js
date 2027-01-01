// core/util.js — Tiny pure helpers that more than one module needs (kept in one place so they can't drift apart).

/** True for a plain {…} object: not null, not an array. */
export const isPlainObject = v => !!v && typeof v === 'object' && !Array.isArray(v);

/** Trimmed, lower-cased text, for comparing words regardless of case and stray spaces. */
export const lowerTrim = s => String(s).trim().toLowerCase();
