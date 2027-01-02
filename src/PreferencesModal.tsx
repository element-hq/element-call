/*
Copyright 2026 Element Creations Ltd.
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form, Separator } from "@vector-im/compound-web";
import { useState, type ChangeEvent, type FC } from "react";
import { Trans, useTranslation } from "react-i18next";

import { AnalyticsNotice } from "./analytics/AnalyticsNotice";
import { PosthogAnalytics } from "./analytics/PosthogAnalytics";
import { Modal } from "./Modal";
import styles from "./PreferencesModal.module.css";
import {
  showHandRaisedTimer as showHandRaisedTimerSetting,
  showReactions as showReactionsSetting,
  playReactionsSound as playReactionsSoundSetting,
  poorConnectionHint as poorConnectionHintSetting,
  developerMode as developerModeSetting,
  soundEffectVolume as soundEffectVolumeSetting,
  useSetting,
  useOptInAnalytics,
} from "./settings";
import { Slider } from "./Slider";
import { type PreferencesModalViewModel } from "./state/PreferencesModalViewModel";
import { useBehavior } from "./useBehavior";

export interface PreferencesModalProps {
  vm: PreferencesModalViewModel;
}

export const PreferencesModal: FC<PreferencesModalProps> = ({ vm }) => {
  const { t } = useTranslation();
  const open = useBehavior(vm.open$);

  return (
    <Modal open={open} onDismiss={vm.dismiss} title={t("common.preferences")}>
      <PreferencesForm />
    </Modal>
  );
};

const PreferencesForm: FC = () => {
  const { t } = useTranslation();
  const [showHandRaisedTimer, setShowHandRaisedTimer] = useSetting(
    showHandRaisedTimerSetting,
  );
  const [showReactions, setShowReactions] = useSetting(showReactionsSetting);
  const [playReactionsSound, setPlayReactionSound] = useSetting(
    playReactionsSoundSetting,
  );
  const [poorConnectionHint, setPoorConnectionHint] = useSetting(
    poorConnectionHintSetting,
  );
  const [developerMode, setDeveloperMode] = useSetting(developerModeSetting);
  const [soundVolume, setSoundVolume] = useSetting(soundEffectVolumeSetting);
  const [soundVolumeRaw, setSoundVolumeRaw] = useState(soundVolume);

  const onChangeSetting = (
    e: ChangeEvent<HTMLInputElement>,
    fn: (value: boolean) => void,
  ): void => {
    fn(e.target.checked);
  };

  const [optInAnalytics, setOptInAnalytics] = useOptInAnalytics();
  const optInDescription = (
    <Trans i18nKey="settings.opt_in_description">
      <AnalyticsNotice />
      <br />
      You may withdraw consent by unchecking this box. If you are currently in a
      call, this setting will take effect at the end of the call.
    </Trans>
  );

  // Not offered where the host is responsible for analytics consent: in the
  // embedded package, and wherever analytics are configured that way
  const analyticsConsentField =
    import.meta.env.VITE_PACKAGE === "embedded" ||
    !PosthogAnalytics.instance.consentIsUsers() ? null : (
      <Form.InlineField
        name="optInAnalytics"
        control={
          <Form.CheckboxControl
            aria-label={t("common.analytics")}
            checked={optInAnalytics ?? undefined}
            onChange={(event: ChangeEvent<HTMLInputElement>): void => {
              setOptInAnalytics?.(event.target.checked);
            }}
          />
        }
      >
        <Form.Label>{t("settings.allow_analytics")}</Form.Label>
        <Form.HelpMessage>{optInDescription}</Form.HelpMessage>
      </Form.InlineField>
    );

  return (
    <Form.Root onSubmit={(e) => e.preventDefault()}>
      <Form.InlineField
        name="showHandRaisedTimer"
        control={
          <Form.ToggleControl
            checked={showHandRaisedTimer}
            onChange={(e) => onChangeSetting(e, setShowHandRaisedTimer)}
          />
        }
      >
        <Form.Label>
          {t("settings.preferences_tab.show_hand_raised_timer_label")}
        </Form.Label>
        <Form.HelpMessage>
          {t("settings.preferences_tab.show_hand_raised_timer_description")}
        </Form.HelpMessage>
      </Form.InlineField>
      <Form.InlineField
        name="showReactions"
        control={
          <Form.ToggleControl
            checked={showReactions}
            onChange={(e) => onChangeSetting(e, setShowReactions)}
          />
        }
      >
        <Form.Label>
          {t("settings.preferences_tab.reactions_show_label")}
        </Form.Label>
        <Form.HelpMessage>
          {t("settings.preferences_tab.reactions_show_description")}
        </Form.HelpMessage>
      </Form.InlineField>
      <Form.InlineField
        name="playReactionSound"
        control={
          <Form.ToggleControl
            checked={playReactionsSound}
            onChange={(e) => onChangeSetting(e, setPlayReactionSound)}
          />
        }
      >
        <Form.Label>
          {t("settings.preferences_tab.reactions_play_sound_label")}
        </Form.Label>
        <Form.HelpMessage>
          {t("settings.preferences_tab.reactions_play_sound_description")}
        </Form.HelpMessage>
      </Form.InlineField>
      <Form.InlineField
        name="poorConnectionHint"
        control={
          <Form.ToggleControl
            checked={poorConnectionHint}
            onChange={(e) => onChangeSetting(e, setPoorConnectionHint)}
          />
        }
      >
        <Form.Label>{t("poor_connection.setting_label")}</Form.Label>
        <Form.HelpMessage>
          {t("poor_connection.setting_description")}
        </Form.HelpMessage>
      </Form.InlineField>
      <Form.InlineField
        name="developerSettingsTab"
        control={
          <Form.ToggleControl
            checked={developerMode}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setDeveloperMode(event.target.checked)
            }
          />
        }
      >
        <Form.Label>
          {t("settings.preferences_tab.developer_mode_label")}
        </Form.Label>
        <Form.HelpMessage>
          {t("settings.preferences_tab.developer_mode_label_description")}
        </Form.HelpMessage>
      </Form.InlineField>
      <Separator />
      <Form.Field name="effectVolume">
        <Form.Label>{t("settings.audio_tab.effect_volume_label")}</Form.Label>
        <Slider
          className={styles.slider}
          label={t("video_tile.volume")}
          value={soundVolumeRaw}
          onValueChange={setSoundVolumeRaw}
          onValueCommit={setSoundVolume}
          min={0}
          max={1}
          step={0.01}
        />
        <Form.HelpMessage>
          {t("settings.audio_tab.effect_volume_description")}
        </Form.HelpMessage>
      </Form.Field>
      {analyticsConsentField && (
        <>
          <Separator />
          {analyticsConsentField}
        </>
      )}
    </Form.Root>
  );
};
