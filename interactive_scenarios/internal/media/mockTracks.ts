/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type HandedOverTrack,
  type LocalAudioMediaTrack,
  type LocalVideoMediaTrack,
  type MediaSource,
  type VideoProcessor,
} from "@element-hq/matrixrtc-sdk";
import { BehaviorSubject, of } from "rxjs";

/**
 * A track of the mock backend: every kind of track the SDK hands out at once,
 * with its behaviors writable so the backend can drive them. A remote track
 * carries the local controls too; nothing reaches them through the SDK's types.
 */
export interface MockTrack
  extends
    Omit<LocalAudioMediaTrack, "kind" | "muted$" | "isActive$" | "audioLevel$">,
    Omit<LocalVideoMediaTrack, "kind" | "muted$"> {
  kind: "audio" | "video";
  muted$: BehaviorSubject<boolean>;
  isActive$: BehaviorSubject<boolean>;
  audioLevel$: BehaviorSubject<number>;
  /** What the fake picture is drawn at; null for audio and for a device's own track. */
  readonly resolution: Resolution | null;
  /** Redraws the fake picture at another size, as a change of quality does. */
  setResolution(resolution: Resolution): void;
  /** Whether a device's own track is shown in place of the fake picture. */
  readonly showsDevice: boolean;
  /**
   * A real camera opens the device the call picks with `setDevice`, closes it
   * while muted and follows every change of either; otherwise the picture is
   * drawn. Only a camera can be real. Resolves to whether a device is shown.
   */
  setReal(on: boolean): Promise<boolean>;
  /**
   * The processor the call set on a camera. It runs for real, on the device or
   * on the drawing, and is restarted whenever the camera shows something else.
   */
  readonly processorName: string | null;
  /** Stops the picture; the track is not used again. */
  stop(): void;
}

/** A mock track as the SDK's types name it: whichever kind it says it is. */
export type SdkTrack = LocalAudioMediaTrack | LocalVideoMediaTrack;

export interface Resolution {
  width: number;
  height: number;
}

/** Sizes a camera or a screen commonly arrives in. Any other size works too. */
export const RESOLUTIONS = {
  "180p": { width: 320, height: 180 },
  "360p": { width: 640, height: 360 },
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
  /** A phone held upright. */
  portrait: { width: 720, height: 1280 },
} satisfies Record<string, Resolution>;

export interface MockTrackOptions {
  id: string;
  source: MediaSource;
  /** Drawn on the fake picture, so that tiles can be told apart. */
  label: string;
  muted?: boolean;
  encrypted?: boolean;
  /** Of the fake picture. 720p for a camera and 1080p for a screen where left out. */
  resolution?: Resolution;
  /** A device's own track, from a lobby, shown in place of the fake picture. */
  deviceTrack?: MediaStreamTrack;
  /** A camera that opens the device the call picks. See `MockTrack.setReal`. */
  real?: boolean;
  /** A processor a lobby already runs on `deviceTrack`: adopted, not started again. */
  processor?: HandedOverTrack["processor"];
  /** Called with what the call asks of a local track. */
  onControl?: (what: string, detail?: unknown) => void;
}

/** How often the fake picture is redrawn while some element shows it. */
const FRAME_INTERVAL_MS = 100;
const TURN = 2 * Math.PI;

