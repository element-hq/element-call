/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { constant } from "@element-hq/matrixrtc-sdk";
import { Form, Heading, Text } from "@vector-im/compound-web";
import { type MatrixClient } from "matrix-js-sdk";
import { logger } from "matrix-js-sdk/lib/logger";
import {
  useState,
  useCallback,
  type FormEvent,
  type FormEventHandler,
  type FC,
} from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";

import { AnalyticsNotice } from "../analytics/AnalyticsNotice";
import { AudioControlsModal } from "../AudioControlsModal";
import { useClientSessionState } from "../ClientContext";
import { DeveloperToolsModal } from "../DeveloperToolsModal";
import { E2eeType } from "../e2ee/e2eeType";
import { Header, HeaderLogo, LeftNav, RightNav } from "../Header";
import { ErrorMessage } from "../input/ErrorMessage";
import { useLeaveToHome } from "../LeaveToHomeContext";
import { useModalsOutsideCall } from "../ModalsOutsideCall";
import { PreferencesModal } from "../PreferencesModal";
import { useProfile } from "../profile/useProfile";
import { ProfileModal } from "../ProfileModal";
import { RageshakeModal } from "../RageshakeModal";
import { useOptInAnalytics } from "../settings";
import { type ClientManager } from "../state/ClientSession";
import { useUrlParams } from "../UrlParams";
import { useBehavior } from "../useBehavior";
import { UserMenu } from "../UserMenu";
import {
  createRoom,
  getRelativeRoomUrl,
  roomAliasLocalpartFromRoomName,
  sanitiseRoomNameInput,
} from "../utils/matrix";
import { VideoControlsModal } from "../VideoControlsModal";
import { CallList } from "./CallList";
import commonStyles from "./common.module.css";
import { JoinExistingCallModal } from "./JoinExistingCallModal";
import styles from "./RegisteredView.module.css";
import { useGroupCallRooms } from "./useGroupCallRooms";

interface Props {
  client: MatrixClient;
  clientManager: ClientManager;
}

