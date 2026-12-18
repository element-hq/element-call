/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  authenticateWithTransport,
  type BackendConnection,
  MatrixRTCMode,
  MediaConnectionState,
} from "@element-hq/matrixrtc-sdk";
import type * as MatrixRTCSdk from "@element-hq/matrixrtc-sdk";
import { fireEvent, render, waitFor, screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import type { MatrixClient } from "matrix-js-sdk";
import { afterEach, describe, expect, it, type Mock, vi } from "vitest";

import { LeaveToHomeProvider } from "../LeaveToHomeContext";
import { GroupCallErrorBoundary } from "../room/GroupCallErrorBoundary";
import { createStaticViewModel } from "../state/ViewModel";
import { ElementCallError, ErrorCode } from "../utils/errors";
import { exampleTransport, mockConfig } from "../utils/test";
import {
  DeveloperSettingsTab,
  type DeveloperSettingsSnapshot,
  type MediaConnectionInfo,
} from "./DeveloperSettingsTab";
import { outOfCallDeveloperSettingsTabViewModel } from "./DeveloperSettingsTabViewModel";
import {
  customTransport as customTransportSetting,
  duplicateTiles as duplicateTilesSetting,
  enableExtendedLivekitLogs as enableExtendedLivekitLogsSetting,
  matrixRTCMode as matrixRTCModeSetting,
} from "./settings";

// Mock url params hook to avoid environment-dependent snapshot churn.
vi.mock("../UrlParams", () => ({
  useUrlParams: (): { mocked: boolean; answer: number } => ({
    mocked: true,
    answer: 42,
  }),
}));

// IMPORTANT: mock the same specifier used by DeveloperSettingsTab
vi.mock("@element-hq/matrixrtc-sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof MatrixRTCSdk>()),
  authenticateWithTransport: vi.fn().mockResolvedValue({
    url: "mock-url",
    jwt: "mock-jwt",
  }),
}));

/** A connection the panel shows, as the participation would hand it out. */
function mockConnection(
  url: string,
  local: boolean,
  state: BackendConnection["state"],
  resolved?: { url: string; roomAlias: string; identity: string },
  serverName = "example.org",
): MediaConnectionInfo {
  return {
    local,
    connection: {
      transport: { type: "livekit", livekit_service_url: url },
      serverName,
      state,
      resolved: resolved && { type: "livekit", token: "secret", ...resolved },
      quality: null,
    },
  };
}

// Minimal MatrixClient mock with only the methods used by the component.
function createMockMatrixClient(): MatrixClient {
  return {
    doesServerSupportUnstableFeature: vi.fn().mockResolvedValue(true), // ensure stickyEventsSupported eventually becomes true
    getCrypto: (): { getVersion: () => string } | undefined => ({
      getVersion: () => "crypto-1.0.0",
    }),
    getUserId: () => "@alice:example.org",
    getDeviceId: () => "DEVICE123",
  } as unknown as MatrixClient;
}

/**
 * Types the JSON representation of an object into the given element.
 */
