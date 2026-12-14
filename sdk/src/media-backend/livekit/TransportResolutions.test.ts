/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { MatrixRTCError } from "../../errors";
import { type Behavior } from "../../reactive/Behavior";
import { Epoch, ObservableScope } from "../../reactive/ObservableScope";
import { ownMemberMock } from "../../utils/test";
import {
  type ClientGetTokenParts,
  type ClientOpenIDParts,
  type ConnectionRole,
  type TransportLocator,
} from "./auth";
import { resolvedKey } from "./auth/types";
import { sfuConfig } from "./test";
import * as transportResolution from "./TransportResolution";
import {
  type ResolutionState,
  type TransportResolution,
} from "./TransportResolution";
import {
  createTransportResolutions$,
  TransportResolutions,
} from "./TransportResolutions";

const TRANSPORT_1: TransportLocator = {
  transport: {
    type: "livekit",
    livekit_service_url: "https://lk.example.org",
  },
  serverName: "example.org",
};

const TRANSPORT_2: TransportLocator = {
  transport: {
    type: "livekit",
    livekit_service_url: "https://lk.sample.com",
  },
  serverName: "sample.com",
};

const SERVICE_URL_TRANSPORT: TransportLocator = {
  transport: {
    type: "livekit",
    livekit_service_url: "https://jwt.example.org",
  },
  serverName: "example.org",
};

const URL_TRANSPORT: TransportLocator = {
  transport: { type: "livekit", url: "wss://sfu.example.org" },
  serverName: "example.org",
};

/** Names the same SFU as URL_TRANSPORT, on another homeserver. */
const URL_TRANSPORT_ELSEWHERE: TransportLocator = {
  transport: URL_TRANSPORT.transport,
  serverName: "elsewhere.org",
};

/** Names the same SFU as URL_TRANSPORT and the same service as SERVICE_URL_TRANSPORT. */
const URL_AND_SERVICE_URL_TRANSPORT: TransportLocator = {
  transport: {
    type: "livekit",
    url: "wss://sfu.example.org",
    livekit_service_url: "https://jwt.example.org",
  },
  serverName: "example.org",
};

interface FakeResolution extends TransportResolution {
  state$: BehaviorSubject<ResolutionState>;
}

const client = {} as ClientGetTokenParts & ClientOpenIDParts;
const onCsApiMissing = (): void => {};

let testScope: ObservableScope;
// Every token request made, the dropped ones included
let requests: FakeResolution[];
let dropped: FakeResolution[];

beforeEach(() => {
  testScope = new ObservableScope();
  requests = [];
  dropped = [];
  vi.spyOn(transportResolution, "createTransportResolution").mockImplementation(
    (scope, { role, locator, flow }) => {
      const request: FakeResolution = {
        role,
        locator,
        flow,
        state$: new BehaviorSubject<ResolutionState>({ state: "resolving" }),
      };
      requests.push(request);
      scope.onEnd(() => dropped.push(request));
      return request;
    },
  );
});

afterEach(() => {
  testScope.end();
  vi.restoreAllMocks();
});