export function createMockTrack({
  id,
  source,
  label,
  muted = false,
  encrypted = false,
  resolution: initialResolution,
  deviceTrack,
  real: initiallyReal = false,
  processor: adopted,
  onControl,
}: MockTrackOptions): MockTrack {
  const kind =
    source === "microphone" || source === "screenShareAudio"
      ? "audio"
      : "video";
  const muted$ = new BehaviorSubject(muted);
  // What the fake picture is drawn at, also while a device's track stands in
  let drawnAt =
    initialResolution ??
    RESOLUTIONS[source === "screenShare" ? "1080p" : "720p"];
  let device = deviceTrack ?? null;
  let picture =
    kind === "audio" ? null : createPicture(label, source, drawnAt, device);
  const elements = new Set<HTMLMediaElement>();
  // A camera a lobby opened stays a real one
  let real = initiallyReal || deviceTrack !== undefined;
  let deviceId: string | undefined;
  let deviceRequests = 0;
  // The call's processor on a camera, and what it makes of the picture: null
  // until it has been given a picture to work on
  let effect: Effect | null = adopted
    ? {
        processor: adopted.processor,
        output: adopted.processedTrack,
        input: deviceTrack,
      }
    : null;
  let effectInput: HTMLVideoElement | undefined;
  // One operation on a processor at a time: a destroy during an init breaks it
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = async <T>(run: () => Promise<T>): Promise<T> => {
    const next = turn.then(run, run);
    turn = next.catch(() => {});
    return next;
  };
  // The drawing is redrawn for whoever looks at it: a tile or a processor
  const keepDrawing = (): void =>
    picture?.setPlaying(elements.size > 0 || effect !== null);
  const reshow = (): void => {
    for (const element of elements) show(element);
  };
  /** Has the processor work on what the camera shows now, device or drawing. */
  const process = async (): Promise<void> =>
    inTurn(async () => {
      const current = effect;
      const input = device ?? picture?.stream?.getVideoTracks()[0];
      if (current === null || input === undefined) return;
      // Nobody sees a camera that is off: the processor catches up, once,
      // with whatever the camera shows when it is back on
      if (muted$.value) return;
      if (current.output !== null && current.input === input) return;
      current.input = input;
      // A processor reads its frames from a playing element
      effectInput ??= document.createElement("video");
      effectInput.muted = true;
      effectInput.playsInline = true;
      effectInput.srcObject = new MediaStream([input]);
      effectInput.play().catch(() => {});
      current.output =
        current.output === null
          ? await current.processor.init(input, effectInput)
          : await current.processor.restart(input, effectInput);
      if (effect === current) reshow();
    });
  const catchUp = (): void => {
    process().catch((error) =>
      onControl?.("could not restart its processor", { error: String(error) }),
    );
  };
  const showDevice = (next: MediaStreamTrack | null): void => {
    if (picture === null || next === device) return;
    picture.setPlaying(false);
    device?.stop();
    device = next;
    picture = createPicture(label, source, drawnAt, device);
    keepDrawing();
    reshow();
    onControl?.(device ? "shows the real camera" : "shows the drawing");
    catchUp();
  };
  /**
   * Makes the device follow what the track was asked for: the one the call
   * picked while the real camera is on and unmuted, none otherwise. Where it
   * cannot be opened the track keeps what it shows.
   */
  const followDevice = async (): Promise<void> => {
    if (source !== "camera") return;
    const request = ++deviceRequests;
    if (!real || muted$.value) return showDevice(null);
    const open = device?.getSettings().deviceId;
    if (open !== undefined && (deviceId === undefined || deviceId === open))
      return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      });
      const [opened] = stream.getVideoTracks();
      // Asked for something else while the browser was opening it
      if (request !== deviceRequests) opened.stop();
      else showDevice(opened);
    } catch (error) {
      onControl?.("could not open the real camera", { error: String(error) });
    }
  };
  const show = (element: HTMLMediaElement): void => {
    element.srcObject = effect?.output
      ? new MediaStream([effect.output])
      : (picture?.stream ?? null);
    // As LiveKit attaches video: muted, or a page nobody has clicked in yet
    // may not start it and the tile stays black
    element.muted = true;
    element.autoplay = true;
    // Rejects where the element is removed before it starts
    element.play().catch(() => {});
  };
  if (initiallyReal) void followDevice();

  return {
    id,
    source,
    kind,
    encrypted,
    muted$,
    isActive$: new BehaviorSubject(false),
    audioLevel$: new BehaviorSubject(0),
    facingMode$: new BehaviorSubject<"user" | "environment" | undefined>(
      source === "camera" ? "user" : undefined,
    ),
    stats$: () => of(undefined),
    get resolution(): Resolution | null {
      return picture === null || device !== null ? null : drawnAt;
    },
    setResolution(next): void {
      if (picture === null) return;
      drawnAt = next;
      picture.resize(next);
    },
    get showsDevice(): boolean {
      return device !== null;
    },
    async setReal(on): Promise<boolean> {
      real = on;
      await followDevice();
      return device !== null;
    },
    attach(element): void {
      if (picture === null || elements.has(element)) return;
      elements.add(element);
      keepDrawing();
      show(element);
    },
    detach(element): void {
      if (!elements.delete(element)) return;
      element.srcObject = null;
      keepDrawing();
    },
    setAudioContext(): void {},
    setVolume(): void {},
    async setEnabled(enabled): Promise<boolean> {
      muted$.next(!enabled);
      onControl?.(enabled ? "unmuted" : "muted");
      // A muted camera closes its device, as a real one does
      await followDevice();
      catchUp();
      return enabled;
    },
    async setDevice(next): Promise<void> {
      // The browser's default where the call names none
      deviceId = next === "" ? undefined : next;
      onControl?.("switched device", { deviceId });
      await followDevice();
    },
    async switchFacingMode(): Promise<string | undefined> {
      onControl?.("switched facing mode");
      return Promise.resolve(undefined);
    },
    get processorName(): string | null {
      return effect?.processor.name ?? null;
    },
    async setProcessor(processor): Promise<void> {
      if (processor === effect?.processor) return;
      onControl?.(
        processor
          ? `uses processor ${processor.name}`
          : "removed its processor",
      );
      // Only a camera has a picture a processor can work on
      if (source !== "camera") return;
      const previous = effect;
      const next = processor ? { processor, output: null } : null;
      effect = next;
      keepDrawing();
      reshow();
      await inTurn(async () => endEffect(previous));
      try {
        await process();
      } catch (error) {
        if (effect === next) effect = null;
        keepDrawing();
        reshow();
        onControl?.("could not start its processor", { error: String(error) });
        throw error;
      }
    },
    stop(): void {
      for (const element of elements) element.srcObject = null;
      elements.clear();
      const ended = effect;
      effect = null;
      picture?.setPlaying(false);
      deviceRequests++;
      device?.stop();
      void inTurn(async () => endEffect(ended));
    },
  };
}

