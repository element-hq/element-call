# Code style

_Clean Code_ (Robert C. Martin): small functions, intention-revealing names, low
noise.

## Reuse before you build

Look before you write, in this order:

1. **Compound Web** — `@vector-im/compound-web` for buttons, tooltips, alerts,
   dialogs, menus, form controls, avatars; icons in
   `@vector-im/compound-design-tokens/assets/web/icons`.
2. **This repo** — `src/button/`, `src/components/`, `src/input/`, `src/form/`,
   `src/tabs/`, and `Modal`, `Avatar`, `Toast`, `Slider`, `ErrorView`,
   `FullScreenView` at the root of `src/`.
3. **The nearest existing feature** — grep for the same shape first. A hook is
   often what you want to extract, not a component.

If nothing fits, name the new shared component in the PR body and say what you
rejected and why — never add one silently. Extend or parameterise before forking,
and extract shared logic into a hook both callers use before copying it; if you
copy, the PR says so.

The same holds for tools and patterns: solve a problem the way the codebase
already solves it. A new library or pattern is a decision the PR body names, not a
side effect.

## Pick the primitive the job needs

- Call state lives in a view model; `useState` holds only what the view alone
  cares about — an open menu, a hover.
- A prop by default. Context is for what a whole mounted instance shares — the
  host bridge, the root element, URL params — not for skipping a level of props.
- A `Behavior` for anything with a current value, a plain observable for events.

## Ordering

- **Newspaper order.** Headline first, detail down. A file opens with what it
  exists to provide.
- **Stepdown rule.** Caller above callee. A helper used by one function sits
  beneath it, which needs a `function` declaration, not a `const` arrow. Existing
  arrow components above their callers are not a pattern to extend — nor to churn.
- **Suites.** Test cases first, helpers below. Older suites invert this; follow the
  rule in new ones, don't reorder old ones.
- **Names.** What a thing means, not what it is made of: `naturalLayout$`, not
  `computedLayout$`. A method that starts something running for its scope's
  lifetime says so: `startReceivePolicyObserver()`, not `applyReceivePolicy()`.
- **A change re-checks what it touches.** When a change alters what a name holds
  or what a doc describes, read it again as if new; if it no longer fits,
  rename or rewrite it. Never graft a clause onto the old sentence, nor keep a
  name that has become false: a `VIDEO_OFF` that still holds screen shares is
  `CAMERAS_UNSUBSCRIBED`.

## Comments

No comment is the default. One earns its place by giving a reason the code
cannot: a platform quirk, an outside constraint, a trap that looks like a
simplification.

- Say the reason, then stop. Test each sentence: does the reason still stand
  without it? If so, cut it. Most reasons fit on a line, so a long comment is
  worth a second look — it is usually carrying something that isn't one.
- Write about the line the comment sits on, in terms of what the code does
  there — leave layout to the stylesheet and measurements to the design.
- Name the condition ("where the platform can't route audio"), not the browser
  or the spec entry.
- Put history — what was tried, removed or rejected, the dev journal — in the
  commit or the PR description.
- In tests, comment only structure that looks wrong but isn't: batching, timers,
  why this scroll position.

Before keeping one: would it still be true after a CSS change or a refactor of
its caller? If not, cut it.

## Doc comments

A doc comment says what the caller gets, not how. Write it as _On Writing Well_
(William Zinsser) asks: short, plain sentences, one fact each.

- A boolean or an enum lists what each value does:

  ```ts
  /**
   * Which remote video this connection receives, read at connect and followed
   * for its lifetime:
   * - true: every remote video, in full.
   * - false: no remote camera; screen shares at their lowest layer.
   * Audio is always received.
   */
  ```

- The subject comes first and stays the subject. Don't split a phrase around a
  clause: "subscribed or not, and every screen share at the quality, that
  `receiveVideo$` asks for".
- A reason the code cannot give follows the rules for comments above, in a
  sentence of its own after the what.

## TypeScript, React and RxJS idiom win on a clash

- Hooks stay unconditional at the top of a component.
- `useCallback` / `useMemo` dependency arrays sometimes force inlining.
- An RxJS pipeline stays one expression. Name the behavior, not each operator.
- Listen to an emitter with `fromEvent` piped through `scope.bind()`, not paired
  `on` / `off` calls with an `onEnd` cleanup. Several triggers for one reaction
  are one `merge`. Existing `on` / `off` pairs are not a pattern to extend.
- A long factory is fine when it reads as a list of named behaviors.
  `CallViewModel.ts` is long because the domain is.
- Marble test tables are dense on purpose.

## Enforced by lint

- Copyright header on every file: `Copyright <current year> Element Creations Ltd.`
  plus the AGPL / commercial SPDX line.
- `logger` from `matrix-js-sdk/lib/logger`, never `console`, and no top-level
  `logger.getChild()`. The `console` ban is only enforced under `src/*/**`.
- No floating or misused promises; async functions typed `Promise<T>`.
- Inline type imports (`import { type Foo }`), so matrix-js-sdk stays lazily
  loadable.
- Deep-import `matrix-js-sdk/lib/<module>` as the codebase does. Banned is the bare
  `matrix-js-sdk/lib`, `lib/index` and anything under `src/`.

## CSS

- Compound components and `--cpd-*` tokens in CSS modules. A hardcoded colour or px
  spacing is a design question, not a licence to inline a hex.
- Size against the root, not the window: `@container element-call (…)` and
  `cqw` / `cqh`, never `@media (width)` / `(height)` or `vw` / `vh`. That holds
  for the root itself too: its own `::before` can query it (see the gradient in
  `src/base.css`). Media queries stay correct only in standalone-only views —
  home, login.
- Style `[data-element-call-css]`, never `body` or `:root`. Nothing rewrites
  selectors at build time, so a rule without a module class reaches the host's
  page: in `src/base.css` it takes `:where([data-element-call-css])` as a
  prefix. That matches the root and the portal container menus and tooltips
  float into; name `[data-element-call-css="root"]` alone only for what is
  about the call's box — the query container, the background. The portal
  container's value, "portal", is only a label for tests and the DOM; never
  select it.
  Two checks catch one that does not: `src/base.css.test.ts` reads the source,
  and `pnpm build:component` (run on every PR) fails if a selector in the built
  stylesheet can match outside Element Call — say a bare `h2`, a sibling of the
  root, or `.cpd-theme-dark h3` — or match through a global class above it, like
  `.cpd-theme-dark ._buttons_…` (`scripts/check-component-bundle.mjs`).

## Strings and a11y

- Strings through `t()`: add the key, run `pnpm i18n`, fill `locales/en/app.json`.
  Other locales come from Localazy; never hand-edit them.
- `t` from `useTranslation()`, or `src/utils/i18n.ts` outside React. Never the
  `i18next` global — several instances share a page.
- Accessible names on controls, `aria-pressed` on toggles, keyboard reachability.
  `jsx-a11y` rules are errors; `vitest-axe` is available.