async function typeJson(
  user: UserEvent,
  element: Element,
  object: object,
): Promise<void> {
  // `user.type` requires us to escape brackets by doubling them
  await user.type(
    element,
    JSON.stringify(object).replace(/([{[\]])/g, (c) => c + c),
  );
}

describe("DeveloperSettingsTab", () => {
  it("renders and matches snapshot", async () => {
    const client = createMockMatrixClient();

    const mediaConnections = [
      mockConnection(
        "https://local-sfu.example.org/jwt",
        true,
        MediaConnectionState.Connected,
        {
          url: "wss://local-sfu.example.org",
          roomAlias: "TestAlias",
          identity: "localParticipantIdentity",
        },
      ),
      mockConnection(
        "https://remote-sfu.example.org/jwt",
        false,
        MediaConnectionState.Uninitialized,
      ),
    ];

    const { container } = render(
      <DeveloperSettingsTab
        client={client}
        roomId={"#room:example.org"}
        mediaConnections={mediaConnections}
        env={{ MY_MOCK_ENV: 10, ENV: "test" } as unknown as ImportMetaEnv}
        vm={outOfCallDeveloperSettingsTabViewModel}
      />,
    );

    // Wait for the async sticky events feature check to resolve so the final UI
    // (e.g. enabled Matrix_2_0 radio button) appears deterministically.
    await waitFor(() =>
      expect(client.doesServerSupportUnstableFeature).toHaveBeenCalled(),
    );

    expect(container).toMatchSnapshot();
  });

  it("shows two connections to the same transport, told apart by their server name", async () => {
    const client = createMockMatrixClient();
    const url = "https://sfu.example.org/jwt";
    const consoleError = vi.spyOn(console, "error");

    render(
      <DeveloperSettingsTab
        client={client}
        mediaConnections={[
          mockConnection(url, true, MediaConnectionState.Connected),
          mockConnection(
            url,
            false,
            MediaConnectionState.Connecting,
            undefined,
            "other.org",
          ),
        ]}
        env={{} as unknown as ImportMetaEnv}
        vm={outOfCallDeveloperSettingsTabViewModel}
      />,
    );
    await waitFor(() =>
      expect(client.doesServerSupportUnstableFeature).toHaveBeenCalled(),
    );

    expect(screen.getAllByText(new RegExp(url))).toHaveLength(2);
    expect(screen.getByText(/"serverName": "example.org"/)).toBeInTheDocument();
    expect(screen.getByText(/"serverName": "other.org"/)).toBeInTheDocument();
    const keyWarnings = consoleError.mock.calls.filter(([message]) =>
      String(message).includes("same key"),
    );
    consoleError.mockRestore();
    expect(keyWarnings).toEqual([]);
  });
  describe("custom transport", () => {
    afterEach(() => {
      customTransportSetting.setValue(null);
    });
    const client = {
      doesServerSupportUnstableFeature: vi.fn().mockResolvedValue(true),
      getCrypto: () => ({ getVersion: (): string => "x" }),
      getUserId: () => "@u:hs",
      getDeviceId: () => "DEVICE",
      getDomain: () => "hs",
    } as unknown as MatrixClient;
    it("will not update custom transport without roomId", async () => {
      const user = userEvent.setup();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      const input = screen.getByLabelText("Custom transport JSON");
      await user.clear(input);
      await typeJson(user, input, exampleTransport);

      const saveButton = screen.getByRole("button", { name: "Save" });
      await user.click(saveButton);
      expect(authenticateWithTransport).not.toHaveBeenCalled();

      expect(customTransportSetting.getValue()).toBe(null);
    });
    it("will not update custom transport without text in input", async () => {
      const user = userEvent.setup();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            roomId="#testRoom"
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      const input = screen.getByLabelText("Custom transport JSON");
      await user.clear(input);

      const saveButton = screen.getByRole("button", { name: "Save" });
      await user.click(saveButton);
      expect(authenticateWithTransport).not.toHaveBeenCalled();

      expect(customTransportSetting.getValue()).toBe(null);
    });
    it("will not update custom transport when pressing cancel", async () => {
      const user = userEvent.setup();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            roomId="#testRoom"
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      const input = screen.getByLabelText("Custom transport JSON");
      await user.clear(input);
      await user.type(input, "wss://example.livekit.invalid");

      const cancelButton = screen.getByRole("button", {
        name: "Reset overwrite",
      });
      await user.click(cancelButton);
      expect(authenticateWithTransport).not.toHaveBeenCalled();

      expect(customTransportSetting.getValue()).toBe(null);
    });
    it("will update custom transport", async () => {
      const user = userEvent.setup();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            roomId="#testRoom"
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      const input = screen.getByLabelText("Custom transport JSON");
      await user.clear(input);
      await typeJson(user, input, {
        type: "livekit",
        url: "wss://example.livekit.valid",
      });

      const saveButton = screen.getByRole("button", { name: "Save" });
      await user.click(saveButton);
      expect(authenticateWithTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          transport: { type: "livekit", url: "wss://example.livekit.valid" },
          serverName: "hs",
          roomId: "#testRoom",
          role: "publisher",
        }),
      );

      expect(customTransportSetting.getValue()).toEqual({
        type: "livekit",
        url: "wss://example.livekit.valid",
      });
    });
    it("will show error on unreachable transport", async () => {
      const user = userEvent.setup();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            roomId="#testRoom"
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      const input = screen.getByLabelText("Custom transport JSON");
      await user.clear(input);
      await typeJson(user, input, {
        type: "livekit",
        url: "wss://example.livekit.valid",
      });

      const saveButton = screen.getByRole("button", { name: "Save" });
      (authenticateWithTransport as Mock).mockImplementation(() => {
        throw new Error("Failed to get SFU config");
      });
      await user.click(saveButton);
      expect(
        screen.getByText("invalid transport (did not update)"),
      ).toBeInTheDocument();
      expect(customTransportSetting.getValue()).toBe(null);
    });
  });

  describe("duplicate tiles", () => {
    afterEach(() => {
      duplicateTilesSetting.setValue(0);
    });

    it("sets the number of tile copies, ignoring negative numbers", async () => {
      const user = userEvent.setup();
      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={createMockMatrixClient()}
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );
      const input = screen.getByRole("spinbutton", {
        name: "Number of additional tile copies per participant",
      });

      await user.clear(input);
      await user.type(input, "3");
      expect(duplicateTilesSetting.getValue()).toBe(3);

      fireEvent.change(input, { target: { value: "-1" } });
      expect(duplicateTilesSetting.getValue()).toBe(3);
    });
  });

  describe("enable extended livekit logs", () => {
    afterEach(() => {
      enableExtendedLivekitLogsSetting.setValue(false);
    });

    it("toggles extended livekit logs setting", async () => {
      const user = userEvent.setup();
      const client = createMockMatrixClient();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      const checkbox = screen.getByLabelText("Enable extended livekit logs");

      // Initial state should be unchecked (default false)
      expect(checkbox).not.toBeChecked();
      expect(enableExtendedLivekitLogsSetting.getValue()).toBe(false);

      // Click to enable
      await user.click(checkbox);
      expect(checkbox).toBeChecked();
      expect(enableExtendedLivekitLogsSetting.getValue()).toBe(true);

      // Click to disable
      await user.click(checkbox);
      expect(checkbox).not.toBeChecked();
      expect(enableExtendedLivekitLogsSetting.getValue()).toBe(false);
    });

    it("Use the current setting value on render", () => {
      const client = createMockMatrixClient();

      // Set the value to true before rendering
      enableExtendedLivekitLogsSetting.setValue(true);

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      const checkbox = screen.getByLabelText("Enable extended livekit logs");
      expect(checkbox).toBeChecked();
      expect(enableExtendedLivekitLogsSetting.getValue()).toBe(true);
    });
  });

  describe("matrix rtc mode", () => {
    afterEach(() => {
      matrixRTCModeSetting.setValue(MatrixRTCMode.Compatibility);
      vi.restoreAllMocks();
    });

    function getModeRadios(): {
      compatibility: HTMLInputElement;
      matrix20: HTMLInputElement;
    } {
      return {
        compatibility: screen.getByDisplayValue(
          MatrixRTCMode.Compatibility,
        ) as HTMLInputElement,
        matrix20: screen.getByDisplayValue(
          MatrixRTCMode.Matrix_2_0,
        ) as HTMLInputElement,
      };
    }

    it("radios reflect the localStorage setting when config does not force the mode", async () => {
      mockConfig({});
      matrixRTCModeSetting.setValue(MatrixRTCMode.Compatibility);
      const client = createMockMatrixClient();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      await waitFor(() =>
        expect(client.doesServerSupportUnstableFeature).toHaveBeenCalled(),
      );

      const radios = getModeRadios();
      expect(radios.compatibility).toBeChecked();
      expect(radios.matrix20).not.toBeChecked();
      // None are disabled by config; only Matrix_2_0 may be disabled by sticky-events support.
      expect(radios.compatibility).not.toBeDisabled();
    });

    it.each([MatrixRTCMode.Compatibility, MatrixRTCMode.Matrix_2_0])(
      "disables all radios and shows the config value (%s) as checked when matrix_rtc_mode is set",
      async (configMode) => {
        mockConfig({ matrix_rtc_mode: configMode });
        // Local setting is intentionally different from the config value to
        // prove config wins.
        matrixRTCModeSetting.setValue(
          configMode === MatrixRTCMode.Compatibility
            ? MatrixRTCMode.Matrix_2_0
            : MatrixRTCMode.Compatibility,
        );
        const client = createMockMatrixClient();

        render(
          <TooltipProvider>
            <DeveloperSettingsTab
              client={client}
              env={{} as unknown as ImportMetaEnv}
              vm={outOfCallDeveloperSettingsTabViewModel}
            />
          </TooltipProvider>,
        );

        await waitFor(() =>
          expect(client.doesServerSupportUnstableFeature).toHaveBeenCalled(),
        );

        const radios = getModeRadios();
        expect(radios.compatibility).toBeDisabled();
        expect(radios.matrix20).toBeDisabled();

        const checkedValue = (
          {
            [MatrixRTCMode.Compatibility]: radios.compatibility,
            [MatrixRTCMode.Matrix_2_0]: radios.matrix20,
          } as const
        )[configMode];
        expect(checkedValue).toBeChecked();
      },
    );

    it("shows the compatibility fallback when matrix_2_0 is forced but the homeserver lacks sticky events", async () => {
      mockConfig({ matrix_rtc_mode: MatrixRTCMode.Matrix_2_0 });
      const client = createMockMatrixClient();
      vi.mocked(client.doesServerSupportUnstableFeature).mockResolvedValue(
        false,
      );

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      expect(
        await screen.findByText(/calls fall back to compatibility mode/),
      ).toBeInTheDocument();
      const radios = getModeRadios();
      expect(radios.compatibility).toBeChecked();
      expect(radios.matrix20).not.toBeChecked();
    });

    it("shows no fallback when matrix_2_0 is forced and the homeserver has sticky events", async () => {
      mockConfig({ matrix_rtc_mode: MatrixRTCMode.Matrix_2_0 });
      const client = createMockMatrixClient();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      await waitFor(() =>
        expect(client.doesServerSupportUnstableFeature).toHaveBeenCalled(),
      );
      expect(
        screen.queryByText(/calls fall back to compatibility mode/),
      ).toBeNull();
      expect(getModeRadios().matrix20).toBeChecked();
    });
  });

  describe("KeyRotationStatus", () => {
    it("displays active status when key rotation is not suppressed", async () => {
      const client = createMockMatrixClient();
      const vm = createStaticViewModel<DeveloperSettingsSnapshot>({
        keyRotation: { suppressed: false, participantCount: 5 },
        lowBandwidthMode: null,
      });

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={vm}
          />
        </TooltipProvider>,
      );

      await waitFor(() =>
        expect(
          screen.getByText(/Media key rotation: active \(5 participants\)/),
        ).toBeInTheDocument(),
      );
    });

    it("displays suppressed status when key rotation is suppressed", async () => {
      const client = createMockMatrixClient();
      const vm = createStaticViewModel<DeveloperSettingsSnapshot>({
        keyRotation: { suppressed: true, participantCount: 50 },
        lowBandwidthMode: null,
      });

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={vm}
          />
        </TooltipProvider>,
      );

      await waitFor(() =>
        expect(
          screen.getByText(
            /Media key rotation: suppressed, participant limit reached \(50 participants\)/,
          ),
        ).toBeInTheDocument(),
      );
    });

    it("does not render KeyRotationStatus when not in a call", async () => {
      const client = createMockMatrixClient();

      render(
        <TooltipProvider>
          <DeveloperSettingsTab
            client={client}
            env={{} as unknown as ImportMetaEnv}
            vm={outOfCallDeveloperSettingsTabViewModel}
          />
        </TooltipProvider>,
      );

      await waitFor(() =>
        expect(
          screen.queryByText(/Media key rotation:/),
        ).not.toBeInTheDocument(),
      );
    });
  });
  describe("throw test error", () => {
    it("throws an ElementCallError that the error boundary shows", async () => {
      const user = userEvent.setup();
      const client = createMockMatrixClient();
      const onError = vi.fn();

      render(
        <LeaveToHomeProvider value={vi.fn()}>
          <GroupCallErrorBoundary
            onError={onError}
            recoveryActionHandler={vi.fn()}
          >
            <TooltipProvider>
              <DeveloperSettingsTab
                client={client}
                env={{} as unknown as ImportMetaEnv}
                vm={outOfCallDeveloperSettingsTabViewModel}
              />
            </TooltipProvider>
          </GroupCallErrorBoundary>
        </LeaveToHomeProvider>,
      );

      await user.click(
        screen.getByRole("button", { name: "Throw test error" }),
      );

      expect(await screen.findByText("Something went wrong")).toBeVisible();
      expect(onError).toHaveBeenCalledOnce();
      const error = onError.mock.calls[0][0] as unknown;
      expect(error).toBeInstanceOf(ElementCallError);
      expect((error as ElementCallError).code).toBe(ErrorCode.UNKNOWN_ERROR);
    });
  });
});
