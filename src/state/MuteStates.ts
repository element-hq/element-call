/*
Copyright 2023-2025 New Vector Ltd.
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/lib/logger";
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  firstValueFrom,
  map,
  merge,
  Observable,
  of,
  scan,
  Subject,
  switchAll,
  switchMap,
  tap,
  withLatestFrom,
} from "rxjs";

import { type DeviceMuteState, type HostBridge } from "../HostBridge";
import { type MediaDevices, type MediaDevice } from "../state/MediaDevices";
import { type Behavior, constant } from "./Behavior";
import { type ObservableScope } from "./ObservableScope";

interface MuteStateData {
  enabled$: Observable<boolean>;
  syncing$: Observable<boolean>;
  set: ((enabled: boolean) => void) | null;
  toggle: (() => void) | null;
}

export type Handler = (desired: boolean) => Promise<boolean>;
const defaultHandler: Handler = async (desired) => Promise.resolve(desired);

/**
 * Internal class - exported only for testing purposes.
 * Do not use directly outside of tests.
 */
export class MuteState<Label, Selected> {
  private readonly handler$ = new BehaviorSubject(defaultHandler);

  public setHandler(handler: Handler): void {
    if (this.handler$.value !== defaultHandler)
      throw new Error("Multiple mute state handlers are not supported");
    this.handler$.next(handler);
  }

  public unsetHandler(): void {
    this.handler$.next(defaultHandler);
  }

  private devicesConnectedBefore = false;

  /**
   * The user's last request, kept while the device is forced off or the
   * handler is still applying it. Only the end of a hold restores it.
   */
  private readonly chosen = new BehaviorSubject(this.enabledByDefault);

  /**
   * The host asked for the device off while it could not be controlled: it
   * then stays off when the hold ends.
   *
   * The normal case would be to use `setEnabled$.value(false)` but that is not
   * available while the device cannot be controlled.
   */
  public chooseOff(): void {
    this.chosen.next(false);
  }

  private readonly forceMuteTempSource$ = new BehaviorSubject(constant(false));
  private readonly forceMuteTemp$ = this.forceMuteTempSource$.pipe(switchAll());

  /**
   * Forces the mute like `forceMute$` for as long as `tempMute$` is true, but
   * when it lets go the device comes back as the user last chose it. Used for
   * Low bandwidth mode.
   */
  public followForceMuteTemp(
    scope: ObservableScope,
    tempMute$: Behavior<boolean>,
  ): void {
    this.forceMuteTempSource$.next(tempMute$);
    scope.onEnd(() => {
      if (this.forceMuteTempSource$.value === tempMute$)
        this.forceMuteTempSource$.next(constant(false));
    });
  }

  private readonly canControlDevicesData$ = combineLatest([
    this.device.available$,
    this.forceMute$,
    this.forceMuteTemp$,
  ]).pipe(
    scan(
      (previous, [available, forceMute, tempMute]) => ({
        canControl: !forceMute && !tempMute && available.size > 0,
        tempMute,
        released: previous.tempMute && !tempMute,
      }),
      { canControl: false, tempMute: false, released: false },
    ),
    tap(({ canControl: canControlDevices, released }) => {
      // The restore is one-shot: a device that only comes back later comes
      // back off, as it would without the hold
      if (released && !canControlDevices) this.chosen.next(false);
    }),
  );

  private readonly data$ = this.scope.behavior<MuteStateData>(
    this.canControlDevicesData$.pipe(
      distinctUntilChanged((a, b) => a.canControl === b.canControl),
      map(({ canControl: canControlDevices, released }) => {
        logger.info(
          `MuteState: canControlDevices: ${canControlDevices}, enabled by default: ${this.enabledByDefault}`,
        );
        if (!canControlDevices) {
          logger.info(
            `MuteState: devices connected: ${canControlDevices}, disabling`,
          );
          // We need to sync the mute state with the handler
          // to ensure nothing is beeing published.
          this.handler$.value(false).catch((err) => {
            logger.error("MuteState-disable: handler error", err);
          });
          return {
            enabled$: of(false),
            syncing$: of(false),
            set: null,
            toggle: null,
          };
        }

        // defaultHander = no-op hanlder = "no actual device handler available"
        const handlerAttached = this.handler$.value !== defaultHandler;
        const deviceCameBackInCall =
          handlerAttached && this.devicesConnectedBefore;
        // Set the flag. A marker, that we reached this code before.
        this.devicesConnectedBefore = true;
        const initialWanted = released
          ? this.chosen.value
          : deviceCameBackInCall
            ? false
            : this.enabledByDefault;
        this.chosen.next(initialWanted);
        // With a handler attached we start off and let the sync below actually call
        // the handler, so the switch shows "on" only once the track is really there.
        // Without one (lobby) enabled = initialWanted -> no call to handler.
        let enabled = handlerAttached ? false : initialWanted;
        const set$ = new Subject<boolean>();
        const toggle$ = new Subject<void>();
        const syncing$ = new BehaviorSubject(false);
        const desired$ = merge(set$, toggle$.pipe(map(() => !enabled))).pipe(
          tap((desired) => this.chosen.next(desired)),
        );
        const enabled$ = new Observable<boolean>((subscriber) => {
          subscriber.next(enabled);
          let latestDesired = initialWanted;

          const sync = async (): Promise<void> => {
            if (enabled === latestDesired) {
              syncing$.next(false);
            } else {
              const previouslyEnabled = enabled;
              syncing$.next(true);
              enabled = await firstValueFrom(
                this.handler$.pipe(
                  switchMap(async (handler) => handler(latestDesired)),
                ),
              );
              if (enabled === previouslyEnabled) {
                syncing$.next(false);
              } else {
                subscriber.next(enabled);
                syncing$.next(true);
                sync().catch((err) => {
                  // TODO: better error handling
                  logger.error("MuteState: handler error", err);
                });
              }
            }
          };

          const startSync = (): void => {
            syncing$.next(true);
            sync().catch((err) => {
              // TODO: better error handling
              logger.error("MuteState: handler error", err);
            });
          };

          const s = desired$.subscribe((desired) => {
            latestDesired = desired;
            if (syncing$.value === false) startSync();
          });
          if (enabled !== latestDesired) startSync();
          return (): void => {
            s.unsubscribe();
            syncing$.complete();
          };
        });

        return {
          set: (enabled: boolean): void => set$.next(enabled),
          toggle: (): void => {
            if (syncing$.value) return;
            toggle$.next();
          },
          enabled$,
          syncing$,
        };
      }),
    ),
  );

