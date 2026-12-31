# Architecture

## Logic lives in view models; components render

- Call logic lives in `src/state/`. A component that derives call state is
  misplaced logic.
- New state is a `create<Thing>$(scope, …)` factory returning an interface of
  named behaviors plus callbacks — `createCallViewModel$`,
  `createCallNotificationLifecycle$`, the SDK's `createLocalMembership$`. Prefer
  it to a class for anything new, including something that owns a resource.
- Inside the factory, mutable state is a local `BehaviorSubject` exposed through
  `scope.behavior(…)`, a resource is released in `scope.onEnd`, and the returned
  object comes before the helpers it calls, which are `function` declarations
  beneath it.
- Older resource owners are classes taking the scope in their constructor —
  `MediaDevices`, `MuteStates`, `TileStore`, `Publisher`, `Connection`. Convert
  one only when that is the task, never in passing.
- A factory's required parameters are what the thing is made of: no sensible
  default. Several of them go in a props interface, so each can carry a doc
  comment. Its trailing `options` bag is how the host wants it to behave: every
  field optional, each defaulting to standalone behaviour, so `{}` works. A
  value with no default is never an option; a test seam is never an option
  either — mock the dependency it comes from. See `createCallViewModel$`, with
  `CallViewModelProps` and `CallViewModelOptions`.
- A sub view model built from the call's may take the whole `CallViewModel`.
  Type that parameter as `Pick<CallViewModel, "foo$" | "setFoo">` rather than
  spreading the fields over several parameters: the caller passes `vm`, a test
  passes only what is read. See `createLowBandwidthIndicatorViewModel`.
- `foo$` is an observable. `Behavior<T>`, an observable with a current value, is
  the default for anything a view reads.

## The view model / view contract

- Components take `vm: ViewModel<Snapshot>` and read state through `useBehavior`.
  See `CallFooter`, `InCallView`, `LobbyView`.
- A snapshot is `Actions & State`; every field becomes a `foo$` behavior, and none
  is optional.
- An unavailable action is `undefined`, not a separate `canDoThing` flag — the
  presence of the callback drives the rendering.
- Subscribe in an effect only to drive a side effect off an event stream, as
  `ReactionAudioRenderer` does; never to read state a behavior already holds.

## Scopes own lifetimes

- `ObservableScope` bounds every subscription a view model creates.
- Reference only the scope defined in the same function; one captured from an
  enclosing scope outlives its owner, and `no-observablescope-leak` rejects it.

## Nothing reads the page

Element Call can be mounted several times inside a host's React tree, so it owns
neither window, URL, document nor router. Each seam defaults to the old standalone
and widget behaviour.

| Never                                         | Use                                                         |
| --------------------------------------------- | ----------------------------------------------------------- |
| the `widget` global                           | `useHostBridge()` — `src/HostBridge.ts`                     |
| `getUrlParams()`, `window.location`           | `useUrlParams()`                                            |
| `useNavigate("/")`, `<Link to="/">`           | `useLeaveToHome()`, `LeaveToHomeLink`                       |
| `document.body`                               | `useRootElement()`                                          |
| `window.innerWidth/Height`, `useMediaQuery`   | `useRootSizeMatches()` in views, `viewSize$` in view models |
| global `ResizeObserver`, `window` `resize`    | `useMeasure()`, or `useHostWindow()` for the window itself  |
| global `i18next`                              | the instance in `src/utils/i18n.ts`                         |
| config or analytics reading their environment | `Config.initWith()`, `PosthogAnalytics.configure()`         |

- View models take values as options, never `getUrlParams()`
  (`callViewModelOptionsFromParams`, `CallViewModelOptions.hostBridge`).
- The host bridge is the only channel to the host: `createWidgetHostBridge(widget)`,
  `nullHostBridge` standalone, `useComponentHostBridge`. State a capability
  (`supportsReactions`, `supportsProfileChanges`); never infer it from being a
  widget.
- Shortcuts and portals attach to the root element, so two instances don't fight.
- Known debt, not precedent: `Grid` sizes against the host window's height, not
  the root element's; `ErrorView`'s reload and `getAbsoluteRoomUrl` use
  `window.location`; recaptcha appends to `document.body` on the standalone
  login path.

