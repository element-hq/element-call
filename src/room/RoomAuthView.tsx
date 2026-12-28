/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form, Heading, Text } from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/lib/logger";
import { type FC, useCallback, useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

import { useRegisterPasswordlessUser } from "../auth/useRegisterPasswordlessUser";
import { ExternalLink, Link } from "../button/Link";
import { Config } from "../config/Config";
import { LoadingPage } from "../FullScreenView";
import { Header, HeaderLogo, LeftNav } from "../Header";
import { ErrorMessage } from "../input/ErrorMessage";
import { type ClientManager } from "../state/ClientSession";
import { useUrlParams } from "../UrlParams";
import styles from "./RoomAuthView.module.css";

interface Props {
  clientManager: ClientManager;
}

/**
 * Registers the user the URL names, if it names one, and asks for a display
 * name otherwise or when that fails.
 */
export const RoomAuthView: FC<Props> = ({ clientManager }) => {
  const { displayName: urlDisplayName } = useUrlParams();
  const [registeringFromUrl, setRegisteringFromUrl] = useState(
    Boolean(urlDisplayName),
  );
  const { registerPasswordlessUser } =
    useRegisterPasswordlessUser(clientManager);

  // `registerPasswordlessUser` changes identity once the homeserver's recaptcha
  // key arrives, which must not register the user a second time
  const attempted = useRef(false);
  useEffect(() => {
    if (!urlDisplayName || attempted.current) return;
    attempted.current = true;
    registerPasswordlessUser(urlDisplayName)
      .catch((e) => {
        logger.error("Failed to register passwordless user", e);
      })
      .finally(() => {
        setRegisteringFromUrl(false);
      });
  }, [urlDisplayName, registerPasswordlessUser]);

  // The form is mounted only now, with a registration hook of its own: the
  // recaptcha challenge is rendered once, into an element that has to be in
  // the document at that moment, which the form's is not while this loads.
  return registeringFromUrl ? (
    <LoadingPage />
  ) : (
    <RoomAuthForm clientManager={clientManager} />
  );
};

const RoomAuthForm: FC<Props> = ({ clientManager }) => {
  const { header } = useUrlParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error>();

  const { registerPasswordlessUser, recaptchaId } =
    useRegisterPasswordlessUser(clientManager);

  const onSubmit = useCallback(
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    (e) => {
      e.preventDefault();
      setLoading(true);

      const data = new FormData(e.target);
      const dataForDisplayName = data.get("displayName");
      const displayName =
        typeof dataForDisplayName === "string" ? dataForDisplayName : "";

      registerPasswordlessUser(displayName).catch((error) => {
        logger.error("Failed to register passwordless user", e);
        setLoading(false);
        setError(error);
      });
    },
    [registerPasswordlessUser],
  );

  const { t } = useTranslation();
  const location = useLocation();

  return (
    <>
      {header === "standard" && (
        <Header>
          <LeftNav>
            <HeaderLogo />
          </LeftNav>
        </Header>
      )}
      <div className={styles.container}>
        <main className={styles.main}>
          <Heading size="xl" weight="semibold" className={styles.headline}>
            {t("lobby.join_as_guest")}
          </Heading>
          <Form.Root className={styles.form} onSubmit={onSubmit}>
            <Form.Field name="displayName">
              <Form.Label>{t("common.display_name")}</Form.Label>
              <Form.TextControl
                data-testid="joincall_displayName"
                required
                autoComplete="off"
              />
            </Form.Field>
            <Text size="sm">
              <Trans i18nKey="room_auth_view_ssla_caption">
                By clicking "Join call now", you agree to our{" "}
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
            <Form.Submit
              size="lg"
              disabled={loading}
              data-testid="joincall_joincall"
            >
              {loading
                ? t("common.loading")
                : t("room_auth_view_continue_button")}
            </Form.Submit>
            <div id={recaptchaId} />
          </Form.Root>
        </main>
        <Text className={styles.footer}>
          <Link to="/login" state={{ from: location }}>
            {t("unauthenticated_view_login_button")}
          </Link>
        </Text>
      </div>
    </>
  );
};
