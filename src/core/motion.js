// core/motion.js — One place that answers "should this animate?".
//
// The CSS side lives in motion.css (a global prefers-reduced-motion rule). This file is for the few
// movements that JavaScript starts itself (scrolling to a block, going back), which CSS can't switch off
// once `behavior: 'smooth'` has been passed. Nothing here is saved: it follows the device setting.

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** True when the device asks for less motion. False where matchMedia is missing (old browsers, tests). */
export function prefersReducedMotion() {
    try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            && window.matchMedia(REDUCED_MOTION_QUERY).matches;
    } catch (_) {
        return false;
    }
}

/** The `behavior` to pass to scrollIntoView / scrollTo: 'smooth', or 'auto' (an instant jump) when motion is reduced. */
export function scrollBehavior() {
    return prefersReducedMotion() ? 'auto' : 'smooth';
}

// No manual CommonJS shim: babel's ESM-to-CJS transform already makes every named export work in Jest.
