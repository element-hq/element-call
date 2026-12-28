/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { withEmitter } from "@element-hq/matrixrtc-sdk";
import { ErrorBoundary } from "@sentry/react";
import { Button, TooltipProvider } from "@vector-im/compound-web";
import { type MatrixClient } from "matrix-js-sdk";
import {
  type FC,
  type JSX,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { I18nextProvider } from "react-i18next";

import { CallPortalRoot } from "../component/CallPortalRoot";
import callStyles from "../component/ElementCall.module.css";
import { ClientContextProvider, type ClientState } from "../src/ClientContext";
import { ErrorPage } from "../src/FullScreenView";
import {
  type HostBridge,
  HostBridgeProvider,
  nullHostBridge,
} from "../src/HostBridge";
import { MediaDevicesContext } from "../src/MediaDevicesContext";
import { RootElementProvider, useRootElement } from "../src/RootElementContext";
import { AppViewModel } from "../src/state/AppViewModel";
import { ObservableScope } from "../src/state/ObservableScope";
import { BackgroundEffectsProvider } from "../src/tracks/BackgroundEffectsContext";
import {
  componentProperties,
  configurationForIntent,
  type UrlParams,
  UrlParamsProvider,
  UserIntent,
  useUrlParams,
} from "../src/UrlParams";
import { useTheme } from "../src/useTheme";
import { i18n } from "../src/utils/i18n";
import { type CallViewEntry } from "./callViews";
import { Devtools } from "./devtools/Devtools";
import { useDevtoolsLayout } from "./devtools/useDevtoolsLayout";
import {
  createScenarioBackend,
  type ScenarioBackend,
} from "./internal/backend";
import { type ScenarioLog } from "./internal/log";
import { playScript, type Scenario } from "./internal/scenario";
import { exposeTestHandle } from "./internal/testHandle";
import styles from "./ScenarioRunner.module.css";

interface Props {
  scenario: Scenario;
  callView: CallViewEntry;
  /** How the call view is started, over the scenario's own `params`. */
  params?: Scenario["params"];
  /** Back to the list of scenarios. */
  onClose: () => void;
}

interface Session {
  backend: ScenarioBackend;
  /** Aborts when the scenario is closed: every script stops at its next step. */
  signal: AbortSignal;
}

/**
 * One scenario playing on one call view: the scenario's backend, the call
 * view mounted on it as a host would mount it, and the devtools beside it.
 */
export const ScenarioRunner: FC<Props> = ({
  scenario,
  callView,
  params: paramsOverride,
  onClose,
}): ReactNode => {
  const params = useMemo(
    () => ({ ...scenario.params, ...paramsOverride }),
    [scenario, paramsOverride],
  );
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    const backend = createScenarioBackend();
    const controller = new AbortController();
    scenario.setup?.(backend);
    setSession({ backend, signal: controller.signal });
    const hideTestHandle = exposeTestHandle(
      scenario,
      backend,
      controller.signal,
    );
    if (scenario.run)
      playScript(scenario.name, scenario.run, backend, controller.signal);
    return (): void => {
      hideTestHandle();
      controller.abort();
      backend.dispose();
      setSession(null);
    };
  }, [scenario]);

  const [layout, setLayout] = useDevtoolsLayout();
  const { open, realCamera } = layout;
  // Here rather than in the devtools: the camera stays on while they are closed
  useEffect(() => {
    if (session === null || !realCamera) return;
    const { local } = session.backend.mediaBackend;
    let current = true;
    void local.setRealCamera(true).then((shown) => {
      // Refused, or no camera: the switch goes back to off
      if (current && !shown) setLayout({ realCamera: false });
    });
    return (): void => {
      current = false;
      void local.setRealCamera(false);
    };
  }, [session, realCamera, setLayout]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey && event.key.toLowerCase() === "d")) return;
      // Otherwise the browser offers to bookmark the page
      event.preventDefault();
      setLayout({ open: !open });
    };
    window.addEventListener("keydown", onKeyDown);
    return (): void => window.removeEventListener("keydown", onKeyDown);
  }, [open, setLayout]);

  return (
    <div className={`cpd-theme-dark ${styles.runner}`}>
      <header className={styles.bar}>
        <Button kind="tertiary" size="md" onClick={onClose}>
          All scenarios
        </Button>
        <span className={styles.playing}>
          {scenario.name} <span className={styles.on}>on {callView.name}</span>
        </span>
        <Button
          kind="secondary"
          size="md"
          aria-pressed={open}
          onClick={() => setLayout({ open: !open })}
        >
          Devtools (Ctrl + D)
        </Button>
      </header>
      <div
        className={styles.workspace}
        data-dock={open ? layout.dock : "closed"}
      >
        <div className={styles.stage}>
          {session && (
            <CallHost
              backend={session.backend}
              params={params}
              CallView={callView.CallView}
            />
          )}
        </div>
        {session && open && (
          <Devtools
            scenario={scenario}
            backend={session.backend}
            signal={session.signal}
            layout={layout}
            onLayoutChange={setLayout}
          />
        )}
      </div>
    </div>
  );
};

