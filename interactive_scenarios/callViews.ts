/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MediaBackendFactory } from "@element-hq/matrixrtc-sdk";
import { type FC } from "react";

import { type CallMatrixBackend } from "../src/CallMatrixBackend";
import { CallView as ElementCallCallView } from "../src/room/CallView";
import { type UrlParams } from "../src/UrlParams";

/**
 * What a call view has to accept to be played in a scenario: the props of the
 * stock `src/room/CallView.tsx`, with the testing-only `mediaBackend`.
 */
export interface CallViewProps {
  backend: CallMatrixBackend;
  mediaBackend?: MediaBackendFactory;
  isPasswordlessUser: boolean;
  confineToRoom: boolean;
  preload: UrlParams["preload"];
  skipLobby: UrlParams["skipLobby"];
}

export interface CallViewEntry {
  id: string;
  name: string;
  description: string;
  CallView: FC<CallViewProps>;
}

/**
 * The call views a scenario can be played on. A call app built with
 * `call_app_constructor` is added with one import and one entry:
 *
 *   import { CallView as MyApp } from "../src/call_app_constructor/myApp/CallView";
 *   { id: "my-app", name: "My app", description: "…", CallView: MyApp },
 */
export const callViews: CallViewEntry[] = [
  {
    id: "element-call",
    name: "Element Call",
    description: "The stock call view, src/room/CallView.tsx.",
    CallView: ElementCallCallView,
  },
];