interface Effect {
  processor: VideoProcessor;
  /** What the processor makes of the picture; null until it was initialised. */
  output: MediaStreamTrack | null;
  /** What `output` was made from, to tell when it has fallen behind. */
  input?: MediaStreamTrack;
}

/** Tears down a processor that ran; one that never started has nothing to end. */
async function endEffect(effect: Effect | null): Promise<void> {
  if (!effect?.output) return;
  effect.output.stop();
  await effect.processor.destroy();
}

interface Picture {
  stream: MediaStream | null;
  setPlaying(playing: boolean): void;
  resize(resolution: Resolution): void;
}

/**
 * A drawn stand-in for a camera or a screen. It costs one canvas redraw at the
 * track's resolution every `FRAME_INTERVAL_MS`, and only while an element is
 * showing it or a processor is working on it.
 */
function createPicture(
  label: string,
  source: MediaSource,
  resolution: Resolution,
  deviceTrack: MediaStreamTrack | null,
): Picture {
  if (deviceTrack !== null)
    return {
      stream: new MediaStream([deviceTrack]),
      setPlaying(): void {},
      resize(): void {},
    };

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  // Where there is no canvas to capture from, the track shows nothing
  if (context === null || typeof canvas.captureStream !== "function")
    return { stream: null, setPlaying(): void {}, resize(): void {} };

  const paint = source === "screenShare" ? drawScreen : drawCamera;
  const hue = hueOf(label);
  let frame = 0;
  const draw = (): void =>
    paint(context, label, hue, (frame++ * FRAME_INTERVAL_MS) / 1000);
  const resize = ({ width, height }: Resolution): void => {
    canvas.width = width;
    canvas.height = height;
    // Resizing clears the canvas
    draw();
  };
  resize(resolution);

  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    stream: canvas.captureStream(),
    setPlaying(playing): void {
      if (playing === (timer !== undefined)) return;
      if (playing) timer = setInterval(draw, FRAME_INTERVAL_MS);
      else {
        clearInterval(timer);
        timer = undefined;
      }
    },
    resize,
  };
}