  public readonly enabled$: Behavior<boolean> = this.scope.behavior(
    this.data$.pipe(switchMap(({ enabled$ }) => enabled$)),
  );

  public readonly setEnabled$: Behavior<((enabled: boolean) => void) | null> =
    this.scope.behavior(this.data$.pipe(map(({ set }) => set)));

  public readonly toggle$: Behavior<(() => void) | null> = this.scope.behavior(
    this.data$.pipe(map(({ toggle }) => toggle)),
  );

  public readonly syncing$: Behavior<boolean> = this.scope.behavior(
    this.data$.pipe(switchMap(({ syncing$ }) => syncing$)),
  );

  public constructor(
    private readonly scope: ObservableScope,
    private readonly device: MediaDevice<Label, Selected>,
    private readonly enabledByDefault: boolean,
    /**
     * An optional observable which, when it emits `true`, will force the mute.
     * Used for video to stop camera when earpiece mode is on.
     * @private
     */
    private readonly forceMute$: Observable<boolean>,
  ) {}
}

export class MuteStates {
  /**
   *  True if the selected audio output device is an earpiece.
   *  Used to force-disable video when on earpiece.
   */
  private readonly isEarpiece$ = combineLatest([
    this.mediaDevices.audioOutput.available$,
    this.mediaDevices.audioOutput.selected$,
  ]).pipe(
    map(([available, selected]) => {
      if (!selected?.id) return false;
      const device = available.get(selected.id);
      logger.info(`MuteStates: selected audio output device:`, device);
      return device?.type === "earpiece";
    }),
  );

  public readonly audio = new MuteState(
    this.scope,
    this.mediaDevices.audioInput,
    this.initialMuteState.audioEnabled,
    constant(false),
  );
  public readonly video = new MuteState(
    this.scope,
    this.mediaDevices.videoInput,
    this.initialMuteState.videoEnabled,
    this.isEarpiece$,
  );

  public constructor(
    private readonly scope: ObservableScope,
    private readonly mediaDevices: MediaDevices,
    private readonly initialMuteState: {
      audioEnabled: boolean;
      videoEnabled: boolean;
    },
    hostBridge: HostBridge,
  ) {
    // Keep the host informed of our mute state
    const muteState$ = combineLatest(
      [this.audio.enabled$, this.video.enabled$],
      (audio, video): DeviceMuteState => ({
        audio_enabled: audio,
        video_enabled: video,
      }),
    );
    muteState$.pipe(this.scope.bind()).subscribe((state) => {
      hostBridge
        .notifyDeviceMute(state)
        .catch((e) => logger.warn("Could not send mute state to the host", e));
    });

    // And apply the changes the host asks for
    hostBridge.deviceMute$
      .pipe(
        withLatestFrom(
          muteState$,
          this.audio.setEnabled$,
          this.video.setEnabled$,
        ),
        this.scope.bind(),
      )
      .subscribe(([request, state, setAudioEnabled, setVideoEnabled]) => {
        // First copy the current state into our new state
        const newState = { ...state };
        // Then apply whichever changes the host asked for
        if (
          typeof request.data.audio_enabled === "boolean" &&
          setAudioEnabled !== null
        ) {
          newState.audio_enabled = request.data.audio_enabled;
          setAudioEnabled(newState.audio_enabled);
        }
        if (
          typeof request.data.video_enabled === "boolean" &&
          setVideoEnabled !== null
        ) {
          newState.video_enabled = request.data.video_enabled;
          setVideoEnabled(newState.video_enabled);
        } else if (request.data.video_enabled === false) {
          this.video.chooseOff();
        }
        request.reply(newState);
      });
  }
}