describe("createTransportResolutions$", () => {
  test("Requests a token for each transport, as a publisher for the local one", () => {
    const { resolutions$ } = create(TRANSPORT_1, [TRANSPORT_2]);

    expect(requested()).toEqual([
      [
        "subscriber",
        TRANSPORT_2,
        { kind: "openID", serviceUrl: "https://lk.sample.com" },
      ],
      [
        "publisher",
        TRANSPORT_1,
        { kind: "openID", serviceUrl: "https://lk.example.org" },
      ],
    ]);
    const resolutions = resolutions$.value.value;
    expect(resolutions.getAll().map((s) => s.resolution)).toEqual(requests);
    expect(resolutions.getLocal()?.resolution).toBe(requests[1]);
  });

  test("Makes each request with the session's client, identity, room and slot", () => {
    create(TRANSPORT_1, []);

    expect(
      transportResolution.createTransportResolution,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({
        client,
        ownMembershipIdentity: ownMemberMock,
        roomId: "!room:example.org",
        slotId: "m.call#ROOM",
        onCsApiMissing,
      }),
    );
  });

  test("Shares one request between homeservers advertising the same JWT service", () => {
    const sameServiceElsewhere: TransportLocator = {
      transport: TRANSPORT_1.transport,
      serverName: "elsewhere.org",
    };
    const { resolutions$ } = create(TRANSPORT_1, [sameServiceElsewhere]);

    // The JWT service is reached directly, so the server name plays no
    // part and the local locator is the one used: one request for both
    expect(requested()).toEqual([
      [
        "publisher",
        TRANSPORT_1,
        { kind: "openID", serviceUrl: "https://lk.example.org" },
      ],
    ]);
    expect(
      resolutions$.value.value.forTransport(sameServiceElsewhere)?.resolution,
    ).toBe(requests[0]);
  });

  test("Requests a token per homeserver for url transports", () => {
    create(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);

    // Our homeserver asks the named server for the token, so each server
    // name needs its own request, whatever the other's token leads to
    expect(requests.map((r) => [r.locator.serverName, r.flow])).toEqual([
      ["elsewhere.org", { kind: "csApi", url: "wss://sfu.example.org" }],
      ["example.org", { kind: "csApi", url: "wss://sfu.example.org" }],
    ]);
  });

  test("Shares a request between a url transport and a url + livekit_service_url transport", () => {
    const { resolutions$ } = create(URL_AND_SERVICE_URL_TRANSPORT, [
      URL_TRANSPORT,
      SERVICE_URL_TRANSPORT,
    ]);

    // Both get the CS API flow, and with it the same identity on the
    // same SFU. The JWT service assigns another, so it stays apart.
    expect(requested()).toEqual([
      [
        "publisher",
        URL_AND_SERVICE_URL_TRANSPORT,
        { kind: "csApi", url: "wss://sfu.example.org" },
      ],
      [
        "subscriber",
        SERVICE_URL_TRANSPORT,
        { kind: "openID", serviceUrl: "https://jwt.example.org" },
      ],
    ]);
    const resolutions = resolutions$.value.value;
    expect(resolutions.forTransport(URL_TRANSPORT)).toBe(
      resolutions.getLocal(),
    );
    expect(resolutions.forTransport(SERVICE_URL_TRANSPORT)).not.toBe(
      resolutions.getLocal(),
    );
  });

  test("Shares a request between a livekit_service_url transport and a url + livekit_service_url transport without the CS API", () => {
    // Should pass even if local server != remote server
    const elsewhere = {
      ...URL_AND_SERVICE_URL_TRANSPORT,
      serverName: "elsewhere.org",
    };
    const { resolutions$ } = create(SERVICE_URL_TRANSPORT, [elsewhere], false);

    expect(requests).toHaveLength(1);
    const resolutions = resolutions$.value.value;
    expect(resolutions.forTransport(elsewhere)).toBe(resolutions.getLocal());
  });

  test("Publishes on a url + livekit_service_url transport through the JWT service without the CS API", () => {
    create(URL_AND_SERVICE_URL_TRANSPORT, [], false);

    expect(requested()).toEqual([
      [
        "publisher",
        URL_AND_SERVICE_URL_TRANSPORT,
        { kind: "openID", serviceUrl: "https://jwt.example.org" },
      ],
    ]);
  });

  test("Requests a token only once however often its transport is listed", () => {
    const { resolutions$, remoteTransports$ } = create(TRANSPORT_1, [
      TRANSPORT_1,
    ]);
    for (let epoch = 1; epoch < 5; epoch++)
      remoteTransports$.next(new Epoch([TRANSPORT_1], epoch));
    remoteTransports$.next(new Epoch([TRANSPORT_1, TRANSPORT_2], 5));

    expect(resolutions$.value.epoch).toBe(5);
    expect(requests).toHaveLength(2);
    expect(dropped).toEqual([]);
  });

  test("Drops the request of a transport nobody is on any more, and keeps the local one", () => {
    const { resolutions$, remoteTransports$ } = create(TRANSPORT_1, [
      TRANSPORT_2,
    ]);
    const [remote, local] = requests;

    remoteTransports$.next(new Epoch([], 1));

    expect(dropped).toEqual([remote]);
    expect(resolutions$.value.value.getAll().map((s) => s.resolution)).toEqual([
      local,
    ]);
    expect(resolutions$.value.value.forTransport(TRANSPORT_2)).toBeNull();
  });

  test.each([
    ["arrives", resolved("wss://sfu.sample.com")],
    ["fails", { state: "error", error: new MatrixRTCError("no token") }],
  ] as [string, ResolutionState][])(
    "Says how far each request got when a token %s, under the epoch of the transport list",
    (_what, state) => {
      const { resolutions$, remoteTransports$ } = create(TRANSPORT_1, []);
      remoteTransports$.next(new Epoch([TRANSPORT_2], 7));
      const resolutions = (): TransportResolutions => resolutions$.value.value;
      expect(resolutions().forTransport(TRANSPORT_2)?.state).toEqual({
        state: "resolving",
      });

      requests[1].state$.next(state);

      expect(resolutions$.value.epoch).toBe(7);
      expect(resolutions().forTransport(TRANSPORT_2)?.state).toBe(state);
      expect(resolutions().getLocal()?.state).toEqual({ state: "resolving" });
    },
  );
});

