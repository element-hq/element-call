/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, useCallback, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { logger } from "matrix-js-sdk/lib/logger";

import {
  useClient,
  useClientSessionState,
  useLoggedInSpaClient,
} from "./ClientContext";
import { type ClientManager } from "./state/ClientSession";
import { useLeaveToHome } from "./LeaveToHomeContext";
import { useProfile } from "./profile/useProfile";
import { defaultSettingsTab, SettingsModal } from "./settings/SettingsModal";
import { UserMenu } from "./UserMenu";

interface Props {
  preventNavigation?: boolean;
  /** Null when the session is a host's, which Element Call cannot end. */
  clientManager: ClientManager | null;
}

export const UserMenuContainer: FC<Props> = ({
  preventNavigation = false,
  clientManager,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  // Who is signed in is the session's; the profile and settings need the
  // SPA's whole client
  const suppliedClient = useClient();
  const client = useLoggedInSpaClient(clientManager);
  const logout = clientManager?.logout;
  const session = useClientSessionState();
  const passwordlessUser =
    session.state === "signedIn" && session.passwordlessUser;
  const leaveToHome = useLeaveToHome();
  const { displayName, avatarUrl } = useProfile(client);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const onDismissSettingsModal = useCallback(
    () => setSettingsModalOpen(false),
    [setSettingsModalOpen],
  );

  const [settingsTab, setSettingsTab] = useState(defaultSettingsTab);

  const onAction = useCallback(
    (value: string) => {
      switch (value) {
        case "user":
          setSettingsTab("profile");
          setSettingsModalOpen(true);
          break;
        case "settings":
          setSettingsTab("audio");
          setSettingsModalOpen(true);
          break;
        case "logout":
          logout?.()
            .then(() => leaveToHome?.())
            .catch((e) => logger.error("Failed to log out", e));
          break;
        case "login":
          navigate("/login", { state: { from: location } })?.catch((error) =>
            logger.error("Failed to navigate to login", error),
          );
          break;
      }
    },
    [navigate, location, logout, leaveToHome, setSettingsModalOpen],
  );

  const userName = client?.getUserIdLocalpart() ?? "";
  return (
    <>
      <UserMenu
        preventNavigation={preventNavigation}
        isAuthenticated={suppliedClient !== undefined}
        isPasswordlessUser={passwordlessUser}
        avatarUrl={avatarUrl}
        onAction={onAction}
        userId={suppliedClient?.getUserId() ?? ""}
        displayName={displayName || (userName ? userName.replace("@", "") : "")}
      />
      {client && (
        <SettingsModal
          client={client}
          open={settingsModalOpen}
          onDismiss={onDismissSettingsModal}
          tab={settingsTab}
          onTabChange={setSettingsTab}
        />
      )}
    </>
  );
};
