/**
 * Playback clock. Deliberately not React state: frame listeners (the stage
 * renderer, the timeline playhead, the time readout) are called directly from
 * requestAnimationFrame, so playing a scene causes no React re-renders.
 */
type FrameListener = (time: number) => void;
type StateListener = () => void;

/** A monotonic clock in seconds. `exact` sources (the audio clock) are never clamped. */
export interface TimeSource {
  now(): number;
  exact(): boolean;
}
const PERFORMANCE_CLOCK: TimeSource = { now: () => performance.now() / 1000, exact: () => false };

export class PlaybackClock {
  private time = 0;
  private playing = false;
  private duration = 0;
  /** Optional [start, end) range that playback stops at (used for "play this scene"). */
  private raf = 0;
  private lastStamp = 0;
  private frameListeners = new Set<FrameListener>();
  private stateListeners = new Set<StateListener>();
  private jumpListeners = new Set<FrameListener>();
  private source: TimeSource = PERFORMANCE_CLOCK;
  loop = false;

  getTime = (): number => this.time;
  isPlaying = (): boolean => this.playing;
  getDuration = (): number => this.duration;

  setDuration(duration: number): void {
    this.duration = Math.max(0, duration);
    if (this.time > this.duration) this.seek(this.duration);
  }

  /** Subscribe to every rendered frame / seek. Returns an unsubscribe function. */
  onFrame(fn: FrameListener): () => void {
    this.frameListeners.add(fn);
    return () => this.frameListeners.delete(fn);
  }

  /** Subscribe to play / pause changes (for useSyncExternalStore). */
  onState = (fn: StateListener): (() => void) => {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  };

  /**
   * Drive playback from another clock. The editor passes the Web Audio clock so
   * the picture (and lip-sync) follows the sound instead of drifting from it.
   */
  setTimeSource(source: TimeSource | null): void {
    this.source = source ?? PERFORMANCE_CLOCK;
    this.lastStamp = this.source.now();
  }

  /** Called when time moves discontinuously (seek, loop restart): audio must be rescheduled. */
  onJump(fn: FrameListener): () => void {
    this.jumpListeners.add(fn);
    return () => this.jumpListeners.delete(fn);
  }

  private emitJump(): void {
    for (const fn of this.jumpListeners) fn(this.time);
  }

  private emitFrame(): void {
    for (const fn of this.frameListeners) fn(this.time);
  }

  private emitState(): void {
    for (const fn of this.stateListeners) fn();
  }

  seek(time: number): void {
    this.time = Math.min(Math.max(0, time), this.duration);
    this.emitJump();
    this.emitFrame();
  }

  /** Re-emit the current time (e.g. after the document changed). */
  refresh(): void {
    this.emitFrame();
  }

  play(): void {
    if (this.playing || this.duration <= 0) return;
    if (this.time >= this.duration - 1e-3) this.time = 0;
    this.playing = true;
    this.lastStamp = this.source.now();
    this.raf = requestAnimationFrame(this.step);
    this.emitState();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.emitState();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  stop(): void {
    this.pause();
    this.seek(0);
  }

  private step = (): void => {
    if (!this.playing) return;
    const stamp = this.source.now();
    // Without audio, clamp long gaps (background tab) so playback does not jump.
    // With the audio clock, keep exact time so picture and sound stay together.
    const elapsed = Math.max(0, stamp - this.lastStamp);
    const dt = this.source.exact() ? elapsed : Math.min(0.1, elapsed);
    this.lastStamp = stamp;
    this.time += dt;
    if (this.time >= this.duration) {
      if (this.loop) {
        this.time = 0;
        this.emitJump();
      } else {
        this.time = this.duration;
        this.emitFrame();
        this.pause();
        return;
      }
    }
    this.emitFrame();
    this.raf = requestAnimationFrame(this.step);
  };
}

/** The editor's clock (global project time, seconds). */
export const playback = new PlaybackClock();

export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(2).padStart(5, "0")}`;
}
