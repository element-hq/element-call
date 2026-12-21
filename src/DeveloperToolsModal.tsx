/*
Copyright 2026 Element Creations Ltd.
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { authenticateWithTransport } from "@element-hq/matrixrtc-sdk";
import {
  Button,
  Dropdown,
  Form,
  Heading,
  Separator,
} from "@vector-im/compound-web";
import { UNSTABLE_MSC4354_STICKY_EVENTS } from "matrix-js-sdk";
import { logger } from "matrix-js-sdk/lib/logger";
import { type UnstableLivekitTransport } from "matrix-js-sdk/lib/matrixrtc";
import {
  type ChangeEvent,
  type FC,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Config } from "./config/Config";
import { MatrixRTCMode } from "./config/ConfigOptions";
import styles from "./DeveloperToolsModal.module.css";
import { Modal } from "./Modal.tsx";
import {
  type Setting,
  useSetting,
  duplicateTiles as duplicateTilesSetting,
  debugTileLayout as debugTileLayoutSetting,
  showConnectionStats as showConnectionStatsSetting,
  muteAllAudio as muteAllAudioSetting,
  alwaysShowIphoneEarpiece as alwaysShowIphoneEarpieceSetting,
  matrixRTCMode as matrixRTCModeSetting,
  customTransport as customTransportSetting,
  advancedScreenShare as advancedScreenShareSetting,
  screenShareResolution as screenShareResolutionSetting,
  screenShareFramerate as screenShareFramerateSetting,
  screenShareBitrate as screenShareBitrateSetting,
  screenShareCodec as screenShareCodecSetting,
  advancedCamera as advancedCameraSetting,
  cameraResolution as cameraResolutionSetting,
  cameraFramerate as cameraFramerateSetting,
  cameraBitrate as cameraBitrateSetting,
  cameraCodec as cameraCodecSetting,
  echoCancellationSetting,
  noiseSuppressionSetting,
  autoGainControlSetting,
  type VideoCodec,
  enableExtendedLivekitLogs as enableExtendedLivekitLogsSetting,
} from "./settings";
import { Slider } from "./Slider";
import {
  type KeyRotationInfo,
  type DeveloperToolsModalViewModel,
  type MediaConnectionInfo,
} from "./state/DeveloperToolsModalViewModel.ts";
import { useUrlParams } from "./UrlParams";
import { useBehavior } from "./useBehavior";
import { type ElementCallError, UnknownCallError } from "./utils/errors.ts";

/**
 * Shows whether the call is large enough that MatrixRTC has stopped rotating the media key.
 */
const KeyRotationStatus: FC<{ info: KeyRotationInfo }> = ({ info }) => (
  <p>
    Media key rotation:{" "}
    {info.suppressed
      ? `suppressed, participant limit reached (${info.participantCount} participants)`
      : `active (${info.participantCount} participants)`}
  </p>
);

export interface DeveloperToolsModalProps {
  vm: DeveloperToolsModalViewModel;
}

