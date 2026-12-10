/*
Copyright 2021-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form } from "@vector-im/compound-web";
import { type FC, type FormEvent, useCallback, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useNavigate, useLocation } from "react-router-dom";
import useMeasure from "react-use-measure";

import { PosthogAnalytics } from "../analytics/PosthogAnalytics";
import { Link } from "../button/Link";
import { useClient } from "../ClientContext";
import { Config } from "../config/Config";
import Logo from "../icons/LogoLarge.svg?react";
import { TranslatedError } from "../TranslatedError";
import { usePageTitle } from "../usePageTitle";
import styles from "./LoginPage.module.css";
import { useInteractiveLogin } from "./useInteractiveLogin";

export const LoginPage: FC = () => {
  const { t } = useTranslation();
  usePageTitle(t("login_title"));

  const { client, setClient } = useClient();
  const login = useInteractiveLogin(client);
  const homeserver = Config.defaultHomeserverUrl(); // TODO: Make this configurable
  const [usernamePrefixRef, usernamePrefixBounds] = useMeasure();
  const [usernameSuffixRef, usernameSuffixBounds] = useMeasure();
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error>();

  // TODO: Handle hitting login page with authenticated client

  const onSubmitLoginForm = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setLoading(true);

      if (!homeserver || !usernameRef.current || !passwordRef.current) {
        setError(Error("Login parameters are undefined"));
        setLoading(false);
        return;
      }

      login(homeserver, usernameRef.current.value, passwordRef.current.value)
        .then(async ([client, session]) => {
          if (!setClient) {
            return;
          }

          setClient(client, session);

          const locationState = location.state;
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          if (locationState && locationState.from) {
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            await navigate(locationState.from);
          } else {
            await navigate("/");
          }
          PosthogAnalytics.instance.eventLogin.track();
        })
        .catch((error) => {
          setError(error);
          setLoading(false);
        });
    },
    [login, location, navigate, homeserver, setClient],
  );

  return (
    <>
      <div className={styles.container}>
        <div className={styles.content}>
          <div className={styles.formContainer}>
            <Logo width="auto" height="auto" className={styles.logo} />

            <h2>{t("log_in")}</h2>
            <h4>{t("login_subheading")}</h4>
            <Form.Root onSubmit={onSubmitLoginForm}>
              <Form.Field name="username">
                <Form.Label>{t("common.username")}</Form.Label>
                <div className={styles.username}>
                  <span ref={usernamePrefixRef}>@</span>
                  <Form.TextControl
                    ref={usernameRef}
                    autoCorrect="off"
                    autoCapitalize="none"
                    data-testid="login_username"
                    style={{
                      // Pad the input so that the prefix and suffix can be
                      // positioned on top of it
                      paddingInlineStart: usernamePrefixBounds.width,
                      paddingInlineEnd: usernameSuffixBounds.width,
                    }}
                  />
                  <span ref={usernameSuffixRef}>
                    :{Config.defaultServerName()}
                  </span>
                </div>
              </Form.Field>
              <Form.Field name="password">
                <Form.Label>{t("common.password")}</Form.Label>
                <Form.PasswordControl
                  ref={passwordRef}
                  data-testid="login_password"
                />
              </Form.Field>
              {error && (
                <Form.Field name="error">
                  <Form.ErrorMessage>
                    {error instanceof TranslatedError
                      ? error.translatedMessage
                      : error.message}
                  </Form.ErrorMessage>
                </Form.Field>
              )}
              <Form.Submit disabled={loading} data-testid="login_login">
                {loading ? t("logging_in") : t("login_title")}
              </Form.Submit>
            </Form.Root>
          </div>
          <div className={styles.authLinks}>
            <p>{t("login_auth_links_prompt")}</p>
            <p>
              <Trans i18nKey="login_auth_links">
                <Link to="/register">Create an account</Link>
                {" Or "}
                <Link to="/">Access as a guest</Link>
              </Trans>
            </p>
          </div>
        </div>
      </div>
    </>
  );
};
