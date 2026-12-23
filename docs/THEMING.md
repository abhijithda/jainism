# Theming: colour tokens, dark mode, reduced motion

## Where colours live

Every colour the screen stylesheets use is a CSS custom property in `src/core/tokens.css`
(`--surface`, `--ink`, `--accent`, `--paper`, ...). Stylesheets write `var(--ink)`, never `#222`.
The light values are exactly what the app looked like before tokens existed.

Groups: page and surfaces, ink (text), lines, accent (green), solid (inverse buttons), link and info (blue),
warn, danger, mark (highlights), card types (question, answer, images, shloka, mantra), paper (the warm
book-page palette and the desk behind it), brand.

Colours that stay literal on purpose are listed, with the file, in `src/core/tokens.test.js`
(widgets that are dark in both themes, such as the video modal and the keyboard-help chips; the QR tile
stays white so codes keep scanning). Anything else that appears in a stylesheet fails that test.

## Light, Dark, Auto

- **Settings > Theme** (header Settings and the Home page): Auto, Light, Dark. Saved on this device only
  (`theme` in the `settings` object); it is not one of the synced preferences.
- **Auto** sets no attribute, so the CSS follows `prefers-color-scheme`, live.
  **Light** and **Dark** set `<html data-theme="light|dark">`, which wins over the device.
- **Keyboard:** `T` `T` then `A` (Auto), `D` (Dark) or `L` (Light). It presses the real Theme picker, so it saves and applies the same way as Settings. The table is `src/core/shortcuts.js`.
- `src/core/theme.js` applies it and keeps the `theme-color` meta (browser bar) in step.
  A short inline script in `index.html` applies a saved Light/Dark before the first paint, so there is no white flash.

## Print is always light

The dark values sit inside `@media screen` in `tokens.css`, so printing and "Save as PDF" never see them,
whatever the theme. The printed book looks the same for everyone. `test/e2e/core/theme.test.js` checks this.

## Adding or changing a colour

1. Add the token to **both** the light `:root` block and the dark block, and to the second dark block
   (`tokens.test.js` fails if the two dark blocks differ or a token is missing from one theme).
2. Use `var(--name)` in the stylesheet.
3. If it is text on a background, add the pair to `PAIRS` in `tokens.test.js` (WCAG AA, 4.5:1, both themes).

## Reduced motion

`src/core/motion.css` is one global rule for `prefers-reduced-motion: reduce`: transitions and animations are switched
off (`none`) and CSS smooth scrolling is off. Off, not "shortened to 0.01 ms" (the common recipe): the default
`transition-property` is `all`, so a 0.01 ms duration on every element turns every style change into a transition, the
computed style and layout lag one frame behind each class change, and code that measures right after a change (the book
measuring its page area after a side panel opens) reads the old size. Nothing in the app waits for `transitionend` or
`animationend`, so nothing needs those events. The jump highlight (landing on a referenced block) becomes a plain
highlight held for the same moment.
Scrolling that JavaScript starts uses `scrollBehavior()` from `src/core/motion.js` ('auto' when motion is reduced).
