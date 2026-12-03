# Component CSS in a host page

As a widget or standalone app, Element Call owns its document and loads
`src/index.css` unchanged. As a [React component](../README.md#element-call-as-a-component)
it shares the host's document and the host's copy of Compound, so its
stylesheet must not touch the host, and the host's must not break Element Call.

![Element Call component CSS in Element Web](component_css_host_setup.svg)

## How it works

- **Build.** The component ships `src/base.css` (not `index.css`) plus the CSS
  modules as one `style.css`. `component/build/scopeStylesToRoot.ts` rewrites
  every selector:
  - `html` and `body` become `[data-element-call-root]`.
  - `:root` becomes the root or `[data-element-call-portal]`.
  - Everything else gets `:where(root, root *, portal, portal *)`.

  `:where()` adds no specificity. In CSS modules only selectors without any
  class are scoped, since a module class already confines a rule.

- **Runtime.** `useTheme` sets `data-element-call-root`, `data-platform` and the
  `cpd-theme-*` class on the root element (`src/RootElementContext.ts`). The
  theme and platform also go on the portal container.
- **Portal container.** `component/CallPortalRoot.tsx` creates
  `div[data-element-call-portal]` in the host's `portalRoot`. Compound floats
  tooltips and menus into it, so they get Element Call's styles too. Modals
  portal into the root itself.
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


   For example, a Compound `<Button>` inside the call, such as the lobby's join
   button, meets two rules of equal specificity:

   | Rule                                                       | From                  | Layer          |
   | ---------------------------------------------------------- | --------------------- | -------------- |
   | `[type="button"]:where(…) { -webkit-appearance: button }`  | normalize.css, scoped | `normalize`    |
   | `._button_… { appearance: none; font: var(--cpd-font-…) }` | Compound              | `compound-web` |

   Without layers they tie, so the one loaded last wins: Element Call's
   stylesheet, loaded after the host's, and the button looks native (no styling). With
   them, `compound-web` beats `normalize` whatever the load order, and a rule
   in one of Element Call's CSS modules, being unlayered, would beat both.

3. Passes `portalRoot`: the page body, or the Picture-in-Picture window's body
   while the call is shown there, or `null` while that window is not ready.

## Rules for Element Call code

- Style `[data-element-call-root]`, never `body` or `:root` directly; see
  [code style](./agents/code-style.md#css).
- Use container queries (`@container element-call`) and `cqw`/`cqh`, not
  `@media` or `vw`/`vh`.
- Nothing in `base.css` may depend on its order relative to the CSS modules:
  the app and the component build put it in different places.
- `pnpm dev:component` applies the same scoping, so the test host shows what a
  real host gets.
