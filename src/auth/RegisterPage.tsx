/*
Copyright 2021-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { captureException } from "@sentry/react";
import { Form, Text } from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/lib/logger";
import { sleep } from "matrix-js-sdk/lib/utils";
import {
  type ChangeEvent,
  type FC,
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";
import { useNavigate, useLocation } from "react-router-dom";
import useMeasure from "react-use-measure";

import { PosthogAnalytics } from "../analytics/PosthogAnalytics";
import { ExternalLink, Link } from "../button/Link";
import { useClientLegacy } from "../ClientContext";
import { Config } from "../config/Config";
import { LoadingPage } from "../FullScreenView";
import Logo from "../icons/LogoLarge.svg?react";
import { TranslatedError } from "../TranslatedError";
import { usePageTitle } from "../usePageTitle";
import styles from "./LoginPage.module.css";
import { useInteractiveRegistration } from "./useInteractiveRegistration";
import { useRecaptcha } from "./useRecaptcha";

export const RegisterPage: FC = () => {
  const { t } = useTranslation();
  usePageTitle(t("action.register"));

  const { loading, authenticated, passwordlessUser, client, setClient } =
    useClientLegacy();

  const [usernamePrefixRef, usernamePrefixBounds] = useMeasure();
  const [usernameSuffixRef, usernameSuffixBounds] = useMeasure();
  const confirmPasswordRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState<Error>();
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [passwordMismatch, setPasswordMismatch] = useState(false);
  const { recaptchaKey, register } = useInteractiveRegistration(client);
  const { execute, reset, recaptchaId } = useRecaptcha(recaptchaKey);

  const onSubmitRegisterForm = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const data = new FormData(e.target as HTMLFormElement);
      const username = data.get("username") as string;
      const password = data.get("password") as string;
      const passwordConfirmation = data.get("passwordConfirmation") as string;

      if (password !== passwordConfirmation) {
        setPasswordMismatch(true);
        return;
      }

      const submit = async (): Promise<void> => {
        setRegistering(true);

        const recaptchaResponse = await execute();
        const [newClient, session] = await register(
          username,
          password,
          username,
          recaptchaResponse,
          passwordlessUser,
        );

        if (client && client?.groupCallEventHandler && passwordlessUser) {
          // Migrate the user's rooms
          for (const groupCall of client.groupCallEventHandler.groupCalls.values()) {
            const roomId = groupCall.room.roomId;

            try {
              await newClient.joinRoom(roomId);
            } catch (error) {
              // eslint-disable-next-line @typescript-eslint/ban-ts-comment
              // @ts-ignore
              if (error.errcode === "M_LIMIT_EXCEEDED") {
                // eslint-disable-next-line @typescript-eslint/ban-ts-comment
                // @ts-ignore
                await sleep(error.data.retry_after_ms);
                await newClient.joinRoom(roomId);
              } else {
                captureException(error);
                logger.error(`Couldn't join room ${roomId}`, error);
              }
            }
          }
        }

        setClient?.(newClient, session);
        PosthogAnalytics.instance.eventSignup.cacheSignupEnd(new Date());
      };

      submit()
        .then(async () => {
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          if (location.state?.from) {
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            await navigate(location.state?.from);
          } else {
            await navigate("/");
          }
        })
        .catch((error) => {
          setError(error);
          setRegistering(false);
          reset();
        });
    },
    [
      register,
      location,
      navigate,
      passwordlessUser,
      reset,
      execute,
      client,
      setClient,
    ],
  );

  useEffect(() => {
    if (password === passwordConfirmation) setPasswordMismatch(false);
  }, [password, passwordConfirmation]);

  useEffect(() => {
    if (!loading && authenticated && !passwordlessUser && !registering) {
      navigate("/")?.catch((error) => {
        logger.error("Failed to navigate to /", error);
      });
    }
  }, [loading, navigate, authenticated, passwordlessUser, registering]);

  useEffect(() => {
    if (!loading) {
      PosthogAnalytics.instance.eventSignup.cacheSignupStart(new Date());
    }
  }, [loading]);

  if (loading) return <LoadingPage />;

  return (
    <>
      <div className={styles.container}>
        <div className={styles.content}>
          <div className={styles.formContainer}>
            <Logo width="auto" height="auto" className={styles.logo} />
            <h2>{t("register_heading")}</h2>
            <Form.Root onSubmit={onSubmitRegisterForm}>
              <Form.Field name="username">
                <Form.Label>{t("common.username")}</Form.Label>
                <div className={styles.username}>
                  <span ref={usernamePrefixRef}>@</span>
                  <Form.TextControl
                    autoCorrect="off"
                    autoCapitalize="none"
                    data-testid="register_username"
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
              <Form.Field name="password" serverInvalid={passwordMismatch}>
                <Form.Label>{t("common.password")}</Form.Label>
                <Form.PasswordControl
                  required
                  onChange={(e: ChangeEvent<HTMLInputElement>): void =>
                    setPassword(e.target.value)
                  }
                  value={password}
                  data-testid="register_password"
                />
              </Form.Field>
              <Form.Field
                name="passwordConfirmation"
                serverInvalid={passwordMismatch}
              >
                <Form.Label>{t("register_confirm_password_label")}</Form.Label>
                <Form.PasswordControl
                  required
                  onChange={(e: ChangeEvent<HTMLInputElement>): void =>
                    setPasswordConfirmation(e.target.value)
                  }
                  value={passwordConfirmation}
                  ref={confirmPasswordRef}
                  data-testid="register_confirm_password"
                />
                {passwordMismatch && (
                  <Form.ErrorMessage>
                    {t("register.passwords_must_match")}
                  </Form.ErrorMessage>
                )}
              </Form.Field>
              <Text size="sm">
                <Trans i18nKey="recaptcha_ssla_caption">
                  This site is protected by ReCAPTCHA and the Google{" "}
                  <ExternalLink href="https://www.google.com/policies/privacy/">
                    Privacy Policy
                  </ExternalLink>{" "}
                  and{" "}
                  <ExternalLink href="https://policies.google.com/terms">
                    Terms of Service
                  </ExternalLink>{" "}
                  apply.
                  <br />
                  By clicking "Register", you agree to our{" "}
                  <ExternalLink href={Config.get().ssla}>
                    Software and Services License Agreement (SSLA)
                  </ExternalLink>
                </Trans>
              </Text>
              {error && (
                <Form.Field name="error">
                  <Form.ErrorMessage>
                    {error instanceof TranslatedError
                      ? error.translatedMessage
                      : error.message}
                  </Form.ErrorMessage>
                </Form.Field>
              )}
              <Form.Submit
                disabled={registering}
                data-testid="register_register"
              >
                {registering ? t("register.registering") : t("action.register")}
              </Form.Submit>
              <div id={recaptchaId} />
            </Form.Root>
          </div>
          <div className={styles.authLinks}>
            <Trans i18nKey="register_auth_links">
              <p>Already have an account?</p>
              <p>
                <Link to="/login">Log in</Link>
                {" Or "}
                <Link to="/">Access as a guest</Link>
              </p>
            </Trans>
          </div>
        </div>
      </div>
    </>
  );
};
