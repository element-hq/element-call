/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fetchMock from "fetch-mock";
import {
  ConnectionState as LivekitConnectionState,
  type Room as LivekitRoom,
  type RemoteParticipant,
} from "livekit-client";
import { logger } from "matrix-js-sdk/lib/logger";
import { type UnstableLivekitTransport } from "matrix-js-sdk/lib/matrixrtc";
import { BehaviorSubject, NEVER } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type RTCMember } from "../../api";
import { defaultSessionTimings } from "../../config";
import { E2eeType } from "../../encryption";
import {
  DuplicateIdentityError,
  MatrixRTCError,
  NoMatrix2AuthorizationService,
} from "../../errors";
import { participationState } from "../../participationState";
import { constant } from "../../reactive/Behavior";
import { ObservableScope } from "../../reactive/ObservableScope";
import {
  flushPromises,
  mockEmitter,
  ownMemberMock,
  testScope,
} from "../../utils/test";
import { MediaConnectionState } from "../api";
import * as auth from "./auth";
import { type TransportLocator } from "./auth";
import { resolvedKey } from "./auth/types";
import { type Connection, type ConnectionState } from "./Connection";
import * as connectionFactory from "./ConnectionFactory";
import { toMediaConnectionState } from "./connectionState";
import {
  createLivekitBackend,
  createTransportRegistry,
  supportsDelegation,
} from "./LivekitBackend";
import {
  exampleServiceUrl,
  exampleTransport,
  mockRemoteParticipant,
  sfuConfig,
} from "./test";
import {
  type ResolutionState,
  type TransportResolution,
} from "./TransportResolution";

const locator = (
  transport: UnstableLivekitTransport,
  serverName = "example.org",
): TransportLocator => ({ transport, serverName });

const otherTransport: UnstableLivekitTransport = {
  type: "livekit",
  livekit_service_url: "https://other.example.org",
};

describe("createTransportRegistry", () => {
  it("connects to a transport once however many members are on it, and drops it with the last", () => {
    const registry = createTransportRegistry(testScope());
    const transports = (): UnstableLivekitTransport[] =>
      registry.transports$.value.value.map((t) => t.transport);
    const alice = new ObservableScope();
    const bob = new ObservableScope();

    registry.follow(alice, new BehaviorSubject(locator(exampleTransport)));
    registry.follow(bob, new BehaviorSubject(locator(exampleTransport)));
    expect(transports()).toEqual([exampleTransport]);

    alice.end();
    expect(transports()).toEqual([exampleTransport]);

    bob.end();
    expect(transports()).toEqual([]);
  });

  it("follows a member that changes transport", () => {
    const registry = createTransportRegistry(testScope());
    const transport$ = new BehaviorSubject<TransportLocator | undefined>(
      locator(exampleTransport),
    );

    registry.follow(testScope(), transport$);
    transport$.next(locator(otherTransport));
    expect(registry.transports$.value.value).toEqual([locator(otherTransport)]);

    transport$.next(undefined);
    expect(registry.transports$.value.value).toEqual([]);
  });

  it("is safe to release after the registry's own scope has ended", () => {
    const scope = new ObservableScope();
    const registry = createTransportRegistry(scope);
    const member = new ObservableScope();
    registry.follow(member, new BehaviorSubject(locator(exampleTransport)));

    scope.end();
    expect(() => member.end()).not.toThrow();
  });
});

describe("supportsDelegation", () => {
  afterEach(() => fetchMock.reset());
  const endpoint = `${exampleServiceUrl}/delegate_delayed_leave`;

  it.each([
    ["anything but a 404", 401, true],
    ["a 404", 404, false],
  ])("reads %s as the answer", async (_name, status, expected) => {
    fetchMock.post(endpoint, status);
    await expect(
      supportsDelegation(endpoint, "transport", logger),
    ).resolves.toBe(expected);
  });

  it("assumes no support where the probe itself fails", async () => {
    fetchMock.post(endpoint, { throws: new TypeError("CORS") });
    await expect(
      supportsDelegation(endpoint, "transport", logger),
    ).resolves.toBe(false);
  });
});