export const DeveloperToolsModal: FC<DeveloperToolsModalProps> = ({ vm }) => {
  const { t } = useTranslation();
  const open = useBehavior(vm.open$);
  const mediaConnections = useBehavior(vm.mediaConnections$);
  const keyRotation = useBehavior(vm.keyRotation$);
  const [duplicateTiles, setDuplicateTiles] = useSetting(duplicateTilesSetting);
  const [debugTileLayout, setDebugTileLayout] = useSetting(
    debugTileLayoutSetting,
  );

  // null until the homeserver has answered
  const [stickyEventsSupported, setStickyEventsSupported] = useState<
    boolean | null
  >(null);
  useEffect(() => {
    vm.client
      .doesServerSupportUnstableFeature(UNSTABLE_MSC4354_STICKY_EVENTS)
      .then((result) => {
        setStickyEventsSupported(result);
      })
      .catch((ex) => {
        logger.warn("Failed to check if sticky events are supported", ex);
        // As the call does
        setStickyEventsSupported(false);
      });
  }, [vm.client]);

  const [matrixRTCMode, setMatrixRTCMode] = useSetting(matrixRTCModeSetting);
  const matrixRTCModeRadioGroup = useId();
  const onMatrixRTCModeChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      setMatrixRTCMode(e.target.value as MatrixRTCMode);
    },
    [setMatrixRTCMode],
  );
  const configMatrixRTCMode = Config.get().matrix_rtc_mode as
    | MatrixRTCMode
    | undefined;
  const matrixRTCModeForced = configMatrixRTCMode !== undefined;
  // The call joins in compatibility mode instead, see `rtcParticipationOptions`
  const stickyFallback =
    configMatrixRTCMode === MatrixRTCMode.Matrix_2_0 &&
    stickyEventsSupported === false;
  const effectiveMatrixRTCMode = stickyFallback
    ? MatrixRTCMode.Compatibility
    : (configMatrixRTCMode ?? matrixRTCMode);

  const [showConnectionStats, setShowConnectionStats] = useSetting(
    showConnectionStatsSetting,
  );

  const [alwaysShowIphoneEarpiece, setAlwaysShowIphoneEarpiece] = useSetting(
    alwaysShowIphoneEarpieceSetting,
  );

  const [enableExtendedLivekitLogs, setEnableExtendedLivekitLogs] = useSetting(
    enableExtendedLivekitLogsSetting,
  );

  const [customTransportUpdateError, setCustomTransportUpdateError] = useState<
    string | null
  >(null);
  const [customTransport, setCustomTransport] = useSetting(
    customTransportSetting,
  );
  const [customTransportTextBuffer, setCustomTransportTextBuffer] = useState(
    () => transportText(customTransport),
  );
  useEffect(() => {
    setCustomTransportTextBuffer(transportText(customTransport));
  }, [customTransport]);

  const [muteAllAudio, setMuteAllAudio] = useSetting(muteAllAudioSetting);

  const urlParams = useUrlParams();

  // An error thrown from a click handler never reaches an error boundary, so
  // the button only records it and the next render throws it instead.
  const [errorToThrow, setErrorToThrow] = useState<ElementCallError | null>(
    null,
  );
  const throwTestError = useCallback(
    () =>
      setErrorToThrow(
        new UnknownCallError(
          new Error("Test error thrown from the developer settings"),
        ),
      ),
    [],
  );
  if (errorToThrow !== null) throw errorToThrow;

  const MediaQualitySettings: React.FC<{
    id: string;
    header: string;
    toggleLabel: string;
    description: string;
    toggleSetting: Setting<boolean>;
    resolutionSetting: Setting<string>;
    framerateSetting: Setting<number>;
    bitrateSetting: Setting<number>;
    codecSetting: Setting<VideoCodec>;
    resolutionOptions: { value: string; label: string }[];
    bitrateRange: { min: number; max: number; step: number };
  }> = ({
    id,
    header,
    toggleLabel,
    description,
    toggleSetting,
    resolutionSetting,
    framerateSetting,
    bitrateSetting,
    codecSetting,
    resolutionOptions,
    bitrateRange,
  }): ReactNode => {
    const [advancedEnabled, setAdvancedEnabled] = useSetting(toggleSetting);
    const [resolution, setResolution] = useSetting(resolutionSetting);
    const [framerate, setFramerate] = useSetting(framerateSetting);
    const [framerateRaw, setFramerateRaw] = useState(framerate);
    const [bitrate, setBitrate] = useSetting(bitrateSetting);
    const [bitrateRaw, setBitrateRaw] = useState(bitrate);
    const [codec, setCodec] = useSetting(codecSetting);

    return (
      <>
        <h4>{header}</h4>
        <Form.Root onSubmit={(e) => e.preventDefault()}>
          <Form.InlineField
            name={`${id}Toggle`}
            control={
              <Form.CheckboxControl
                checked={advancedEnabled}
                onChange={(e): void => setAdvancedEnabled(e.target.checked)}
              />
            }
          >
            <Form.Label>{toggleLabel}</Form.Label>
            <Form.HelpMessage>{description}</Form.HelpMessage>
          </Form.InlineField>
        </Form.Root>
        {advancedEnabled && (
          <>
            <Form.Field name="resolution">
              <Dropdown
                label={t("settings.resolution_label", "Resolution")}
                value={resolution}
                onValueChange={(opt): void => setResolution(opt)}
                values={resolutionOptions.map((opt) => opt.value)}
                renderItem={(opt) =>
                  resolutionOptions.find(({ value }) => value === opt)!.label
                }
              />
            </Form.Field>
            <Form.Field name="framerate">
              <Form.Label>
                {t("settings.framerate_label", "Framerate")}: {framerateRaw} fps
              </Form.Label>
              <Slider
                label={t("settings.framerate_label", "Framerate")}
                value={framerateRaw}
                onValueChange={setFramerateRaw}
                onValueCommit={setFramerate}
                min={5}
                max={60}
                step={5}
                tooltipFormatter={(v): string => `${v} fps`}
              />
            </Form.Field>
            <Form.Field name="bitrate">
              <label>
                {t("settings.bitrate_label", "Bitrate")}:{" "}
                {(bitrateRaw / 1_000_000).toFixed(1)} Mbps
              </label>
              <Slider
                label={t("settings.bitrate_label", "Bitrate")}
                value={bitrateRaw}
                onValueChange={setBitrateRaw}
                onValueCommit={setBitrate}
                min={bitrateRange.min}
                max={bitrateRange.max}
                step={bitrateRange.step}
                tooltipFormatter={(v): string =>
                  `${(v / 1_000_000).toFixed(1)} Mbps`
                }
              />
            </Form.Field>
            <Form.Field name="codec">
              <Dropdown
                label={t("settings.codec_label", "Codec")}
                value={codec}
                onValueChange={(codec): void => setCodec(codec)}
                values={["vp8", "vp9", "h264", "av1"]}
                renderItem={(codec) => {
                  switch (codec) {
                    case "vp8":
                      return "VP8";
                    case "vp9":
                      return "VP9";
                    case "h264":
                      return "H.264";
                    case "av1":
                      return "AV1";
                  }
                }}
              />
            </Form.Field>
          </>
        )}
      </>
    );
  };

  const AudioProcessingSettings: React.FC = (): ReactNode => {
    const [echoCancellation, setEchoCancellation] = useSetting(
      echoCancellationSetting,
    );
    const [noiseSuppression, setNoiseSuppression] = useSetting(
      noiseSuppressionSetting,
    );
    const [autoGainControl, setAutoGainControl] = useSetting(
      autoGainControlSetting,
    );

    return (
      <>
        <h4>{t("settings.audio_processing_header", "Audio processing")}</h4>
        <p>
          {t(
            "settings.audio_processing_description",
            "Changes apply on next call join.",
          )}
        </p>
        <Form.Root onSubmit={(e) => e.preventDefault()}>
          <Form.InlineField
            name="echoCancellation"
            control={
              <Form.CheckboxControl
                checked={echoCancellation}
                onChange={(e): void => setEchoCancellation(e.target.checked)}
              />
            }
          >
            <Form.Label>
              {t("settings.echo_cancellation_label", "Echo cancellation")}
            </Form.Label>
          </Form.InlineField>
          <Form.InlineField
            name="noiseSuppression"
            control={
              <Form.CheckboxControl
                checked={noiseSuppression}
                onChange={(e): void => setNoiseSuppression(e.target.checked)}
              />
            }
          >
            <Form.Label>
              {t("settings.noise_suppression_label", "Noise suppression")}
            </Form.Label>
          </Form.InlineField>
          <Form.InlineField
            name="autoGainControl"
            control={
              <Form.CheckboxControl
                checked={autoGainControl}
                onChange={(e): void => setAutoGainControl(e.target.checked)}
              />
            }
          >
            <Form.Label>
              {t("settings.auto_gain_control_label", "Automatic gain control")}
            </Form.Label>
          </Form.InlineField>
        </Form.Root>
      </>
    );
  };

  return (
    <Modal open={open} onDismiss={vm.dismiss} title={t("developer_mode.title")}>
      <p>
        {t("developer_mode.hostname", {
          hostname: vm.hostname || "unknown",
        })}
      </p>
      <p>
        {t("version", {
          productName: import.meta.env.VITE_PRODUCT_NAME || "Element Call",
          version: vm.version,
        })}
      </p>
      <p>
        {t("developer_mode.crypto_version", {
          version: vm.client.getCrypto()?.getVersion() || "unknown",
        })}
      </p>
      <p>
        {t("developer_mode.matrix_id", {
          id: vm.client.getUserId() || "unknown",
        })}
      </p>
      <p>
        {t("developer_mode.device_id", {
          id: vm.client.getDeviceId() || "unknown",
        })}
      </p>
      {keyRotation && <KeyRotationStatus info={keyRotation} />}
      <Separator />
      <Form.Root onSubmit={(e) => e.preventDefault()}>
        <Form.Field name="duplicateTiles">
          <Form.Label>{t("developer_mode.duplicate_tiles_label")}</Form.Label>
          <Form.TextControl
            type="number"
            value={duplicateTiles.toString()}
            min={0}
            onChange={useCallback(
              (event: ChangeEvent<HTMLInputElement>): void => {
                const value = event.target.valueAsNumber;
                if (value < 0) {
                  return;
                }
                setDuplicateTiles(Number.isNaN(value) ? 0 : value);
              },
              [setDuplicateTiles],
            )}
          />
        </Form.Field>
        <Form.InlineField
          name="debugTileLayout"
          control={
            <Form.CheckboxControl
              checked={debugTileLayout}
              onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                setDebugTileLayout(event.target.checked)
              }
            />
          }
        >
          <Form.Label>{t("developer_mode.debug_tile_layout_label")}</Form.Label>
        </Form.InlineField>
        <Form.InlineField
          name="showConnectionStats"
          control={
            <Form.CheckboxControl
              checked={!!showConnectionStats}
              onChange={useCallback(
                (event: ChangeEvent<HTMLInputElement>): void => {
                  setShowConnectionStats(event.target.checked);
                },
                [setShowConnectionStats],
              )}
            />
          }
        >
          <Form.Label>{t("developer_mode.show_connection_stats")}</Form.Label>
        </Form.InlineField>
        <Form.InlineField
          name="muteAllAudio"
          control={
            <Form.CheckboxControl
              checked={muteAllAudio}
              onChange={useCallback(
                (event: ChangeEvent<HTMLInputElement>): void => {
                  setMuteAllAudio(event.target.checked);
                },
                [setMuteAllAudio],
              )}
            />
          }
        >
          <Form.Label>{t("developer_mode.mute_all_audio")}</Form.Label>
        </Form.InlineField>
        <Form.InlineField
          name="alwaysShowIphoneEarpiece"
          control={
            <Form.CheckboxControl
              checked={alwaysShowIphoneEarpiece}
              onChange={useCallback(
                (event: ChangeEvent<HTMLInputElement>): void => {
                  setAlwaysShowIphoneEarpiece(event.target.checked);
                },
                [setAlwaysShowIphoneEarpiece],
              )}
            />
          }
        >
          <Form.Label>
            {t("developer_mode.always_show_iphone_earpiece")}
          </Form.Label>
        </Form.InlineField>
        <Form.InlineField
          name="enableLivekitExtendedLogs"
          control={
            <Form.CheckboxControl
              checked={enableExtendedLivekitLogs}
              onChange={useCallback(
                (event: ChangeEvent<HTMLInputElement>): void => {
                  setEnableExtendedLivekitLogs(event.target.checked);
                },
                [setEnableExtendedLivekitLogs],
              )}
            />
          }
        >
          <Form.Label>Enable extended livekit logs</Form.Label>
        </Form.InlineField>
      </Form.Root>
      <Form.EditInPlace
        onSubmit={(e) => e.preventDefault()}
        helpLabel={
          customTransport === null
            ? t("developer_mode.custom_transport.from_config")
            : t("developer_mode.custom_transport.current") +
              JSON.stringify(customTransport)
        }
        label={t("developer_mode.custom_transport.label")}
        saveButtonLabel={t("developer_mode.custom_transport.save")}
        savingLabel={t("developer_mode.custom_transport.saving")}
        cancelButtonLabel={t("developer_mode.custom_transport.reset")}
        onSave={async (): Promise<void> => {
          if (vm.roomId === undefined || customTransportTextBuffer === "") {
            setCustomTransport(null);
            return;
          }

          try {
            const userId = vm.client.getUserId();
            const deviceId = vm.client.getDeviceId();
            const serverName = vm.client.getDomain();

            if (userId === null || deviceId === null || serverName === null) {
              throw new Error("Invalid user, device ID or server name");
            }
            const transport = JSON.parse(customTransportTextBuffer);
            // Validate the transport by attempting to get a token for it
            await authenticateWithTransport({
              client: vm.client,
              membership: { userId, deviceId, memberId: "" },
              transport,
              serverName: transport.server_name ?? serverName,
              roomId: vm.roomId,
              slotId: "org.example.fake-slot#room",
              role: "publisher",
              logger,
            });
            setCustomTransportUpdateError(null);
            setCustomTransport(transport);
          } catch {
            setCustomTransportUpdateError("invalid transport (did not update)");
          }
        }}
        value={customTransportTextBuffer}
        onChange={useCallback(
          (event: ChangeEvent<HTMLInputElement>): void => {
            setCustomTransportTextBuffer(event.target.value);
          },
          [setCustomTransportTextBuffer],
        )}
        onCancel={() => setCustomTransport(null)}
        serverInvalid={customTransportUpdateError !== null}
      >
        {customTransportUpdateError !== null && (
          <Form.ErrorMessage>{customTransportUpdateError}</Form.ErrorMessage>
        )}
      </Form.EditInPlace>
      <Separator />
      <Heading as="h3" type="body" weight="semibold" size="lg">
        {t("developer_mode.matrixRTCMode.title")}
      </Heading>
      {matrixRTCModeForced && <p>Your deployment overrides the mode.</p>}
      {stickyFallback && (
        <p>
          Your homeserver does not support sticky events (MSC4354), so calls
          fall back to compatibility mode.
        </p>
      )}
      <Form.Root onSubmit={(e) => e.preventDefault()}>
        <Form.InlineField
          name={matrixRTCModeRadioGroup}
          control={
            <Form.RadioControl
              checked={effectiveMatrixRTCMode === MatrixRTCMode.Compatibility}
              value={MatrixRTCMode.Compatibility}
              disabled={matrixRTCModeForced}
              onChange={onMatrixRTCModeChange}
            />
          }
        >
          <Form.Label>
            {t("developer_mode.matrixRTCMode.Comptibility.label")}
          </Form.Label>
          <Form.HelpMessage>
            {t("developer_mode.matrixRTCMode.Comptibility.description")}
          </Form.HelpMessage>
        </Form.InlineField>
        <Form.InlineField
          name={matrixRTCModeRadioGroup}
          control={
            <Form.RadioControl
              checked={effectiveMatrixRTCMode === MatrixRTCMode.Matrix_2_0}
              value={MatrixRTCMode.Matrix_2_0}
              disabled={matrixRTCModeForced || stickyEventsSupported !== true}
              onChange={onMatrixRTCModeChange}
            />
          }
        >
          <Form.Label>
            {t("developer_mode.matrixRTCMode.Matrix_2_0.label")}
          </Form.Label>
          <Form.HelpMessage>
            {t("developer_mode.matrixRTCMode.Matrix_2_0.description")}
          </Form.HelpMessage>
        </Form.InlineField>
      </Form.Root>
      {mediaConnections?.map(({ connection, local }) => {
        const key = JSON.stringify({
          transport: connection.transport,
          serverName: connection.serverName,
        });
        return (
          <MediaConnectionBox key={key} connection={connection} local={local} />
        );
      })}
      <Separator />
      <MediaQualitySettings
        id="camera"
        header={t("settings.camera_header", "Camera quality")}
        toggleLabel={t(
          "settings.advanced_camera_label",
          "Advanced camera settings",
        )}
        description={t(
          "settings.advanced_camera_description",
          "Configure resolution, framerate, bitrate, and codec for camera video. Changes apply on next call join.",
        )}
        toggleSetting={advancedCameraSetting}
        resolutionSetting={cameraResolutionSetting}
        framerateSetting={cameraFramerateSetting}
        bitrateSetting={cameraBitrateSetting}
        codecSetting={cameraCodecSetting}
        resolutionOptions={[
          { value: "640x360", label: "360p" },
          { value: "960x540", label: "540p" },
          { value: "1280x720", label: "720p" },
          { value: "1920x1080", label: "1080p" },
          { value: "2560x1440", label: "1440p" },
        ]}
        bitrateRange={{ min: 200_000, max: 8_000_000, step: 100_000 }}
      />
      <Separator />
      <MediaQualitySettings
        id="screenShare"
        header={t("settings.screen_share_header", "Screen sharing")}
        toggleLabel={t(
          "settings.advanced_screen_share_label",
          "Advanced screen share settings",
        )}
        description={t(
          "settings.advanced_screen_share_description",
          "Configure resolution, framerate, bitrate, and codec for screen sharing",
        )}
        toggleSetting={advancedScreenShareSetting}
        resolutionSetting={screenShareResolutionSetting}
        framerateSetting={screenShareFramerateSetting}
        bitrateSetting={screenShareBitrateSetting}
        codecSetting={screenShareCodecSetting}
        resolutionOptions={[
          { value: "1024x576", label: "576p" },
          { value: "1280x720", label: "720p" },
          { value: "1920x1080", label: "1080p" },
          { value: "2560x1440", label: "1440p" },
          { value: "3840x2160", label: "4K" },
        ]}
        bitrateRange={{ min: 500_000, max: 15_000_000, step: 500_000 }}
      />
      <Separator />
      <AudioProcessingSettings />
      <Separator />
      <Button kind="secondary" destructive onClick={throwTestError}>
        {t("developer_mode.throw_error_button")}
      </Button>
      <Separator />
      <p>{t("developer_mode.environment_variables")}</p>
      <pre className={styles.pre}>
        {JSON.stringify(import.meta.env, null, 2)}
      </pre>
      <p>{t("developer_mode.url_params")}</p>
      <pre className={styles.pre}>{JSON.stringify(urlParams, null, 2)}</pre>
    </Modal>
  );
};

/** The text shown in the custom transport field for a given setting value. */
function transportText(transport: UnstableLivekitTransport | null): string {
  return transport === null ? "" : JSON.stringify(transport);
}

const MediaConnectionBox: FC<MediaConnectionInfo> = ({
  connection: { transport, serverName, state, resolved },
  local,
}) => {
  const { t } = useTranslation();
  return (
    <div className={styles.livekit_room_box}>
      <h4>
        {t("developer_mode.livekit_sfu", { url: JSON.stringify(transport) })}
      </h4>
      <p>
        {t("developer_mode.livekit_server_info")}({local ? "local" : "remote"})
      </p>
      <pre className={styles.pre}>
        {JSON.stringify(
          {
            serverName,
            state: state instanceof Error ? `error: ${state.message}` : state,
            resolved: resolved && {
              ...resolved,
              token: resolved.token && "<redacted>",
            },
          },
          null,
          2,
        )}
      </pre>
    </div>
  );
};
