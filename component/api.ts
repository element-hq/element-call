/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * EXPERIMENTAL
 *
 * What a host needs in order to talk about Element Call, without Element Call:
 * the component's props and the types they are made of, the handle and the
 * host bridge, the intents a call can be started with and the configuration
 * each implies.
 *
 * This is an entry point of its own, `@element-hq/element-call-component/api`,
 * so that a host can import it on a path that must stay light — a call model
 * that needs `BackgroundStyle.Solid` as a value, say — and load the component
 * itself, and everything it brings, only when a call is shown. The main entry
 * point re-exports all of it, so a host that does not care may import
 * everything from there.
 *
 * Nothing in here may reach anything that is not a type or a constant: the
 * point of this module is what it does not import.
 */

import type { Room } from "matrix-js-sdk";
import type { Ref } from "react";

import type { SuppliedClient } from "../src/ClientContext";
import {
  BackgroundStyle,
  configurationForIntent,
  HeaderStyle,
  type UrlConfiguration,
  UserIntent,
} from "../src/UrlConfiguration";
import type { UrlProperties } from "../src/UrlParams";
import type { HostClientPart } from "./componentLocalJsClient";
import type { ElementCallHandle, ElementCallHostBridge } from "./host";

// How the host and Element Call talk to each other, and what they say
export type { ElementCallHandle, ElementCallHostBridge } from "./host";
export type { DeviceMuteRequest, DeviceMuteState } from "../src/HostBridge";
export type { JoinCallData } from "../src/widget";
// The deployment-wide configuration, as distinct from ElementCallConfiguration
// below, which is per call
export type { ConfigOptions } from "../src/config/ConfigOptions";
// The values that appear in ElementCallConfiguration and in the intent, and
// what each intent means by default
export {
  BackgroundStyle,
  configurationForIntent,
  HeaderStyle,
  type UrlConfiguration,
  UserIntent,
};

/**
 * How Element Call should behave. Everything is optional; anything left out
 * takes the default that {@link ElementCallProps.intent} implies.
 *
 * This is the behaviour a widget can be configured with through its URL, plus
 * the one fact about the call a host has a say in here, the background. The
 * rest of what a widget's URL carries — who the user is, how to reach the
 * homeserver, where to report analytics, the shared secret of a room that is
 * encrypted with one — a component host supplies by other routes, or not at
 * all; and what can change while the call is running, the theme and the
 * language, is a prop of its own.
 */
export type ElementCallConfiguration = Partial<UrlConfiguration> &
  Partial<Pick<UrlProperties, "background">>;

/**
 * Everything Element Call reads of the host's room. Listed here rather than
 * taken from the call's backend, whose types a host cannot resolve.
 *
 * STOP GAP until the host passes an interface of our own instead of its `Room`.
 */
type HostRoomPart = Pick<
  Room,
  | "roomId"
  | "on"
  | "off"
  | "getMembersWithMembership"
  | "getLiveTimeline"
  | "getVersion"
  | "hasMembershipState"
  | "_unstable_getStickyEvents"
  | "name"
  | "getMxcAvatarUrl"
  | "getJoinRule"
  | "relations"
>;

export interface ElementCallProps {
  /**
   * The client to place the call with. Element Call does not authenticate
   * anyone or manage a session of its own; this one is the host's.
   *
   * Typed with the host's own js-sdk, as only what Element Call calls on it: by
   * the call's backend, and by the rest of the call through its context. A
   * js-sdk too old for Element Call fails to type-check rather than failing
   * once a call is shown.
   */
  client: HostClientPart & SuppliedClient;
  /**
   * The room to call in, from the host's client. Typed like `client`: only what
   * Element Call reads of it.
   */
  room: HostRoomPart;
  /**
   * What the user asked for — whether they started the call or joined one that
   * was already running, and whether it is a call in a group or a DM. Element
   * Call decides what each of those means: whether to show the lobby first,
   * whether to ring, and so on.
   *
   * Defaults to joining an existing group call, which is the most conservative
   * reading, but a host that knows which button the user pressed should say so.
   */
  intent?: UserIntent;
  /**
   * How Element Call should behave, overriding whatever {@link intent} implies.
   * A host that finds itself setting a lot of these probably wants a different
   * intent instead.
   *
   * Compared by value, so it is fine to write this inline; only a change to
   * what it says restarts anything.
   */
  config?: ElementCallConfiguration;
  /**
   * What Element Call tells the host while the call is running: that the user
   * has joined or hung up, that it would like to be kept on screen, and so on.
   * Without one, Element Call assumes nobody is listening.
   */
  hostBridge?: ElementCallHostBridge;
  /**
   * What the host tells Element Call: to hang up, to mute, to join. Available
   * once the component has rendered.
   */
  ref?: Ref<ElementCallHandle>;
  /**
   * The theme to show Element Call in, `light` or `dark`. Left out, Element
   * Call picks. Changes take effect at once, and cost nothing else.
   */
  theme?: string;
  /**
   * The language to show Element Call in, as a BCP 47 tag: one of the
   * `supportedLanguages` the main entry point exports, or something that falls
   * back to one (`de-AT` to `de`). Left out, the browser's language is used.
   *
   * Translations are one thing shared by every Element Call on the page, so
   * the most recently set language wins for all of them.
   */
  language?: string;
  /**
   * Where the parts of Element Call that float above it — its menus and
   * tooltips, which Compound portals out of the call — are rendered. Left out,
   * the host document's body.
   *
   * Element Call does not render them into this element directly: each mounted
   * call adds its own `div[data-element-call-portal]` here and floats into
   * that. The container carries the call's theme class, and Element Call's
   * scoped stylesheets reach it just as they reach the call's root.
   *
   * A host that moves Element Call's DOM into another document, such as a
   * Document Picture-in-Picture window, passes that document's body here so
   * that a menu opens in the window its button is in. Changes take effect at
   * once, but only a different element is a change: Element Call does not
   * notice an element it already has being moved into another document, and
   * its menus then stop closing as they should. `null` means the root is not
   * available yet, as from a callback ref that has not fired: menus and
   * tooltips wait for it rather than falling back to the body.
   *
   * Element Call also follows the size of this element's window. Pass it once
   * the DOM has moved. Until then, and for `null`, it follows the window its
   * code runs in.
   */
  portalRoot?: HTMLElement | null;
  /**
   * The ID the host's analytics know this user by. Passing it is the user's
   * consent to analytics: pass it only for a user who has agreed. Without it
   * nothing is reported, and removing it mid-call stops reporting at once.
   *
   * Reports go to the `posthog` project given to `initializeElementCall`.
   * Shared by every Element Call on the page: the most recently set ID wins.
   */
  analyticsId?: string;
}
