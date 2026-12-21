/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, type Ref, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { type DescribedUnavailable, MicButton, VideoButton } from "../button";
import { useBehavior } from "../useBehavior";
import { type MediaMenuViewModel } from "./MediaMenuViewModel";
import { MediaMuteAndSwitchButton } from "./MediaMuteAndSwitchButton";
import { NoPermissionPopover } from "./NoPermissionPopover";
import { SelfPreview } from "./SelfPreview";

interface Props {
  vm: MediaMenuViewModel;
  kind: "audio" | "video";
  size: "md" | "lg";
  /** The mute button itself. */
  buttonRef?: Ref<HTMLButtonElement>;
}

/**
 * The microphone's or the camera's mute button: with a menu to pick the
 * device while there are devices to offer, a plain mute button otherwise.
 */
export const MediaMenuButton: FC<Props> = ({ vm, kind, size, buttonRef }) => {
  const { t } = useTranslation();
  const enabled = useBehavior(vm.enabled$);
  const busy = useBehavior(vm.busy$);
  const toggle = useBehavior(vm.toggle$);
  const unavailableReason = useBehavior(vm.unavailableReason$);
  const openPermissionSettings = useBehavior(vm.openPermissionSettings$);
  const [noPermissionOpen, setNoPermissionOpen] = useState(false);
  const options = useBehavior(vm.options$);
  const selected = useBehavior(vm.selected$);
  const select = useBehavior(vm.select$);
  const outputOptions = useBehavior(vm.outputOptions$);
  const selectedOutput = useBehavior(vm.selectedOutput$);
  const selectOutput = useBehavior(vm.selectOutput$);
  const backgroundEffect = useBehavior(vm.backgroundEffect$);
  const backgroundEffects = useBehavior(vm.backgroundEffects$);
  const notice = useBehavior(vm.backgroundEffectNotice$);
  const settling = useBehavior(vm.backgroundEffectSettling$);
  const refusal = useBehavior(vm.backgroundImageRefusal$);
  const selectBackgroundEffect = useBehavior(vm.selectBackgroundEffect$);
  const addBackgroundImage = useBehavior(vm.addBackgroundImage$);
  const removeBackgroundEffect = useBehavior(vm.removeBackgroundEffect$);
  const cameraTrack = useBehavior(vm.cameraTrack$);

  const testId = kind === "audio" ? "incall_mute" : "incall_videomute";

  const noticeText = useMemo(() => {
    switch (notice) {
      case undefined:
        return undefined;
      case "unavailable":
        return t("background_effects.unavailable");
      case "slow":
        return t("background_effects.slow");
    }
  }, [notice, t]);
  const refusalText = useMemo(() => {
    switch (refusal?.reason) {
      case undefined:
        return undefined;
      case "not-an-image":
        return t("error.background_not_an_image");
      case "animated":
        return t("error.background_animated");
      case "undecodable":
        return t("error.background_undecodable");
      case "not-kept":
        return t("error.background_not_kept");
    }
  }, [refusal, t]);

  const unavailable: DescribedUnavailable | undefined =
    unavailableReason === "lowBandwidthMode"
      ? {
          reason: "described",
          description: t("low_bandwidth_mode.camera_unavailable"),
        }
      : undefined;
  const permissionDenied =
    unavailableReason === "permissionDenied"
      ? { onUpdateSettings: openPermissionSettings }
      : undefined;

  if (options.length === 0) {
    const PlainButton = kind === "audio" ? MicButton : VideoButton;
    const plainButton = (
      <PlainButton
        ref={buttonRef}
        size={size}
        enabled={enabled}
        busy={busy}
        // While denied, the popover's own handler opens it.
        onClick={permissionDenied ? undefined : toggle}
        disabled={busy || toggle === undefined}
        unavailable={
          permissionDenied ? { reason: "permissionDenied" } : unavailable
        }
        data-testid={testId}
      />
    );
    return permissionDenied ? (
      <NoPermissionPopover
        device={kind === "audio" ? "microphone" : "camera"}
        trigger={plainButton}
        open={noPermissionOpen}
        onOpenChange={setNoPermissionOpen}
        onUpdateSettings={permissionDenied.onUpdateSettings}
      />
    ) : (
      plainButton
    );
  }

  return kind === "audio" ? (
    <MediaMuteAndSwitchButton
      size={size}
      iconsAndLabels="audio"
      enabled={enabled}
      busy={busy}
      onMuteClick={toggle}
      permissionDenied={permissionDenied}
      data-testid={testId}
      options={options}
      selectedOption={selected}
      onSelect={select}
      outputOptions={outputOptions}
      selectedOutputOption={selectedOutput}
      onSelectOutput={selectOutput}
    />
  ) : (
    <MediaMuteAndSwitchButton
      size={size}
      iconsAndLabels="video"
      muteButtonRef={buttonRef}
      enabled={enabled}
      busy={busy}
      onMuteClick={toggle}
      unavailable={unavailable}
      permissionDenied={permissionDenied}
      options={options}
      selectedOption={selected}
      onSelect={select}
      backgroundEffects={backgroundEffects}
      selectedBackgroundEffect={backgroundEffect}
      onSelectBackgroundEffect={selectBackgroundEffect}
      backgroundEffectSettling={settling}
      onAddBackgroundImage={addBackgroundImage}
      onRemoveBackgroundEffect={removeBackgroundEffect}
      selfPreview={<SelfPreview track={cameraTrack} />}
      backgroundImageRefusal={refusalText}
      onDismissBackgroundImageRefusal={refusal?.dismiss}
      backgroundEffectNotice={noticeText}
    />
  );
};
