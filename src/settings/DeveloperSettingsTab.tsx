/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  authenticateWithTransport,
  type BackendConnection,
} from "@element-hq/matrixrtc-sdk";
import { Button, Form, Heading, Separator } from "@vector-im/compound-web";
import {
  UNSTABLE_MSC4354_STICKY_EVENTS,
  type MatrixClient,
} from "matrix-js-sdk";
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

import { Config } from "../config/Config";
import { MatrixRTCMode } from "../config/ConfigOptions";
import { Slider } from "../Slider";
import { type ViewModel } from "../state/ViewModel.ts";
import { useUrlParams } from "../UrlParams";
import { useBehavior } from "../useBehavior";
import { type ElementCallError, UnknownCallError } from "../utils/errors.ts";
import styles from "./DeveloperSettingsTab.module.css";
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
import settingsStyles from "./SettingsModal.module.css";

/**
 * The state of MatrixRTC's media key rotation.
 */
/** One media connection, as the panel shows it. */
export interface MediaConnectionInfo {
  connection: BackendConnection;
  /** Whether this is the connection the local member publishes on. */
  local: boolean;
}

export interface KeyRotationInfo {
  /** Whether the call is large enough that MatrixRTC has stopped rotating the media key. */
  suppressed: boolean;
  participantCount: number;
}

/** The Low bandwidth mode switch, which the settings show in the Video tab. */
export interface LowBandwidthModeSwitch {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

/**
 * The Snapshot combines all fields the developer settings tab needs from the
 * surrounding call. Everything else in this tab is read from the settings store
 * or the environment directly.
 */
export interface DeveloperSettingsSnapshot {
  /** The media key rotation state, or `null` when we are not in a call. */
  keyRotation: KeyRotationInfo | null;
  /** The Low bandwidth mode switch, or `null` when we are not in a call. */
  lowBandwidthMode: LowBandwidthModeSwitch | null;
}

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

export type DeveloperSettingsClientParts = Pick<
  MatrixClient,
  | "doesServerSupportUnstableFeature"
  | "getCrypto"
  | "getUserId"
  | "getDeviceId"
  | "getDomain"
  // To authenticate with a transport
  | "getLivekitToken"
  | "getOpenIdToken"
>;

interface Props {
  client: DeveloperSettingsClientParts;
  roomId?: string;
  /** The media connections the participation holds, while in a call. */
  mediaConnections?: MediaConnectionInfo[];
  env: ImportMetaEnv;
  vm: ViewModel<DeveloperSettingsSnapshot>;
}

export const DeveloperSettingsTab: FC<Props> = ({
  client,
  mediaConnections,
  roomId,
  env,
  vm,
}) => {
  const { t } = useTranslation();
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
    client
      .doesServerSupportUnstableFeature(UNSTABLE_MSC4354_STICKY_EVENTS)
      .then((result) => {
        setStickyEventsSupported(result);
      })
      .catch((ex) => {
        logger.warn("Failed to check if sticky events are supported", ex);
        // As the call does
        setStickyEventsSupported(false);
      });
  }, [client]);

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
            <div className={settingsStyles.volumeSlider}>
              <label htmlFor={`${id}Resolution`}>
                {t("settings.resolution_label", "Resolution")}
              </label>
              <select
                id={`${id}Resolution`}
                value={resolution}
                onChange={(e): void => setResolution(e.target.value)}
              >
                {resolutionOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={settingsStyles.volumeSlider}>
              <label>
                {t("settings.framerate_label", "Framerate")}
                {": "}
                <span className={settingsStyles.settingValue}>
                  {framerateRaw} fps
                </span>
              </label>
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
            </div>
            <div className={settingsStyles.volumeSlider}>
              <label>
                {t("settings.bitrate_label", "Bitrate")}
                {": "}
                <span className={settingsStyles.settingValue}>
                  {(bitrateRaw / 1_000_000).toFixed(1)} Mbps
                </span>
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
            </div>
            <div className={settingsStyles.volumeSlider}>
              <label htmlFor={`${id}Codec`}>
                {t("settings.codec_label", "Codec")}
              </label>
              <select
                id={`${id}Codec`}
                value={codec}
                onChange={(e): void => setCodec(e.target.value as VideoCodec)}
              >
                <option value="vp8">VP8</option>
                <option value="vp9">VP9</option>
                <option value="h264">H.264</option>
                <option value="av1">AV1</option>
              </select>
            </div>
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
    <>
      <p>
        {t("developer_mode.hostname", {
          hostname: window.location.hostname || "unknown",
        })}
      </p>
      <p>
        {t("version", {
          productName: import.meta.env.VITE_PRODUCT_NAME || "Element Call",
          version: import.meta.env.VITE_APP_VERSION || "dev",
        })}
      </p>
      <p>
        {t("developer_mode.crypto_version", {
          version: client.getCrypto()?.getVersion() || "unknown",
        })}
      </p>
      <p>
        {t("developer_mode.matrix_id", {
          id: client.getUserId() || "unknown",
        })}
      </p>
      <p>
        {t("developer_mode.device_id", {
          id: client.getDeviceId() || "unknown",
        })}
      </p>
      {keyRotation !== null && <KeyRotationStatus info={keyRotation} />}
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
        onSave={useCallback(async (): Promise<void> => {
          if (roomId === undefined || customTransportTextBuffer === "") {
            setCustomTransport(null);
            return;
          }

          try {
            const userId = client.getUserId();
            const deviceId = client.getDeviceId();
            const serverName = client.getDomain();

            if (userId === null || deviceId === null || serverName === null) {
              throw new Error("Invalid user, device ID or server name");
            }
            const transport = JSON.parse(customTransportTextBuffer);
            // Validate the transport by attempting to get a token for it
            await authenticateWithTransport({
              client,
              membership: { userId, deviceId, memberId: "" },
              transport,
              serverName: transport.server_name ?? serverName,
              roomId,
              slotId: "org.example.fake-slot#room",
              role: "publisher",
              logger,
            });
            setCustomTransportUpdateError(null);
            setCustomTransport(transport);
          } catch {
            setCustomTransportUpdateError("invalid transport (did not update)");
          }
        }, [customTransportTextBuffer, setCustomTransport, client, roomId])}
        value={customTransportTextBuffer}
        onChange={useCallback(
          (event: ChangeEvent<HTMLInputElement>): void => {
            setCustomTransportTextBuffer(event.target.value);
          },
          [setCustomTransportTextBuffer],
        )}
        onCancel={useCallback(() => {
          setCustomTransport(null);
        }, [setCustomTransport])}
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
      {mediaConnections?.map(({ connection, local }, index) => (
        <MediaConnectionBox
          // The transport alone is not unique: the backend holds one
          // connection per homeserver it authenticates the same transport on
          key={index}
          connection={connection}
          local={local}
        />
      ))}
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
      <pre className={styles.pre}>{JSON.stringify(env, null, 2)}</pre>
      <p>{t("developer_mode.url_params")}</p>
      <pre className={styles.pre}>{JSON.stringify(urlParams, null, 2)}</pre>
    </>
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