## Context differences are options, not checks

- Named options with per-intent defaults (`configurationForIntent`), never a
  runtime check for who is hosting.
- `controlledAudioDevices`, not the platform, is what makes `MediaDevices` pick
  `AndroidControlledAudioOutput` / `IOSControlledAudioOutput` over the web
  `AudioOutput`. Intent presets set it on non-desktop; standalone leaves it off.
- URL params are a published contract: change one, update `docs/url_params.md`.

## Element Call on the SDK

`sdk/` is `@element-hq/matrixrtc-sdk`; its design is
[`sdk/SdkArchitecture.md`](../../sdk/SdkArchitecture.md). Read it before touching
`sdk/`.

- MatrixRTC and media logic lives in `sdk/`; UI, configuration, settings and host
  concerns stay in `src/`. The dependency points Element Call → SDK, never back:
  `element-call/sdk-import-boundary` rejects `src/`, React, i18n or Compound
  under `sdk/`.
- The SDK assumes no host — no widget, URL params or config file. It is designed for any
  matrix rtc application/type. What only makes sense for a call stays in `CallViewModel`;
  the SDK doc lists it under [Call-specific things kept out of the client](../../sdk/SdkArchitecture.md#call-specific-things-kept-out-of-the-client).
- Element Call imports the SDK from `@element-hq/matrixrtc-sdk` only — never a
  path into `sdk/src/`, never a copy of what the SDK already does. Missing
  something? Extend the SDK's API.
- Every `api.ts` is a contract: `sdk/src/api.ts`, `sdk/src/media-api.ts`, the
  internal `sdk/src/media-backend/api.ts` and `component/api.ts`. A PR that
  changes one lists the change in its body.
- SDK and Element Call changes go in separate commits.

## Build targets

Code that builds in only one is a bug.

- `build:full` — standalone app, also widget mode.
- `build:embedded` — `@element-hq/element-call-embedded`.
- `build:sdk` — `@element-hq/matrixrtc-sdk`, sources in `sdk/`, entry `sdk/index.ts`.
  Packaged exactly like the component (own pnpm project, run pnpm from the repo
  root, types from `sdk/tsconfig.build.json`, externals checked by
  `pnpm lint:externals`). Minified by default (`build:sdk:production`),
  unminified with `build:sdk:development`; source maps in both.
- `build:widget-rtc-sdk` — a single bundle for widget pages that wraps the
  `sdk/` package and the widget API, nothing of `src/`; entry
  `widget-rtc-sdk/main.ts`. CI builds it as the `widget-rtc-sdk` package
  (`build:widget-rtc-sdk:production` / `:development`) and deploys it as the
  `pr<N>-widget-rtc-sdk` Netlify preview.
- `build:component` — `@element-hq/element-call-component`, sources in `component/`
  (its own pnpm project; run pnpm from the repo root). Host API is in the README;
  `pnpm lint:externals` rejects an import of a `react` / `react-dom` /
  `matrix-js-sdk` / `@vector-im/compound-web` /
  `@vector-im/compound-design-tokens` subpath the externals list omits.
  `livekit-client` is bundled on purpose: no host imports it, and the pinned
  version travels with the component.
  Compound's stylesheets are loaded by `src/index.css` for the page and by the
  host for the component, never by `src/base.css`. Two entry
  points: `index.tsx` (the component) and `api.ts` (types, enums and
  `configurationForIntent`, for a host that must not load the component). `api.ts`
  may only reach types and constants — `src/UrlConfiguration.ts`, not `UrlParams`.
  CI builds it into Element Web (`build-element-web.yaml`) and deploys that as
  the `element-web` / `pr<N>-element-web` Netlify preview. That workflow's `env`
  names an Element Web branch (`ELEMENT_WEB_BRANCH`) and pins a commit on it
  (`ELEMENT_WEB_SHA`); Renovate bumps the commit to the branch's head daily.
  matrix-js-sdk is the commit Element Web's lockfile resolves at that commit. A
  change that needs unmerged Element Web work points `ELEMENT_WEB_BRANCH` at that
  work's element-hq/element-web branch; once the branch is deleted the build
  fails, and `ELEMENT_WEB_BRANCH` goes back to `develop` by hand.