/** A round character in the participant's colours, bobbing among bubbles. */
function drawCamera(
  context: CanvasRenderingContext2D,
  label: string,
  hue: number,
  seconds: number,
): void {
  const { width, height } = context.canvas;
  const unit = Math.min(width, height);

  const sky = context.createLinearGradient(0, 0, width, height);
  sky.addColorStop(0, `hsl(${hue} 75% 64%)`);
  sky.addColorStop(1, `hsl(${hue + 50} 70% 40%)`);
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);

  context.fillStyle = "rgb(255 255 255 / 0.18)";
  for (let bubble = 0; bubble < 9; bubble++) {
    const radius = unit * (0.03 + 0.012 * (bubble % 4));
    const travel = height + 2 * radius;
    const risen = (seconds * unit * (0.05 + 0.015 * (bubble % 5))) % travel;
    const x =
      width * ((bubble * 0.23 + 0.07) % 1) +
      Math.sin(seconds + bubble) * unit * 0.02;
    const y = height + radius - ((risen + bubble * travel * 0.37) % travel);
    circle(context, x, y, radius);
  }

  const radius = unit * 0.24;
  const x = width / 2;
  const y = height * 0.56 + Math.sin(seconds * 2.2) * radius * 0.08;

  context.fillStyle = "rgb(0 0 0 / 0.18)";
  context.beginPath();
  context.ellipse(
    x,
    height * 0.56 + radius * 1.18,
    radius * 0.8,
    radius * 0.1,
    0,
    0,
    TURN,
  );
  context.fill();

  context.fillStyle = `hsl(${hue + 180} 90% 70%)`;
  circle(context, x, y, radius);
  context.fillStyle = "rgb(255 120 150 / 0.55)";
  for (const side of [-1, 1])
    circle(context, x + side * radius * 0.58, y + radius * 0.22, radius * 0.13);

  // A blink of 200 ms every four seconds
  const blinking = seconds % 4 < 0.2;
  const lookX = Math.cos(seconds * 0.9) * radius * 0.05;
  const lookY = Math.sin(seconds * 1.3) * radius * 0.04;
  context.strokeStyle = "#20222b";
  context.lineWidth = radius * 0.06;
  context.lineCap = "round";
  for (const side of [-1, 1]) {
    const eyeX = x + side * radius * 0.34;
    const eyeY = y - radius * 0.15;
    if (blinking) {
      context.beginPath();
      context.moveTo(eyeX - radius * 0.14, eyeY);
      context.lineTo(eyeX + radius * 0.14, eyeY);
      context.stroke();
    } else {
      context.fillStyle = "#ffffff";
      circle(context, eyeX, eyeY, radius * 0.17);
      context.fillStyle = "#20222b";
      circle(context, eyeX + lookX, eyeY + lookY, radius * 0.08);
    }
  }
  context.beginPath();
  context.arc(x, y + radius * 0.18, radius * 0.36, TURN * 0.08, TURN * 0.42);
  context.stroke();

  context.fillStyle = "#ffffff";
  context.textAlign = "center";
  context.font = `bold ${unit * 0.09}px sans-serif`;
  context.shadowColor = "rgb(0 0 0 / 0.35)";
  context.shadowBlur = unit * 0.02;
  // Above the character: a tile puts its own name tag over the bottom
  context.fillText(label, x, height * 0.2);
  context.shadowBlur = 0;

  drawResolution(context, "rgb(255 255 255 / 0.75)");
}

