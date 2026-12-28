/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form, Heading, Text } from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/lib/logger";
import { secureRandomString } from "matrix-js-sdk/lib/randomstring";
import { type FC, useCallback, useState, type FormEventHandler } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { AnalyticsNotice } from "../analytics/AnalyticsNotice";
import { generateRandomName } from "../auth/generateRandomName";
import { useRecaptcha } from "../auth/useRecaptcha";
import { useRegistrationTerms } from "../auth/useRegistrationTerms";
import { ExternalLink, Link } from "../button/Link";
import { Config } from "../config/Config";
import { E2eeType } from "../e2ee/e2eeType";
import { Header, HeaderLogo, LeftNav } from "../Header";
import { ErrorMessage } from "../input/ErrorMessage";
import { useOptInAnalytics } from "../settings";
import { type ClientManager } from "../state/ClientSession";
import { useUrlParams } from "../UrlParams";
import {
  createRoom,
  getRelativeRoomUrl,
  roomAliasLocalpartFromRoomName,
  sanitiseRoomNameInput,
} from "../utils/matrix";
import commonStyles from "./common.module.css";
import { JoinExistingCallModal } from "./JoinExistingCallModal";
import styles from "./UnauthenticatedView.module.css";

interface Props {
  clientManager: ClientManager;
}

export const UnauthenticatedView: FC<Props> = ({ clientManager }) => {
  const { register } = clientManager;
  const { header } = useUrlParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error>();
  const [optInAnalytics] = useOptInAnalytics();
  const { recaptchaKey } = useRegistrationTerms();
  const { execute, reset, recaptchaId } = useRecaptcha(recaptchaKey);

  const [joinExistingCallModalOpen, setJoinExistingCallModalOpen] =
    useState(false);
  const onDismissJoinExistingCallModal = useCallback(
    () => setJoinExistingCallModalOpen(false),
    [setJoinExistingCallModalOpen],
  );
  const [onFinished, setOnFinished] = useState<() => void>();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const onSubmit: FormEventHandler<HTMLFormElement> = useCallback(
    (e) => {
      e.preventDefault();
      const data = new FormData(e.target as HTMLFormElement);
      const roomName = sanitiseRoomNameInput(data.get("callName") as string);
      const displayName = data.get("displayName") as string;

      async function submit(): Promise<void> {
        setError(undefined);
        setLoading(true);
        const recaptchaResponse = await execute();
        const userName = generateRandomName();
        // Signed in only once the call exists too: this view is replaced the
        // moment the session has a user, and the call is what they came for
        const { client, setSignedIn } = await register(
          userName,
          secureRandomString(16),
          displayName,
          recaptchaResponse,
          true,
        );

        let createRoomResult;
        try {
          createRoomResult = await createRoom(
            client,
            roomName,
            E2eeType.SHARED_KEY,
          );
        } catch (error) {
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          if (error.errcode === "M_ROOM_IN_USE") {
            // Wrapped once more, as a bare function would be taken for an updater
            setOnFinished(() => () => {
              setSignedIn();
              const aliasLocalpart = roomAliasLocalpartFromRoomName(roomName);
              navigate(`/${aliasLocalpart}`)?.catch((error) => {
                logger.error("Failed to navigate to alias localpart", error);
              });
            });

            setLoading(false);
            setJoinExistingCallModalOpen(true);
            return;
          } else {
            throw error;
          }
        }

        if (!createRoomResult.password)
          throw new Error("Failed to create room with shared secret");

        setSignedIn();
        await navigate(
          getRelativeRoomUrl(
            createRoomResult.roomId,
            { kind: E2eeType.SHARED_KEY, secret: createRoomResult.password },
            roomName,
          ),
        );
      }

      submit().catch((error) => {
        logger.error(error);
        setLoading(false);
        setError(error);
        reset();
      });
    },
    [register, reset, execute, navigate, setJoinExistingCallModalOpen],
  );

  return (
    <>
      <div className={commonStyles.container}>
        {header === "standard" && (
          <Header>
            <LeftNav>
              <HeaderLogo />
            </LeftNav>
          </Header>
        )}
        <main className={commonStyles.main}>
          <HeaderLogo className={commonStyles.logo} />
          <Heading size="lg" weight="semibold">
            {t("start_new_call")}
          </Heading>
          <Form.Root className={styles.form} onSubmit={onSubmit}>
            <Form.Field name="callName">
              <Form.Label>{t("call_name")}</Form.Label>
              <Form.TextControl
                required
                autoComplete="off"
                data-testid="home_callName"
              />
            </Form.Field>
            <Form.Field name="displayName">
              <Form.Label>{t("common.display_name")}</Form.Label>
              <Form.TextControl
                name="displayName"
                required
                data-testid="home_displayName"
                autoComplete="off"
              />
            </Form.Field>
            {optInAnalytics === null && (
              <Text size="sm" className={styles.notice}>
                <AnalyticsNotice />
              </Text>
            )}
            <Text size="sm" className={styles.notice}>
              <Trans i18nKey="unauthenticated_view_ssla_caption">
                By clicking "Go", you agree to our{" "}
                <ExternalLink href={Config.get().ssla}>
                  Software and Services License Agreement (SSLA)
                </ExternalLink>
              </Trans>
            </Text>
            {error && (
              <Form.Field name="error">
                <ErrorMessage error={error} />
              </Form.Field>
            )}
            <Form.Submit size="lg" disabled={loading} data-testid="home_go">
              {loading ? t("common.loading") : t("action.go")}
            </Form.Submit>
            <div id={recaptchaId} />
          </Form.Root>
        </main>
        <footer className={styles.footer}>
          <Text className={styles.login}>
            <Link to="/login" data-testid="home_login">
              {t("unauthenticated_view_login_button")}
            </Link>
          </Text>
          <Text>
            <Trans i18nKey="unauthenticated_view_body">
              Not registered yet?{" "}
              <Link to="/register" data-testid="home_register">
                Create an account
              </Link>
            </Trans>
          </Text>
        </footer>
      </div>
      {onFinished && (
        <JoinExistingCallModal
          onJoin={onFinished}
          open={joinExistingCallModalOpen}
          onDismiss={onDismissJoinExistingCallModal}
        />
      )}
    </>
  );
};
