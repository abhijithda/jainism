/** @jest-environment jsdom */
import { prefersReducedMotion, scrollBehavior, REDUCED_MOTION_QUERY } from './motion.js';

afterEach(() => { delete window.matchMedia; });

describe('prefersReducedMotion / scrollBehavior', () => {
    test('asks for the reduce-motion media query', () => {
        window.matchMedia = jest.fn(() => ({ matches: false }));
        prefersReducedMotion();
        expect(window.matchMedia).toHaveBeenCalledWith(REDUCED_MOTION_QUERY);
        expect(REDUCED_MOTION_QUERY).toBe('(prefers-reduced-motion: reduce)');
    });

    test('smooth scrolling normally, an instant jump when motion is reduced', () => {
        window.matchMedia = jest.fn(() => ({ matches: false }));
        expect(prefersReducedMotion()).toBe(false);
        expect(scrollBehavior()).toBe('smooth');
        window.matchMedia = jest.fn(() => ({ matches: true }));
        expect(prefersReducedMotion()).toBe(true);
        expect(scrollBehavior()).toBe('auto');
    });

    test('without matchMedia (or if it throws) motion is allowed', () => {
        expect(scrollBehavior()).toBe('smooth');
        window.matchMedia = () => { throw new Error('nope'); };
        expect(scrollBehavior()).toBe('smooth');
    });
});
