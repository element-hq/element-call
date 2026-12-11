# Component CSS in a host page

As a widget or standalone app, Element Call owns its document and loads
`src/index.css` unchanged. As a [React component](../README.md#element-call-as-a-component)
it shares the host's document and the host's copy of Compound, so its
stylesheet must not touch the host, and the host's must not break Element Call.

![Element Call component CSS in Element Web](component_css_host_setup.svg)

## How it works

- **Stylesheets.** The component ships `src/base.css` (not `index.css`) plus
  the CSS modules as one `style.css`. Nothing rewrites selectors at build time,
  so every build gets the same CSS; it is written to stay inside Element Call:
  - CSS modules are confined by their own class names. Where one depends on a
    global class, such as a `cpd-theme-*` class, it names Element Call's
    elements too, since the host's page carries those classes as well.
  - `src/base.css` names Element Call's elements where a page would name the
    document. The custom properties go on `:where([data-element-call-css])`,
    which matches both the root and the portal container, instead of `:root`;
    the root's own defaults on `:where([data-element-call-css="root"])`
    instead of `html`; and every element default takes
    `:where([data-element-call-css])` as a prefix.

  `:where()` adds no specificity, so each rule weighs what it would unscoped.
  `src/base.css.test.ts` checks the sources against all of this, and
  `scripts/check-component-bundle.mjs` fails `pnpm build:component` if a rule
  in the built stylesheet can match outside Element Call, or match through a
  global class above it. Both use `component/build/cssConfinement.ts`.

- **Runtime.** `useTheme` sets `data-element-call-css="root"`, `data-platform`
  and the `cpd-theme-*` class on the root element (`src/RootElementContext.ts`).
  The theme and platform also go on the portal container.
- **Portal container.** `component/CallPortalRoot.tsx` creates
  `div[data-element-call-css]` in the host's `portalRoot`. Compound floats
  tooltips and menus into it, so they get Element Call's styles too. Modals
  portal into the root itself. It is not a box the call is laid out in, so
  what is about that box — the query container, the background — names
  `[data-element-call-css="root"]` alone.
- **Containment.** `component/ElementCall.module.css` gives the root
  `isolation: isolate` and `contain: layout paint`, so `position: fixed` modals
  centre on the call, not the host window.

## What the host does

1. Provides Compound's design tokens, component styles and fonts, since the
   component does not bundle them.
2. Declares Element Call's layers below Compound's, then imports
   `@element-hq/element-call-component/style.css` **unlayered**. In Element Web:

   ```css
   @layer normalize, compound-legacy, compound-tokens, compound-web, shared-components, app-web;
   ```

   For example, an `<input>` inside the call meets two rules of equal
   specificity:

   | Rule                                                                     | From           | Layer          |
   | ------------------------------------------------------------------------ | -------------- | -------------- |
   | `:where(…) :is(button, input, …) { font-size: 100%; line-height: 1.15 }` | `src/base.css` | `normalize`    |
   | `html, body, input { font: var(--cpd-font-body-md-regular) }`            | Compound       | `compound-web` |

   Without layers they tie, so the one loaded last wins: Element Call's
   stylesheet, loaded after the host's, and the input loses Compound's line
   height. With them, `compound-web` beats `normalize` whatever the load order,
   and a rule in one of Element Call's CSS modules, being unlayered, would beat
   both.

3. Passes `portalRoot`: the page body, or the Picture-in-Picture window's body
   while the call is shown there, or `null` while that window is not ready.

## Rules for Element Call code

- Style `[data-element-call-css]`, never `body` or `:root` directly, and
  `[data-element-call-css="root"]` only for the call's box; see
  [code style](./agents/code-style.md#css).
- Use container queries (`@container element-call`) and `cqw`/`cqh`, not
  `@media` or `vw`/`vh`.
- Nothing in `base.css` may depend on its order relative to the CSS modules:
  the app and the component build put it in different places.
- `pnpm dev:component` serves the same stylesheet a host gets, so the test host
  shows whether the host's page is left alone.
