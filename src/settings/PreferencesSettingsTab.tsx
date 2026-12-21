/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  CheckboxControl,
  HelpMessage,
  InlineField,
  Label,
  Root as Form,
  Text,
} from "@vector-im/compound-web";
import { type ChangeEvent, type FC } from "react";
import { useTranslation } from "react-i18next";

import {
  showHandRaisedTimer as showHandRaisedTimerSetting,
  showReactions as showReactionsSetting,
  playReactionsSound as playReactionsSoundSetting,
  poorConnectionHint as poorConnectionHintSetting,
  developerMode as developerModeSetting,
  useSetting,
} from "./settings";

export const PreferencesSettingsTab: FC = () => {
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

  const onChangeSetting = (
    e: ChangeEvent<HTMLInputElement>,
    fn: (value: boolean) => void,
  ): void => {
    fn(e.target.checked);
  };

  const [developerMode, setDeveloperMode] = useSetting(developerModeSetting);

  return (
    <div>
      <Text>{t("settings.preferences_tab.introduction")}</Text>
      <Form>
        <InlineField
          name="showHandRaisedTimer"
          control={
            <CheckboxControl
              checked={showHandRaisedTimer}
              onChange={(e) => onChangeSetting(e, setShowHandRaisedTimer)}
            />
          }
        >
          <Label>
            {t("settings.preferences_tab.show_hand_raised_timer_label")}
          </Label>
          <HelpMessage>
            {t("settings.preferences_tab.show_hand_raised_timer_description")}
          </HelpMessage>
        </InlineField>
        <InlineField
          name="showReactions"
          control={
            <CheckboxControl
              checked={showReactions}
              onChange={(e) => onChangeSetting(e, setShowReactions)}
            />
          }
        >
          <Label>{t("settings.preferences_tab.reactions_show_label")}</Label>
          <HelpMessage>
            {t("settings.preferences_tab.reactions_show_description")}
          </HelpMessage>
        </InlineField>
        <InlineField
          name="playReactionSound"
          control={
            <CheckboxControl
              checked={playReactionsSound}
              onChange={(e) => onChangeSetting(e, setPlayReactionSound)}
            />
          }
        >
          <Label>
            {t("settings.preferences_tab.reactions_play_sound_label")}
          </Label>
          <HelpMessage>
            {t("settings.preferences_tab.reactions_play_sound_description")}
          </HelpMessage>
        </InlineField>
        <InlineField
          name="poorConnectionHint"
          control={
            <CheckboxControl
              checked={poorConnectionHint}
              onChange={(e) => onChangeSetting(e, setPoorConnectionHint)}
            />
          }
        >
          <Label>{t("poor_connection.setting_label")}</Label>
          <HelpMessage>{t("poor_connection.setting_description")}</HelpMessage>
        </InlineField>
        <InlineField
          name="developerSettingsTab"
          control={
            <CheckboxControl
              checked={developerMode}
              onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                setDeveloperMode(event.target.checked)
              }
            />
          }
        >
          <Label>{t("settings.preferences_tab.developer_mode_label")}</Label>
          <HelpMessage>
            {t("settings.preferences_tab.developer_mode_label_description")}
          </HelpMessage>
        </InlineField>
      </Form>
    </div>
  );
};
