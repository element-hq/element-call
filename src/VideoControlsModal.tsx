/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form, Separator } from "@vector-im/compound-web";
import { type FC, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { DeviceSelection } from "./DeviceSelection";
import { useMediaDevices } from "./MediaDevicesContext";
import { Modal } from "./Modal";
import {
  backgroundEffect as backgroundEffectSetting,
  useSetting,
} from "./settings";
import { type VideoControlsModalViewModel } from "./state/VideoControlsModalViewModel";
import { parseEffect, serializeEffect } from "./tracks/backgroundEffectCatalog";
import { useBackgroundEffects } from "./tracks/BackgroundEffectsContext";
import { useBehavior } from "./useBehavior";

export interface VideoControlsModalProps {
  vm: VideoControlsModalViewModel;
}

export const VideoControlsModal: FC<VideoControlsModalProps> = ({ vm }) => {
  const { t } = useTranslation();
  const open = useBehavior(vm.open$);

  return (
    <Modal
      title={t("common.video_controls")}
      open={open}
      onDismiss={vm.dismiss}
    >
      <VideoControls />
    </Modal>
  );
};

const VideoControls: FC = () => {
  const { t } = useTranslation();
  const devices = useMediaDevices();
  useEffect(() => {
    devices.requestDeviceNames(); // No-op after the first call
  }, [devices]);

  const { supported: effectsSupported } = useBackgroundEffects();
  // The camera menu's setting, of which this control sees only blur.
  const [effect, setEffect] = useSetting(backgroundEffectSetting);
  const blurActive = parseEffect(effect).kind === "blur";

  return (
    <>
      <Form.Root onSubmit={(e) => e.preventDefault()}>
        <DeviceSelection
          device={devices.videoInput}
          title={t("settings.devices.camera")}
          numberedLabel={(n) => t("settings.devices.camera_numbered", { n })}
        />
        <Separator />
        <h4>{t("settings.background_blur_header")}</h4>
        <Form.InlineField
          name="activateBackgroundBlur"
          control={
            <Form.ToggleControl
              checked={blurActive}
              onChange={(b): void =>
                setEffect(
                  serializeEffect({
                    kind: b.target.checked ? "blur" : "none",
                  }),
                )
              }
              disabled={!effectsSupported}
            />
          }
        >
          <Form.Label>{t("settings.background_blur_label")}</Form.Label>
          {!effectsSupported && (
            <Form.HelpMessage>
              {t("settings.blur_not_supported_by_browser")}
            </Form.HelpMessage>
          )}
        </Form.InlineField>
      </Form.Root>
    </>
  );
};