interface CallHostProps {
  backend: ScenarioBackend;
  params: Scenario["params"];
  CallView: CallViewEntry["CallView"];
}

/**
 * What a host does around a call view, as `component/index.tsx` does it:
 * every provider the call reads in place of the page.
 */
const CallHost: FC<CallHostProps> = ({
  backend,
  params: scenarioParams,
  CallView,
}): ReactNode => {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const hostBridge = useMemo(() => loggingHostBridge(backend.log), [backend]);
  const params = useMemo(
    (): UrlParams => ({
      ...componentProperties,
      roomId: backend.roomId,
      ...configurationForIntent(UserIntent.JoinExistingCall),
      skipLobby: true,
      ...scenarioParams,
    }),
    [backend, scenarioParams],
  );
  const clientState = useMemo(() => scenarioClientState(backend), [backend]);

  const { controlledAudioDevices, callIntent } = params;
  const [vm, setVm] = useState<AppViewModel | null>(null);
  useEffect(() => {
    const scope = new ObservableScope();
    setVm(new AppViewModel(scope, { controlledAudioDevices, callIntent }));
    return (): void => {
      setVm(null);
      scope.end();
    };
  }, [controlledAudioDevices, callIntent]);

  return (
    <I18nextProvider i18n={i18n}>
      <HostBridgeProvider value={hostBridge}>
        <UrlParamsProvider value={params}>
          <div ref={setContainer} className={callStyles.root}>
            {container !== null && vm !== null && (
              <div className={callStyles.content}>
                <CallPortalRoot root={container}>
                  <RootElementProvider value={container}>
                    <ErrorBoundary
                      fallback={(error) => <ErrorPage error={error} />}
                    >
                      <Decoration>
                        <TooltipProvider>
                          <ClientContextProvider value={clientState}>
                            <MediaDevicesContext value={vm.mediaDevices}>
                              <BackgroundEffectsProvider
                                effects={vm.backgroundEffects}
                              >
                                <CallView
                                  backend={backend}
                                  mediaBackend={backend.mediaBackend.factory}
                                  isPasswordlessUser={false}
                                  confineToRoom={params.confineToRoom}
                                  preload={params.preload}
                                  skipLobby={params.skipLobby}
                                />
                              </BackgroundEffectsProvider>
                            </MediaDevicesContext>
                          </ClientContextProvider>
                        </TooltipProvider>
                      </Decoration>
                    </ErrorBoundary>
                  </RootElementProvider>
                </CallPortalRoot>
              </div>
            )}
          </div>
        </UrlParamsProvider>
      </HostBridgeProvider>
    </I18nextProvider>
  );
};

/** Applies the theme and background to the call's container, before it is painted. */
const Decoration: FC<{ children: JSX.Element }> = ({ children }) => {
  useTheme();
  const { background } = useUrlParams();
  const rootElement = useRootElement();
  useLayoutEffect(() => {
    rootElement.setAttribute("data-background", background);
  }, [rootElement, background]);
  return children;
};

/** A host that owns nothing, and writes what the call tells it to the timeline. */
function loggingHostBridge(log: ScenarioLog): HostBridge {
  const told = (summary: string, detail?: unknown): void =>
    log.add("host", "bridge", summary, detail);
  return {
    ...nullHostBridge,
    // A scenario without a lobby still starts with microphone and camera on
    allowJoinUnmutedViaIntent: true,
    setAlwaysOnScreen: async (alwaysOnScreen) => {
      told(
        `Call asked to ${alwaysOnScreen ? "stay" : "stop staying"} on screen`,
      );
      return Promise.resolve();
    },
    contentLoaded: async () => {
      told("Call has loaded");
      return Promise.resolve();
    },
    notifyJoined: async () => {
      told("Call has joined");
      return Promise.resolve();
    },
    notifyHungUp: async () => {
      told("Call has hung up");
      return Promise.resolve();
    },
    notifyDeviceMute: async (state) => {
      told("Call reported its mute state", state);
      return Promise.resolve();
    },
  };
}

/**
 * The client context of a signed-in user. What reads it (the encryption
 * system, reactions, avatars) uses the backend's client half and `getRoom`.
 */
function scenarioClientState(backend: ScenarioBackend): ClientState {
  const client = Object.assign(withEmitter(backend, backend.clientEmitter), {
    // An unencrypted room: there is no media to encrypt
    getRoom: () => ({ hasEncryptionStateEvent: (): boolean => false }),
  }) as unknown as MatrixClient;
  return {
    state: "valid",
    authenticated: {
      client,
      isPasswordlessUser: false,
      changePassword: async () => Promise.resolve(),
      logout: (): void => {},
    },
    disconnected: false,
    supportedFeatures: { reactions: true },
    setClient: (): void => {},
  };
}