/** A desktop with one window: a chart that moves and a pointer over it. */
function drawScreen(
  context: CanvasRenderingContext2D,
  label: string,
  hue: number,
  seconds: number,
): void {
  const { width, height } = context.canvas;
  const unit = Math.min(width, height);

  const desktop = context.createLinearGradient(0, 0, width, height);
  desktop.addColorStop(0, `hsl(${hue} 55% 88%)`);
  desktop.addColorStop(1, `hsl(${hue + 60} 55% 78%)`);
  context.fillStyle = desktop;
  context.fillRect(0, 0, width, height);

  const left = width * 0.07;
  const top = height * 0.08;
  const windowWidth = width - 2 * left;
  const windowHeight = height - 2 * top;
  const bar = unit * 0.07;
  context.fillStyle = "#ffffff";
  context.shadowColor = "rgb(0 0 0 / 0.25)";
  context.shadowBlur = unit * 0.04;
  context.beginPath();
  context.roundRect(left, top, windowWidth, windowHeight, unit * 0.025);
  context.fill();
  context.shadowBlur = 0;

  ["#ff5f57", "#febc2e", "#28c840"].forEach((colour, index) => {
    context.fillStyle = colour;
    circle(
      context,
      left + bar * (0.6 + index * 0.55),
      top + bar / 2,
      bar * 0.17,
    );
  });
  context.fillStyle = "#1b1d22";
  context.textAlign = "center";
  context.font = `bold ${unit * 0.055}px sans-serif`;
  context.fillText(`${label}'s screen`, width / 2, top + bar * 2);

  const bars = 7;
  const floor = top + windowHeight * 0.88;
  const tallest = windowHeight * 0.55;
  const slot = (windowWidth * 0.8) / bars;
  for (let index = 0; index < bars; index++) {
    const share = 0.35 + 0.65 * Math.abs(Math.sin(seconds * 0.8 + index * 0.9));
    context.fillStyle = `hsl(${hue + index * 28} 70% 55%)`;
    context.beginPath();
    context.roundRect(
      left + windowWidth * 0.1 + index * slot + slot * 0.15,
      floor - tallest * share,
      slot * 0.7,
      tallest * share,
      unit * 0.012,
    );
    context.fill();
  }

  const pointerX = width / 2 + Math.cos(seconds * 0.7) * windowWidth * 0.32;
  const pointerY = height / 2 + Math.sin(seconds * 1.1) * windowHeight * 0.22;
  const size = unit * 0.045;
  context.fillStyle = "#1b1d22";
  context.strokeStyle = "#ffffff";
  context.lineWidth = size * 0.12;
  context.beginPath();
  context.moveTo(pointerX, pointerY);
  context.lineTo(pointerX, pointerY + size);
  context.lineTo(pointerX + size * 0.28, pointerY + size * 0.74);
  context.lineTo(pointerX + size * 0.72, pointerY + size * 0.72);
  context.closePath();
  context.fill();
  context.stroke();

  drawResolution(context, "rgb(27 29 34 / 0.7)");
}

/** The size the picture is drawn at, in its corner: what a resize changes. */
function drawResolution(
  context: CanvasRenderingContext2D,
  colour: string,
): void {
  const { width, height } = context.canvas;
  const unit = Math.min(width, height);
  context.fillStyle = colour;
  context.textAlign = "left";
  context.font = `${unit * 0.045}px monospace`;
  context.fillText(`${width}×${height}`, unit * 0.03, unit * 0.065);
}

function circle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
): void {
  context.beginPath();
  context.arc(x, y, radius, 0, TURN);
  context.fill();
}

function hueOf(label: string): number {
  let hash = 0;
  for (const character of label)
    hash = (hash * 31 + character.charCodeAt(0)) % 360;
  return hash;
}