describe("TransportResolutions", () => {
  const resolution = (
    role: ConnectionRole,
    locator: TransportLocator,
  ): TransportResolution =>
    ({ role, locator }) as unknown as TransportResolution;

  test("hands out the token request for the transport we publish on, if any", () => {
    expect(new TransportResolutions(true, []).getLocal()).toBeNull();

    const local = {
      resolution: resolution("publisher", TRANSPORT_1),
      state: resolved("wss://ours"),
    };
    const resolutions = new TransportResolutions(true, [
      {
        resolution: resolution("subscriber", TRANSPORT_2),
        state: { state: "resolving" },
      },
      local,
    ]);
    expect(resolutions.getLocal()).toBe(local);
    expect(resolutions.getAll()).toHaveLength(2);
  });

  test("finds the request a transport shares only with the flow the requests were made for", () => {
    const viaService = {
      resolution: resolution("subscriber", SERVICE_URL_TRANSPORT),
      state: resolved("wss://sfu.example.org"),
    };

    expect(
      new TransportResolutions(false, [viaService]).forTransport(
        URL_AND_SERVICE_URL_TRANSPORT,
      ),
    ).toBe(viaService);
    expect(
      new TransportResolutions(true, [viaService]).forTransport(
        URL_AND_SERVICE_URL_TRANSPORT,
      ),
    ).toBeNull();
  });
});

function create(
  localTransport: TransportLocator,
  remote: TransportLocator[],
  csApiUsable = true,
): {
  resolutions$: Behavior<Epoch<TransportResolutions>>;
  remoteTransports$: BehaviorSubject<Epoch<TransportLocator[]>>;
} {
  const remoteTransports$ = new BehaviorSubject(new Epoch(remote, 0));
  const resolutions$ = createTransportResolutions$({
    scope: testScope,
    localTransport: { ...localTransport, csApiUsable },
    remoteTransports$,
    client,
    ownMembershipIdentity: ownMemberMock,
    roomId: "!room:example.org",
    slotId: "m.call#ROOM",
    onCsApiMissing,
    logger,
  });
  return { resolutions$, remoteTransports$ };
}

/** What each request was made with, in the order they were made. */
function requested(): unknown[] {
  return requests.map(({ role, locator, flow }) => [role, locator, flow]);
}

function resolved(url: string): ResolutionState {
  const config = sfuConfig(url);
  return { state: "resolved", config, key: resolvedKey(config) };
}