export const RegisteredView: FC<Props> = ({ client, clientManager }) => {
  const { header } = useUrlParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error>();
  const [optInAnalytics] = useOptInAnalytics();
  const location = useLocation();
  const navigate = useNavigate();
  const { logout } = clientManager;
  const session = useClientSessionState();
  const passwordlessUser =
    session.state === "signedIn" && session.passwordlessUser;
  const leaveToHome = useLeaveToHome();
  const { displayName, avatarUrl } = useProfile(client);
  const { t } = useTranslation();

  const [joinExistingCallModalOpen, setJoinExistingCallModalOpen] =
    useState(false);
  const onDismissJoinExistingCallModal = useCallback(
    () => setJoinExistingCallModalOpen(false),
    [setJoinExistingCallModalOpen],
  );

  const modals = useModalsOutsideCall(client);
  const audioControlsModalVm = useBehavior(
    modals?.audioControlsModal.vm$ ?? constant(null),
  );
  const developerToolsModal = useBehavior(
    modals?.developerToolsModal$ ?? constant(null),
  );

  const onSubmit: FormEventHandler<HTMLFormElement> = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      const data = new FormData(e.target as HTMLFormElement);
      const roomNameData = data.get("callName");
      const roomName =
        typeof roomNameData === "string"
          ? sanitiseRoomNameInput(roomNameData)
          : "";

      async function submit(): Promise<void> {
        setError(undefined);
        setLoading(true);

        const createRoomResult = await createRoom(
          client,
          roomName,
          E2eeType.SHARED_KEY,
        );
        if (!createRoomResult.password)
          throw new Error("Failed to create room with shared secret");

        await navigate(
          getRelativeRoomUrl(
            createRoomResult.roomId,
            { kind: E2eeType.SHARED_KEY, secret: createRoomResult.password },
            roomName,
          ),
        );
      }

      submit().catch((error) => {
        if (error.errcode === "M_ROOM_IN_USE") {
          setExistingAlias(roomAliasLocalpartFromRoomName(roomName));
          setLoading(false);
          setError(undefined);
          setJoinExistingCallModalOpen(true);
        } else {
          logger.error(error);
          setLoading(false);
          setError(error);
        }
      });
    },
    [client, navigate, setJoinExistingCallModalOpen],
  );

  const recentRooms = useGroupCallRooms(client);

  const [existingAlias, setExistingAlias] = useState<string>();
  const onJoinExistingRoom = useCallback(() => {
    navigate(`/${existingAlias}`)?.catch((error) => {
      logger.error("Failed to navigate to existing alias", error);
    });
  }, [navigate, existingAlias]);

  return (
    <>
      <div className={commonStyles.container}>
        {header === "standard" && (
          <Header>
            <LeftNav>
              <HeaderLogo />
            </LeftNav>
            {modals && (
              <RightNav>
                <UserMenu
                  isPasswordlessUser={passwordlessUser}
                  avatarUrl={avatarUrl}
                  userId={client.getUserId() ?? ""}
                  displayName={displayName || client.getUserIdLocalpart() || ""}
                  showRageshakeModal={modals.rageshakeModal.show}
                  showAudioControlsModal={modals.audioControlsModal.show}
                  showVideoControlsModal={modals.videoControlsModal.show}
                  showProfileModal={modals.profileModal?.show ?? null}
                  showPreferencesModal={modals.preferencesModal.show}
                  showDeveloperToolsModal={developerToolsModal?.show ?? null}
                  login={() =>
                    void navigate("/login", {
                      state: { from: location },
                    })?.catch((error) =>
                      logger.error("Failed to navigate to login", error),
                    )
                  }
                  logout={() =>
                    void logout()
                      .then(() => leaveToHome?.())
                      .catch((e) => logger.error("Failed to log out", e))
                  }
                />
              </RightNav>
            )}
          </Header>
        )}
        <main className={commonStyles.main}>
          <HeaderLogo className={commonStyles.logo} />
          <Heading size="lg" weight="semibold">
            {t("start_new_call")}
          </Heading>
          <Form.Root className={styles.form} onSubmit={onSubmit}>
            <Form.Field name="callName" className={styles.fieldRow}>
              <Form.TextControl
                className={styles.field}
                required
                autoComplete="off"
                data-testid="home_callName"
                aria-label={t("call_name")}
                placeholder={t("call_name")}
              />
              <Form.Submit
                size="lg"
                className={styles.button}
                disabled={loading}
                data-testid="home_go"
              >
                {loading ? t("common.loading") : t("action.go")}
              </Form.Submit>
            </Form.Field>
            {optInAnalytics === null && (
              <Text size="sm" className={styles.notice}>
                <AnalyticsNotice />
              </Text>
            )}
            {error && (
              <Form.Field name="error">
                <ErrorMessage error={error} />
              </Form.Field>
            )}
          </Form.Root>
          {recentRooms.length > 0 && (
            <CallList rooms={recentRooms} client={client} />
          )}
        </main>
      </div>
      <JoinExistingCallModal
        onJoin={onJoinExistingRoom}
        open={joinExistingCallModalOpen}
        onDismiss={onDismissJoinExistingCallModal}
      />
      {modals && (
        <>
          <RageshakeModal vm={modals.rageshakeModal.vm} />
          {audioControlsModalVm && (
            <AudioControlsModal vm={audioControlsModalVm} />
          )}
          <VideoControlsModal vm={modals.videoControlsModal.vm} />
          {modals.profileModal && <ProfileModal vm={modals.profileModal.vm} />}
          <PreferencesModal vm={modals.preferencesModal.vm} />
          {developerToolsModal && (
            <DeveloperToolsModal vm={developerToolsModal.vm} />
          )}
        </>
      )}
    </>
  );
};