describe("toMediaConnectionState", () => {
  it("maps every state and passes an error through", () => {
    expect(toMediaConnectionState({ state: "initialized" })).toBe(
      MediaConnectionState.Initialized,
    );
    // Held back behind a connection that is closing is still on its way
    expect(toMediaConnectionState({ state: "waitingForSlot" })).toBe(
      MediaConnectionState.Connecting,
    );
    expect(
      toMediaConnectionState({
        state: "authenticated",
        livekitState: LivekitConnectionState.Connected,
      }),
    ).toBe(MediaConnectionState.Connected);
    expect(
      toMediaConnectionState({
        state: "authenticated",
        livekitState: LivekitConnectionState.SignalReconnecting,
      }),
    ).toBe(MediaConnectionState.Reconnecting);
    expect(toMediaConnectionState({ state: "stopped" })).toBe(
      MediaConnectionState.Stopped,
    );
    const error = new MatrixRTCError("gone");
    expect(toMediaConnectionState({ state: "error", error })).toBe(error);
  });
});

describe("createLivekitBackend", () => {
  const homeserver = "https://matrix.example.org";
  const urlTransport: UnstableLivekitTransport = {
    type: "livekit",
    url: "wss://sfu.example.org",
  };
  const bothTransport: UnstableLivekitTransport = {
    ...urlTransport,
    ...exampleTransport,
  };
  const client = {
    baseUrl: homeserver,
    getOpenIdToken: vi.fn(),
    getLivekitToken: vi.fn(),
    delegateDelayedLeave: vi.fn(),
  };
  /** The token requests the stubbed factory made, with their outcome to drive. */
  let resolutions: (TransportResolution & {
    state$: BehaviorSubject<ResolutionState>;
  })[];
  /** The connections the stubbed factory handed out, with their participants to drive. */
  let connections: {
    connection: Connection;
    participants$: BehaviorSubject<RemoteParticipant[]>;
    state$: BehaviorSubject<ConnectionState>;
  }[];
  let onCsApiMissing: () => void;
  let nextToken: "own" | "pending" | auth.SFUConfig;
  const connected: ConnectionState = {
    state: "authenticated",
    livekitState: LivekitConnectionState.Connected,
  };
  const resolved = (config: auth.SFUConfig): ResolutionState => ({
    state: "resolved",
    config,
    key: resolvedKey(config),
  });
  /** What two homeservers in front of one SFU both issue tokens for. */
  const shared = sfuConfig("wss://sfu.example.org", "shared room", "me");

  /** A token of its own for each token request: its SFU, and an identity no other request gets. */
  function ownConfig(
    { serverName }: TransportLocator,
    flow: auth.AuthFlow,
  ): auth.SFUConfig {
    return flow.kind === "csApi"
      ? sfuConfig(flow.url, "room", `through ${serverName}`)
      : sfuConfig(`wss://sfu.of.${flow.serviceUrl}`, "room", "through service");
  }

  /**
   * Stands in for the factory: token requests whose outcome the test drives,
   * and connections whose state and participants it drives.
   *
   * @param token - What a token request starts out as: resolved to a
   * connection of its own, resolved to what is given, or still pending.
   */
  function stubFactory(
    initialState: ConnectionState,
    token: "own" | "pending" | auth.SFUConfig = "own",
  ): void {
    // Read per request, so that a test can change it under a running backend
    nextToken = token;
    vi.spyOn(connectionFactory, "LivekitConnectionFactory").mockImplementation(
      function (this: unknown, _client, onMissing) {
        onCsApiMissing = onMissing;
        return {
          createResolution: (
            _scope: ObservableScope,
            role: auth.ConnectionRole,
            locator: TransportLocator,
            flow: auth.AuthFlow,
          ): TransportResolution => {
            const state$ = new BehaviorSubject<ResolutionState>(
              nextToken === "pending"
                ? { state: "resolving" }
                : resolved(
                    nextToken === "own" ? ownConfig(locator, flow) : nextToken,
                  ),
            );
            const resolution = { role, locator, flow, state$ };
            resolutions.push(resolution);
            return resolution;
          },
          createConnection: (
            scope: ObservableScope,
            role: auth.ConnectionRole,
            config: auth.SFUConfig,
          ): Connection => {
            const participants$ = new BehaviorSubject<RemoteParticipant[]>([]);
            const state$ = new BehaviorSubject<ConnectionState>(initialState);
            const connection = {
              role,
              config,
              key: resolvedKey(config),
              state$,
              remoteParticipants$: scope.behavior(participants$),
              livekitRoom: fakeLivekitRoom(),
              start: vi.fn(async () => Promise.resolve()),
              stop: vi.fn(async () => Promise.resolve()),
            } as unknown as Connection;
            scope.onEnd(() => void connection.stop());
            connections.push({ connection, participants$, state$ });
            return connection;
          },
        } as unknown as connectionFactory.LivekitConnectionFactory;
      },
    );
  }

  /** The connection the token for a transport led to. */
  function connectionFor(
    transport: UnstableLivekitTransport,
  ): (typeof connections)[number] | undefined {
    const state = resolutions.findLast(
      (r) => JSON.stringify(r.locator.transport) === JSON.stringify(transport),
    )?.state$.value;
    return state?.state === "resolved"
      ? connections.findLast((c) => c.connection.key === state.key)
      : undefined;
  }

  beforeEach(() => {
    resolutions = [];
    connections = [];
    stubFactory(connected);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fetchMock.reset();
  });

  function backend(
    scope = testScope(),
  ): ReturnType<typeof createLivekitBackend> {
    return createLivekitBackend(
      scope,
      {
        roomId: "!room:example.org",
        slotId: "m.call#ROOM",
        ownMembershipIdentity: ownMemberMock,
        publish: [],
        encryptionSystem: { kind: E2eeType.NONE },
        mediaKeys$: NEVER,
        timings: defaultSessionTimings,
        logger,
      },
      { client },
    );
  }

  // Delegation goes through whichever service authenticates us as a
  // publisher.
  it.each([
    ["a JWT service that delegates", exampleTransport, 401, true],
    ["a JWT service that does not delegate", exampleTransport, 404, false],
    ["the homeserver over the JWT service", bothTransport, 404, true],
    ["the homeserver", urlTransport, 404, true],
  ])(
    "prepares the local transport for delegation through %s",
    async (_name, transport, serviceStatus, expected) => {
      fetchMock.post(
        `${exampleServiceUrl}/delegate_delayed_leave`,
        serviceStatus,
      );

      const capabilities = await backend().prepareLocalTransport(transport);

      expect(capabilities).toEqual({ canDelegateDelayedLeave: expected });
      // Only the service that issued the publisher's token is asked.
      expect(
        fetchMock.called(`${exampleServiceUrl}/delegate_delayed_leave`),
      ).toBe(transport === exampleTransport);
      expect(resolutions).toHaveLength(1);
      expect(resolutions[0].role).toBe("publisher");
      expect(resolutions[0].locator.transport).toEqual(transport);
      expect(resolutions[0].locator.serverName).toBe("example.org");
      expect(connections).toHaveLength(1);
      expect(connections[0].connection.role).toBe("publisher");
    },
  );

  it("prepares a remote SFU's transport on its homeserver, where delegation is not possible", async () => {
    // A token through the homeserver means delegation, unless the SFU is
    // another homeserver's.
    const remoteTransport: UnstableLivekitTransport = {
      type: "livekit",
      url: "wss://sfu.sample.com",
      server_name: "sample.com",
    };

    const capabilities = await backend().prepareLocalTransport(remoteTransport);

    expect(capabilities).toEqual({ canDelegateDelayedLeave: false });
    expect(resolutions[0].role).toBe("publisher");
    expect(resolutions[0].locator.serverName).toBe("sample.com");
    expect(connections[0].connection.role).toBe("publisher");
  });

  it("waits for the token to publish with before the join", async () => {
    fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
    stubFactory(connected, "pending");

    let prepared = false;
    const b = backend();
    const preparing = b
      .prepareLocalTransport(exampleTransport)
      .then(() => (prepared = true));
    await flushPromises();
    expect(prepared).toBe(false);
    expect(connections).toHaveLength(0);
    expect(b.local.connectionState$.value).toBe(MediaConnectionState.Preparing);

    resolutions[0].state$.next(resolved(shared));
    await preparing;
    expect(prepared).toBe(true);
    expect(connections).toHaveLength(1);
  });

  it("does not wait for the publisher connection itself, which may be held back", async () => {
    fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
    stubFactory({ state: "waitingForSlot" });

    const b = backend();
    await expect(b.prepareLocalTransport(exampleTransport)).resolves.toEqual({
      canDelegateDelayedLeave: false,
    });
    expect(b.local.connectionState$.value).toBe(
      MediaConnectionState.Connecting,
    );
  });

  it("fails the preparation with the error of the publisher's token request", async () => {
    fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
    stubFactory(connected, "pending");
    const b = backend();
    const preparing = b.prepareLocalTransport(exampleTransport);
    await flushPromises();
    const error = new NoMatrix2AuthorizationService(new Error("404"));
    resolutions[0].state$.next({ state: "error", error });
    await expect(preparing).rejects.toBe(error);
    // Fatal for the participation, as a failed publisher connection is
    expect(b.local.connectionState$.value).toBe(error);
    expect(connections).toHaveLength(0);
  });

  it("fails the preparation where the backend stops before the token arrives", async () => {
    stubFactory(connected, "pending");
    const scope = new ObservableScope();
    const preparing = backend(scope).prepareLocalTransport(exampleTransport);
    await flushPromises();

    scope.end();

    await expect(preparing).rejects.toThrow(MatrixRTCError);
  });

  it.each([
    ["names no JWT service", urlTransport],
    ["names no url", exampleTransport],
  ])(
    "keeps its connections where the CS API is found missing and our transport %s",
    async (_what, transport) => {
      fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
      await backend().prepareLocalTransport(transport);
      onCsApiMissing();
      expect(resolutions).toHaveLength(1);
      expect(connections).toHaveLength(1);
    },
  );

  it("moves the publisher to the JWT service where the CS API is found missing", async () => {
    fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 401);
    const delegate = vi.spyOn(auth, "delegateDelayedLeave").mockResolvedValue();
    stubFactory(connected, "pending");

    const b = backend();
    let prepared = false;
    const preparing = b.prepareLocalTransport(bothTransport).then((c) => {
      prepared = true;
      return c;
    });
    await flushPromises();
    expect(resolutions).toHaveLength(1);
    expect(resolutions[0].flow.kind).toBe("csApi");

    // The publisher's token request finds no API.
    onCsApiMissing();
    expect(resolutions).toHaveLength(2);
    expect(resolutions[1].role).toBe("publisher");
    expect(resolutions[1].locator.transport).toEqual(bothTransport);
    expect(resolutions[1].flow.kind).toBe("openID");

    // The replaced request's outcome is not the preparation's any more.
    resolutions[0].state$.next({
      state: "error",
      error: new NoMatrix2AuthorizationService(new Error("404")),
    });
    await flushPromises();
    expect(prepared).toBe(false);

    resolutions[1].state$.next(resolved(shared));
    expect(await preparing).toEqual({ canDelegateDelayedLeave: true });
    expect(
      fetchMock.called(`${exampleServiceUrl}/delegate_delayed_leave`),
    ).toBe(true);
    expect(connections).toHaveLength(1);

    await b.delegateDelayedLeave("delay-1");
    expect(delegate.mock.calls[0][0].flow).toEqual({
      kind: "openID",
      serviceUrl: exampleServiceUrl,
    });
  });

  it("delegates the leave through the flow that authenticated the publisher", async () => {
    const delegate = vi.spyOn(auth, "delegateDelayedLeave").mockResolvedValue();
    const b = backend();
    await expect(b.delegateDelayedLeave("delay-1")).rejects.toThrow(
      "No local transport",
    );

    await b.prepareLocalTransport(urlTransport);
    await b.delegateDelayedLeave("delay-1");

    expect(delegate).toHaveBeenCalledWith(
      expect.objectContaining({
        client,
        membership: ownMemberMock,
        flow: { kind: "csApi", url: "wss://sfu.example.org" },
        roomId: "!room:example.org",
        slotId: "m.call#ROOM",
        delayId: "delay-1",
        delayTimeoutMs: defaultSessionTimings.delegatedDelayedLeave.delay_ms,
      }),
    );
  });

  // A member advertising both a `url` and a `livekit_service_url` may have
  // authenticated through either flow, so it has two candidate identities
  const legacyId = "@bob:example.org:DEV000";
  const hashedId = "2qkXfWz1S7jQmU0bJ6yN8aVtR3pLcDgHe9oZxKwMiA4";

  function bob(
    transport: UnstableLivekitTransport,
    backendIdentities: string[],
  ): RTCMember {
    return {
      local: false,
      rtcBackendIdentity: legacyId,
      backendIdentities,
      userId: "@bob:example.org",
      deviceId: "DEV000",
      memberId: legacyId,
      matrixEventId$: constant("$bob"),
      transport$: constant({
        type: "livekit",
        id: JSON.stringify(transport),
        raw: transport,
        resolved$: constant(undefined),
      }),
      applicationData$: constant({}),
      displayName$: constant("Bob"),
      avatarUrl$: constant(undefined),
    };
  }

  /** Carl is on another homeserver, which advertises the SFU ours does. */
  function carl(): RTCMember {
    return {
      ...bob(urlTransport, ["carl-hashed"]),
      userId: "@carl:sample.com",
    };
  }

  const carlOnTheSfu = (): RemoteParticipant =>
    mockRemoteParticipant({
      identity: "carl-hashed",
      trackPublications: new Map(),
    });

  describe("mediaFor", () => {
    async function prepared(): Promise<
      ReturnType<typeof createLivekitBackend>
    > {
      fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
      const b = backend();
      await b.prepareLocalTransport(bothTransport);
      return b;
    }

    it.each([
      ["legacy", legacyId],
      ["hashed", hashedId],
    ])(
      "matches a member with two candidate identities publishing under the %s one",
      async (_name, identity) => {
        const b = await prepared();
        const media = b.mediaFor(
          testScope(),
          bob(bothTransport, [hashedId, legacyId]),
        );
        await flushPromises();
        // Bob is on our transport, so his media arrives on the publisher
        // connection
        expect(connections).toHaveLength(1);
        expect(media.tracks$.value).toBeNull();

        connections[0].participants$.next([
          mockRemoteParticipant({ identity, trackPublications: new Map() }),
        ]);
        await flushPromises();
        expect(media.tracks$.value).toEqual([]);
      },
    );

    it("reaches a url + livekit_service_url member through the JWT service where our transport names no url", async () => {
      fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
      const b = backend();
      await b.prepareLocalTransport(exampleTransport);
      const media = b.mediaFor(
        testScope(),
        bob(bothTransport, [hashedId, legacyId]),
      );
      await flushPromises();
      // Bob names our JWT service, so no token request of his own, and none
      // through a client-server API our homeserver does not have
      expect(resolutions).toHaveLength(1);
      expect(resolutions[0].flow.kind).toBe("openID");
      expect(connections).toHaveLength(1);

      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: hashedId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);
    });

    it("does not match a member with two candidate identities to anyone else", async () => {
      const b = await prepared();
      const media = b.mediaFor(
        testScope(),
        bob(bothTransport, [hashedId, legacyId]),
      );
      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: "@stranger:example.org:DEV999",
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toBeNull();
    });

    it("has no media for a member on another transport until it shows up there", async () => {
      const b = await prepared();
      const media = b.mediaFor(testScope(), bob(otherTransport, [legacyId]));
      await flushPromises();
      const remote = connectionFor(otherTransport);
      expect(remote?.connection.role).toBe("subscriber");

      // The same identity on our own transport is someone else's room
      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: legacyId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toBeNull();

      remote!.participants$.next([
        mockRemoteParticipant({
          identity: legacyId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);
    });

    it("follows a member to a new transport, and drops the old connection with it", async () => {
      const b = await prepared();
      const transport$ = new BehaviorSubject(
        bob(bothTransport, [legacyId]).transport$.value,
      );
      const media = b.mediaFor(testScope(), {
        ...bob(bothTransport, [legacyId]),
        transport$,
      });
      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: legacyId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);

      transport$.next(bob(otherTransport, [legacyId]).transport$.value);
      await flushPromises();

      expect(media.tracks$.value).toBeNull();
      expect(connectionFor(otherTransport)?.connection.role).toBe("subscriber");
      const transports = b.connections$.value.map(({ transport }) => transport);
      expect(transports).toHaveLength(2);
      expect(transports).toEqual(
        expect.arrayContaining([bothTransport, otherTransport]),
      );

      transport$.next(bob(bothTransport, [legacyId]).transport$.value);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);
      expect(b.connections$.value.map(({ transport }) => transport)).toEqual([
        bothTransport,
      ]);
    });

    it("has no media for a member without a transport, and opens no connection", async () => {
      const b = await prepared();
      const media = b.mediaFor(testScope(), {
        ...bob(bothTransport, [legacyId]),
        transport$: constant(undefined),
      });
      await flushPromises();

      expect(media.tracks$.value).toBeNull();
      expect(resolutions).toHaveLength(1);
      expect(connections).toHaveLength(1);
    });

    it("asks for a remote member's token on the member's homeserver", async () => {
      const b = await prepared();
      const carlsTransport: UnstableLivekitTransport = {
        type: "livekit",
        url: "wss://sfu.sample.com",
      };
      b.mediaFor(testScope(), {
        ...bob(carlsTransport, ["carl-hashed"]),
        userId: "@carl:sample.com",
      });
      await flushPromises();

      const remote = resolutions.find((r) => r.role === "subscriber");
      expect(remote?.locator.transport).toEqual(carlsTransport);
      expect(remote?.locator.serverName).toBe("sample.com");
      expect(connectionFor(carlsTransport)?.connection.role).toBe("subscriber");
    });

    it("asks for a remote publisher's token on the SFU's homeserver", async () => {
      const b = await prepared();
      // Dave has no SFU of his own and publishes on sample.com's
      const remoteTransport: UnstableLivekitTransport = {
        type: "livekit",
        url: "wss://sfu.sample.com",
        server_name: "sample.com",
      };
      b.mediaFor(testScope(), {
        ...bob(remoteTransport, ["dave-hashed"]),
        userId: "@dave:example.org",
      });
      await flushPromises();

      const remote = resolutions.find((r) => r.role === "subscriber");
      expect(remote?.locator.transport).toEqual(remoteTransport);
      expect(remote?.locator.serverName).toBe("sample.com");
    });
  });

  describe("homeservers in front of one SFU", () => {
    /** Our homeserver and Carl's both issue tokens to the same SFU room and identity. */
    async function sharing(): Promise<ReturnType<typeof createLivekitBackend>> {
      stubFactory(connected, shared);
      const b = backend();
      await b.prepareLocalTransport(urlTransport);
      return b;
    }

    it("shows a member of the other homeserver from the one connection, after a token request of their own", async () => {
      const b = await sharing();
      const media = b.mediaFor(testScope(), carl());
      await flushPromises();

      expect(resolutions.map((r) => r.locator.serverName)).toEqual([
        "example.org",
        "sample.com",
      ]);
      expect(connections).toHaveLength(1);
      expect(media.tracks$.value).toBeNull();

      connections[0].participants$.next([carlOnTheSfu()]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);
    });

    it("reports each transport with the shared connection's state and what was fetched for it", async () => {
      const b = await sharing();
      b.mediaFor(testScope(), carl());
      await flushPromises();
      // One transport to the session, reached through two homeservers
      const entries = b.connections$.value;
      expect(entries).toHaveLength(2);
      for (const entry of entries) {
        expect(entry.transport).toEqual(urlTransport);
        expect(entry.state).toBe(MediaConnectionState.Connected);
        expect(entry.resolved).toEqual({
          type: "livekit",
          url: shared.url,
          token: shared.jwt,
          roomAlias: "shared room",
          identity: "me",
        });
      }

      connections[0].state$.next({
        state: "authenticated",
        livekitState: LivekitConnectionState.Reconnecting,
      });

      const reconnecting = b.connections$.value;
      expect(reconnecting.map(({ state }) => state)).toEqual([
        MediaConnectionState.Reconnecting,
        MediaConnectionState.Reconnecting,
      ]);
      // A change of state is not a change of what was fetched
      expect(reconnecting[0].resolved).toBe(entries[0].resolved);
      connections[0].participants$.next([carlOnTheSfu()]);
      expect(b.connections$.value[0].resolved).toBe(entries[0].resolved);
    });

    it("reports the token the shared connection connected with, not one fetched for a transport that joined it", async () => {
      const b = await sharing();
      stubFactory(connected, { ...shared, jwt: "another token" });
      b.mediaFor(testScope(), carl());
      await flushPromises();

      expect(connections).toHaveLength(1);
      expect(
        b.connections$.value.map((entry) => entry.resolved?.token),
      ).toEqual([shared.jwt, shared.jwt]);
    });

    it("shows nothing of a member whose token cannot be obtained, though they sit in the room we are in", async () => {
      const b = await sharing();
      stubFactory(connected, "pending");
      const media = b.mediaFor(testScope(), carl());
      connections[0].participants$.next([carlOnTheSfu()]);
      await flushPromises();
      expect(media.tracks$.value).toBeNull();
      const states = b.connections$.value.map(({ state }) => state);
      expect(states).toHaveLength(2);
      expect(states).toEqual(
        expect.arrayContaining([
          MediaConnectionState.Connected,
          MediaConnectionState.Preparing,
        ]),
      );

      const error = new MatrixRTCError("no token");
      resolutions[1].state$.next({ state: "error", error });
      await flushPromises();

      expect(media.tracks$.value).toBeNull();
      expect(connections).toHaveLength(1);
      expect(b.connections$.value).toContainEqual({
        transport: urlTransport,
        state: error,
        resolved: undefined,
      });
      expect(b.connections$.value).toHaveLength(2);
      expect(b.local.connectionState$.value).toBe(
        MediaConnectionState.Connected,
      );
    });

    it("prepares the local transport on a token that arrives after another member's, and moves that member onto our connection", async () => {
      stubFactory(connected, "pending");
      const b = backend();
      const preparing = b.prepareLocalTransport(urlTransport);
      const media = b.mediaFor(testScope(), carl());
      await flushPromises();
      resolutions[1].state$.next(resolved({ ...shared, jwt: "carl's" }));
      await flushPromises();
      const theirs = connections[0];
      expect(theirs.connection.role).toBe("subscriber");
      theirs.participants$.next([carlOnTheSfu()]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);

      resolutions[0].state$.next(resolved({ ...shared, jwt: "ours" }));

      await expect(preparing).resolves.toEqual({
        canDelegateDelayedLeave: true,
      });
      const ours = connections[1];
      expect(ours.connection.role).toBe("publisher");
      expect(ours.connection.config.jwt).toBe("ours");
      expect(theirs.connection.stop).toHaveBeenCalled();
      // Carl's media is away until he shows up on our connection
      expect(media.tracks$.value).toBeNull();
      ours.participants$.next([carlOnTheSfu()]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);
    });
  });

  describe("a subscriber connection the SFU closed for a duplicate identity", () => {
    it("leaves its members without media and the call going", async () => {
      fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
      const b = backend();
      await b.prepareLocalTransport(bothTransport);
      const media = b.mediaFor(testScope(), bob(otherTransport, [legacyId]));
      await flushPromises();
      const remote = connectionFor(otherTransport)!;
      remote.participants$.next([
        mockRemoteParticipant({
          identity: legacyId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);

      // livekit-client empties the room as it reports the disconnect
      const error = new DuplicateIdentityError();
      remote.participants$.next([]);
      remote.state$.next({ state: "error", error });
      await flushPromises();

      expect(media.tracks$.value).toBeNull();
      expect(b.local.connectionState$.value).toBe(
        MediaConnectionState.Connected,
      );
      expect(
        participationState(
          { kind: "connected" },
          { kind: "joined" },
          b.local.connectionState$.value,
        ),
      ).toEqual({ kind: "connected" });
      expect(
        b.connections$.value.find(
          ({ transport }) => transport === otherTransport,
        ),
      ).toEqual({
        transport: otherTransport,
        state: error,
        resolved: undefined,
      });
      expect(connections).toHaveLength(2);
    });
  });
});

/** The parts of a LiveKit room the local media and the member media read. */
function fakeLivekitRoom(): LivekitRoom {
  return {
    options: {},
    setE2EEEnabled: vi.fn(),
    localParticipant: {
      ...mockEmitter(),
      trackPublications: new Map(),
      getTrackPublication: () => undefined,
    },
    remoteParticipants: new Map(),
    ...mockEmitter(),
  } as unknown as LivekitRoom;
}
