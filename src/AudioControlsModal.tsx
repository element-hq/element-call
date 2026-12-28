/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form } from "@vector-im/compound-web";
import { type FC, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { DeviceSelection } from "./DeviceSelection";
import { useMediaDevices } from "./MediaDevicesContext";
import { Modal } from "./Modal";
import { type AudioControlsModalViewModel } from "./state/AudioControlsModalViewModel";
import { useBehavior } from "./useBehavior";

export interface AudioControlsModalProps {
  vm: AudioControlsModalViewModel;
}

export const AudioControlsModal: FC<AudioControlsModalProps> = ({ vm }) => {
  if (vm.type === "native_picker") return;
  return <AudioControlsModalInner vm={vm} />;
};

export interface AudioControlsModalInnerProps {
  vm: AudioControlsModalViewModel & { type: "modal" };
}

export const AudioControlsModalInner: FC<AudioControlsModalInnerProps> = ({
  vm,
}) => {
  const { t } = useTranslation();
  const open = useBehavior(vm.open$);

  return (
    <Modal
      title={t("common.audio_controls")}
      open={open}
      onDismiss={vm.dismiss}
    >
      <AudioControls vm={vm} />
    </Modal>
  );
};

const AudioControls: FC<AudioControlsModalInnerProps> = ({ vm }) => {
  const { t } = useTranslation();
  const devices = useMediaDevices();
  useEffect(() => {
    devices.requestDeviceNames(); // No-op after the first call
  }, [devices]);

  // For controlled devices, we will not show the input section:
  // Controlled media devices are used on mobile platforms, where input and output are grouped into
  // a single device. These are called "headset" or "speaker" (or similar) but contain both input and output.
  // On EC, we decided that it is less confusing for the user if they see those options in the output section
  // rather than the input section.
  return (
    <Form.Root onSubmit={(e) => e.preventDefault()}>
      {!vm.controlledAudioDevices && (
        <DeviceSelection
          device={devices.audioInput}
          title={t("settings.devices.microphone")}
          numberedLabel={(n) =>
            t("settings.devices.microphone_numbered", { n })
          }
        />
      )}
      <DeviceSelection
        device={devices.audioOutput}
        title={t("settings.devices.speaker")}
        numberedLabel={(n) => t("settings.devices.speaker_numbered", { n })}
      />
    </Form.Root>
  );
};
