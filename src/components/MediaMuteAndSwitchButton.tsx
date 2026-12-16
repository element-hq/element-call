/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  ChevronUpIcon,
  ChevronDownIcon,
  InfoIcon,
  SpinnerIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import {
  Alert,
  Button,
  InlineSpinner,
  Menu,
  MenuItem,
  MenuScrollArea,
  MenuScrollSection,
  RadioInput,
} from "@vector-im/compound-web";
import classNames from "classnames";
import {
  useCallback,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FC,
  useEffect,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { distinctUntilChanged, map } from "rxjs";

import { MicButton, type Unavailable, VideoButton } from "../button";
import { useMediaDevices } from "../MediaDevicesContext";
import { useRootElement } from "../RootElementContext";
import {
  type AudioOutputDeviceLabel,
  type DeviceLabel,
} from "../state/MediaDevices";
import { observeElementSize$ } from "../utils/elementSize";
import {
  BackgroundEffectGrid,
  type BackgroundEffectGridItem,
} from "./BackgroundEffectGrid";
import styles from "./MediaMuteAndSwitchButton.module.css";
import { LiveMicrophoneLevelMeter } from "./MicrophoneLevelMeter";
import { NoPermissionPopover } from "./NoPermissionPopover";

export interface MenuOptions {
  label: DeviceLabel | AudioOutputDeviceLabel;
  id: string;
}

export interface MediaMuteAndSwitchButtonProps {
  size?: "md" | "lg";
  /** If the Mute button is enabled */
  enabled?: boolean;
  /** Callback if the mute button is clicked */
  onMuteClick?: () => void;
  /** The mute button itself. */
  muteButtonRef?: Ref<HTMLButtonElement>;
  /** Why the mute button can't turn the device on, explained instead. Camera only. */
  unavailable?: Unavailable;
  /**
   * Set while the app may not use the device: the mute button is badged and
   * opens a popover saying so, instead of turning the device on.
   */
  permissionDenied?: { onUpdateSettings: (() => void) | undefined };
  /** True while mute/unmute operation is syncing. */
  busy?: boolean;
  iconsAndLabels: "video" | "audio";
  /** The options available for the media device selector modal */
  options?: MenuOptions[];
  /** The option that will currently be rendered as the selected option */
  selectedOption?: string;
  /** Output (speaker) devices. Audio menu only. */
  outputOptions?: MenuOptions[];
  /** The output option currently rendered as selected */
  selectedOutputOption?: string;
  /** Picks an output device. Undefined disables the speaker section. */
  onSelectOutput?: (id: string) => void;
  /** Camera menu only. None or an empty list leaves the section out. */
  backgroundEffects?: BackgroundEffectGridItem[];
  selectedBackgroundEffect?: string;
  /** Undefined where effects can't run: all but no effect are disabled. */
  onSelectBackgroundEffect?: (id: string) => void;
  /** What the user should know before choosing an effect, if anything. */
  backgroundEffectNotice?: string;
  /** Whether the first effect chosen is still being prepared. */
  backgroundEffectSettling?: boolean;
  /** Called with the file chosen from the add tile. Omit to leave it out. */
  onAddBackgroundImage?: (file: File) => void;
  /** Removes a removable effect, unless it is the selected one. */
  onRemoveBackgroundEffect?: (id: string) => void;
  /** Why the last file offered couldn't be used, if it couldn't. */
  backgroundImageRefusal?: string;
  /** Called as the refusal is closed, or the menu showing it. */
  onDismissBackgroundImageRefusal?: () => void;
  /** The user's own camera, shown at the top of the camera menu. */
  selfPreview?: ReactNode;
  /**
   * For any toggle and option this method will be called.
   * So toggles need to be implemented by listening here and setting the right toggle item to `enabled`
   */
  onSelect?: (id: string) => void;
}

/** Id of the placeholder "Default" row, shown when the platform lists no outputs. */
const DEFAULT_OUTPUT_ID = "default";

/** Largest share of the call area's height the device list may take. */
const LIST_SHARE_OF_CALL = 0.6;

/** Smallest device list height in px, so a short call still shows more than one device. */
const MIN_LIST_HEIGHT = 160;

/** The menu's width as its stylesheet sets it, to place the preview before
    the menu is drawn. */
const MENU_WIDTH = 296;

/** Space kept between the menu and the call area's sides. */
const MENU_MARGIN = 16;

/** Below the preview, as its stylesheet draws it. */
const PREVIEW_GAP = 12;

export const MediaMuteAndSwitchButton: FC<MediaMuteAndSwitchButtonProps> = ({
  size,
  enabled,
  busy,
  onMuteClick,
  muteButtonRef,
  unavailable,
  permissionDenied,
  iconsAndLabels,
  options,
  selectedOption,
  outputOptions,
  selectedOutputOption,
  onSelectOutput,
  backgroundEffects,
  selectedBackgroundEffect,
  onSelectBackgroundEffect,
  backgroundEffectNotice,
  backgroundEffectSettling,
  onAddBackgroundImage,
  onRemoveBackgroundEffect,
  backgroundImageRefusal,
  onDismissBackgroundImageRefusal,
  selfPreview,
  onSelect,
}) => {
  // Requested but not yet selected. Keyed by kind too, since Chrome uses
  // "default" for both an input and an output.
  const [plannedSelection, setPlannedSelection] = useState<{
    kind: "input" | "output";
    id: string;
  } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [noPermissionOpen, setNoPermissionOpen] = useState(false);
  // The file picker takes the focus, which the menu reads as a click
  // elsewhere; it is held open until the picker is done.
  const choosingFile = useRef(false);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const onOpenChange = useCallback(
    (open: boolean): void => {
      if (!open && choosingFile.current) return;
      setMenuOpen(open);
      if (!open) {
        // Drop a request that never arrived.
        setPlannedSelection(null);
        // A refusal is about the attempt that caused it.
        onDismissBackgroundImageRefusal?.();
      }
    },
    [onDismissBackgroundImageRefusal],
  );
  // Scrolled to as it appears, as the list may be scrolled away from it.
  const scrollIntoView = useCallback((element: HTMLElement | null): void => {
    element?.scrollIntoView({ block: "nearest" });
  }, []);
  const watchFileInput = useCallback(
    (input: HTMLInputElement | null): (() => void) | undefined => {
      fileInput.current = input;
      if (input === null) return;
      // Dismissing the picker fires cancel, which React doesn't type.
      const done = (): void => {
        choosingFile.current = false;
      };
      input.addEventListener("cancel", done);
      return (): void => input.removeEventListener("cancel", done);
    },
    [],
  );
  const isBusy = busy ?? false;
  const { t } = useTranslation();
  const devices = useMediaDevices();
  const noticeId = useId();

  /**
   * Records on the menu whether the keyboard or the pointer moved focus, for
   * the focus ring. `:focus-visible` can't tell: Radix focuses whatever the
   * pointer is over. Listened for on the menu, not the document, so a second
   * Element Call on the page doesn't answer for this one.
   */
  const trackFocusSource = useCallback(
    (list: HTMLDivElement | null): (() => void) | undefined => {
      const menu = list?.closest<HTMLElement>('[role="menu"]');
      if (menu === null || menu === undefined) return;
      const record = (source: "keyboard" | "pointer"): void => {
        menu.dataset.focusSource = source;
      };
      record("pointer");
      const usedKeyboard = (): void => record("keyboard");
      const usedPointer = (): void => record("pointer");
      menu.addEventListener("keydown", usedKeyboard, true);
      menu.addEventListener("pointermove", usedPointer, true);
      return (): void => {
        menu.removeEventListener("keydown", usedKeyboard, true);
        menu.removeEventListener("pointermove", usedPointer, true);
      };
    },
    [],
  );

  // Measured on the call area: CSS can't size the portalled menu against it.
  const rootElement = useRootElement();
  const [listShare, setListShare] = useState<number>();
  const [previewBlock, setPreviewBlock] = useState(0);
  useEffect(() => {
    if (!menuOpen) return;
    // Followed, since a host can resize the call while the menu is open.
    const subscription = observeElementSize$(rootElement)
      .pipe(
        map(({ width, height }) => ({
          height: Math.round(height * LIST_SHARE_OF_CALL),
          width: Math.min(MENU_WIDTH, Math.round(width - 2 * MENU_MARGIN)),
        })),
        distinctUntilChanged(
          (a, b) => a.height === b.height && a.width === b.width,
        ),
      )
      .subscribe(({ height, width }) => {
        setListShare(height);
        setPreviewBlock(Math.round((width * 9) / 16) + PREVIEW_GAP);
      });
    return (): void => subscription.unsubscribe();
  }, [menuOpen, rootElement]);

  // Paid for out of the list's share, so a preview makes the menu no taller.
  const hasPreview =
    iconsAndLabels === "video" &&
    selfPreview !== undefined &&
    listShare !== undefined;
  const previewPinned =
    hasPreview && listShare - previewBlock >= MIN_LIST_HEIGHT;
  const listMaxHeight =
    listShare === undefined
      ? undefined
      : Math.max(
          MIN_LIST_HEIGHT,
          listShare - (previewPinned ? previewBlock : 0),
        );
  const preview = hasPreview && (
    <div
      aria-hidden
      className={classNames(styles.selfPreview, {
        [styles.selfPreviewPinned]: previewPinned,
      })}
    >
      {backgroundEffectSettling ? <InlineSpinner size={32} /> : selfPreview}
    </div>
  );

  useEffect(() => {
    if (menuOpen) devices.requestDeviceNames(); // No-op after the first call
  }, [menuOpen, devices]);

  const audioMeter = iconsAndLabels === "audio" && (
    <LiveMicrophoneLevelMeter
      deviceId={selectedOption}
      // Only while open, so the microphone isn't held all call.
      active={menuOpen}
    />
  );
  const MuteButton = audioMeter ? MicButton : VideoButton;
  const muteButton = (
    <MuteButton
      ref={muteButtonRef}
      size={size}
      enabled={enabled ?? false}
      busy={isBusy}
      // While denied, the popover's own handler opens it.
      onClick={
        permissionDenied
          ? undefined
          : (e): void => {
              onMuteClick?.();
              e.preventDefault();
              e.stopPropagation();
            }
      }
      disabled={isBusy || onMuteClick === undefined}
      unavailable={audioMeter ? undefined : unavailable}
      permissionDenied={permissionDenied !== undefined}
      data-testid={audioMeter ? "incall_mute" : "incall_videomute"}
    />
  );
  const button = permissionDenied ? (
    <NoPermissionPopover
      device={iconsAndLabels === "video" ? "camera" : "microphone"}
      trigger={muteButton}
      open={noPermissionOpen}
      onOpenChange={setNoPermissionOpen}
      onUpdateSettings={permissionDenied.onUpdateSettings}
    />
  ) : (
    muteButton
  );

  const showEffects =
    iconsAndLabels === "video" && (backgroundEffects?.length ?? 0) > 0;

  let optionsButtonLabel: string;
  let menuTitle: string;
  let numberedLabel: (number: number) => string;
  switch (iconsAndLabels) {
    case "video":
      optionsButtonLabel = t("settings.devices.camera");
      menuTitle = t("settings.devices.camera_source");
      numberedLabel = (n): string =>
        t("settings.devices.camera_numbered", { n });
      break;
    case "audio":
      optionsButtonLabel = t("settings.devices.microphone");
      menuTitle = t("settings.devices.mic_source");
      numberedLabel = (n): string =>
        t("settings.devices.microphone_numbered", { n });
      break;
  }

  const labelText = (
    label: MenuOptions["label"],
    numbered: (n: number) => string,
  ): string => {
    switch (label.type) {
      case "name":
        return label.name;
      case "number":
        return numbered(label.number);
      case "default":
        return label.name === null
          ? t("settings.devices.default")
          : t("settings.devices.default_named_plain", { name: label.name });
      case "speaker":
        return t("settings.devices.loudspeaker");
      case "earpiece":
        return t("settings.devices.handset");
    }
  };

  // Nothing can be picked while a requested device is on offer but not yet
  // selected, so a second request can't overtake it.
  const plannedOutput = plannedSelection?.kind === "output";
  const selectedOfPlannedKind = plannedOutput
    ? selectedOutputOption
    : selectedOption;
  const offeredOfPlannedKind = plannedOutput ? outputOptions : options;
  const settling =
    plannedSelection !== null &&
    plannedSelection.id !== selectedOfPlannedKind &&
    offeredOfPlannedKind?.some(({ id }) => id === plannedSelection.id) === true;

  // Safari lists no outputs: show a disabled, selected Default rather than an
  // empty section.
  const noOutputsListed = outputOptions?.length === 0;
  const speakerOptions: MenuOptions[] | undefined = noOutputsListed
    ? [{ id: DEFAULT_OUTPUT_ID, label: { type: "default", name: null } }]
    : outputOptions;
  const selectedSpeaker = noOutputsListed
    ? DEFAULT_OUTPUT_ID
    : selectedOutputOption;

  const deviceItems = (
    kind: "input" | "output",
    items: MenuOptions[] | undefined,
    selected: string | undefined,
    select: ((id: string) => void) | undefined,
    numbered: (n: number) => string,
  ): ReactElement[] => {
    const list = items ?? [];
    // Disabled rather than hidden, so the menu keeps its shape.
    const disabled = select === undefined || list.length <= 1 || settling;
    return list.map(({ label, id }) => (
      <MenuItem
        // A radio input may not sit inside a button.
        as="div"
        disabled={disabled}
        label={labelText(label, numbered)}
        Icon={
          // Inert, not aria-hidden: aria-hidden alone leaves it focusable.
          <span inert>
            <RadioInput
              checked={selected === id}
              disabled={disabled}
              // Not readOnly, which mutes the selected fill. The item handles
              // the click.
              onChange={(): void => {}}
            />
          </span>
        }
        onSelect={(e) => {
          e.preventDefault();
          if (id === selected) return;
          setPlannedSelection({ kind, id });
          select?.(id);
        }}
        key={id}
        role="menuitemradio"
        aria-checked={selected === id}
      >
        {selected !== id &&
          plannedSelection?.kind === kind &&
          plannedSelection.id === id && (
            <SpinnerIcon
              width={24}
              height={24}
              className={styles.rotate}
              aria-label={t("settings.devices.activating")}
            />
          )}
      </MenuItem>
    ));
  };

  return (
    <div
      className={classNames({
        [styles.container]: true,
        [styles.containerOpen]: menuOpen,
      })}
    >
      {/* The mute button lives inside */}
      {button}
      {onAddBackgroundImage !== undefined && (
        <input
          ref={watchFileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Cleared, so the same file can be chosen twice in a row.
            e.target.value = "";
            choosingFile.current = false;
            if (file) onAddBackgroundImage(file);
          }}
        />
      )}
      <Menu
        className={styles.menu}
        // Named for screen readers only: each section has its own heading.
        title={menuTitle}
        showTitle={false}
        open={menuOpen}
        onOpenChange={onOpenChange}
        side="top"
        collisionBoundary={rootElement}
        collisionPadding={MENU_MARGIN}
        trigger={
          <Button
            iconOnly
            className={classNames({
              [styles.menuButton]: true,
              [styles.chevronIconOpen]: menuOpen,
            })}
            Icon={menuOpen ? ChevronUpIcon : ChevronDownIcon}
            kind={"tertiary"}
            size={size}
            aria-label={optionsButtonLabel}
          />
        }
      >
        {previewPinned && preview}
        <MenuScrollArea
          ref={trackFocusSource}
          className={classNames(styles.deviceList, {
            [styles.deviceListLeadsWithPreview]: hasPreview && !previewPinned,
          })}
          data-testid="device-list"
          style={
            {
              "--device-list-max-height":
                listMaxHeight === undefined ? undefined : `${listMaxHeight}px`,
            } as CSSProperties
          }
        >
          {hasPreview && !previewPinned && preview}
          {audioMeter && speakerOptions && (
            <MenuScrollSection title={t("settings.devices.speaker")}>
              {deviceItems(
                "output",
                speakerOptions,
                selectedSpeaker,
                onSelectOutput,
                (n) => t("settings.devices.speaker_numbered", { n }),
              )}
            </MenuScrollSection>
          )}
          <MenuScrollSection
            title={optionsButtonLabel}
            stickyBottomItem={audioMeter}
          >
            {deviceItems(
              "input",
              options,
              selectedOption,
              onSelect,
              numberedLabel,
            )}
          </MenuScrollSection>
          {showEffects && (
            <MenuScrollSection title={t("settings.background_effects_header")}>
              <BackgroundEffectGrid
                effects={backgroundEffects ?? []}
                selected={selectedBackgroundEffect}
                onSelect={onSelectBackgroundEffect}
                settling={backgroundEffectSettling}
                describedBy={
                  backgroundEffectNotice === undefined ? undefined : noticeId
                }
                onAdd={
                  onAddBackgroundImage === undefined
                    ? undefined
                    : (): void => {
                        choosingFile.current = true;
                        fileInput.current?.click();
                      }
                }
                addLabel={t("action.add_background_image")}
                onRemove={onRemoveBackgroundEffect}
                removeLabel={t("action.remove")}
              />
              {/* In the list, so the menu grows no taller for it. */}
              {backgroundImageRefusal !== undefined && (
                <div
                  ref={scrollIntoView}
                  role="none"
                  className={styles.refusal}
                >
                  <Alert
                    type="critical"
                    title={backgroundImageRefusal}
                    onClose={onDismissBackgroundImageRefusal}
                  />
                </div>
              )}
              {backgroundImageRefusal === undefined &&
                backgroundEffectNotice !== undefined && (
                  <div id={noticeId} role="none" className={styles.notice}>
                    <InfoIcon width={20} height={20} />
                    <span>{backgroundEffectNotice}</span>
                  </div>
                )}
            </MenuScrollSection>
          )}
        </MenuScrollArea>
      </Menu>
    </div>
  );
};
