export interface ColdAudioUnlockHandle {
  cancelPendingSfx(): void;
  resumeAsync(
    getCachedContext: () => AudioContext | null,
    isUnavailable: () => boolean,
    obtainContext: () => AudioContext | null,
  ): Promise<void>;
  scheduleOrPlaySfx(
    getCachedContext: () => AudioContext | null,
    isUnavailable: () => boolean,
    isActive: () => boolean,
    obtainContext: () => AudioContext | null,
    playNow: (ctx: AudioContext) => void,
  ): void;
}

export function createColdAudioUnlockCoordinator(): ColdAudioUnlockHandle {
  let coldUnlockPromise: Promise<void> | null = null;
  const pendingSfxCallbacks: Array<(ctx: AudioContext) => void> = [];

  const flushPendingSfx = (ctx: AudioContext): void => {
    const callbacks = pendingSfxCallbacks.splice(0, pendingSfxCallbacks.length);
    for (const cb of callbacks) {
      cb(ctx);
    }
  };

  return {
    cancelPendingSfx() {
      pendingSfxCallbacks.length = 0;
    },
    resumeAsync(getCachedContext, isUnavailable, obtainContext) {
      const cached = getCachedContext();
      if (cached) {
        if (cached.state !== "suspended") {
          flushPendingSfx(cached);
          return Promise.resolve();
        }
        return cached
          .resume()
          .then(() => {
            flushPendingSfx(cached);
          })
          .catch(() => {});
      }
      if (isUnavailable() || typeof window === "undefined") return Promise.resolve();
      if (coldUnlockPromise) return coldUnlockPromise;
      // Obtain & resume synchronously inside the user gesture stack so Safari/WebKit never blocks autoplay.
      const ctx = obtainContext();
      if (!ctx) return Promise.resolve();
      if (ctx.state !== "suspended") {
        flushPendingSfx(ctx);
        return Promise.resolve();
      }
      coldUnlockPromise = ctx
        .resume()
        .then(() => {
          flushPendingSfx(ctx);
        })
        .catch(() => {})
        .finally(() => {
          coldUnlockPromise = null;
        });
      return coldUnlockPromise;
    },
    scheduleOrPlaySfx(getCachedContext, isUnavailable, isActive, obtainContext, playNow) {
      if (!isActive()) return;
      const cached = getCachedContext();
      if (!cached) {
        if (isUnavailable() || typeof window === "undefined") return;
        const warmed = obtainContext();
        if (!warmed) return;
        if (warmed.state === "suspended") {
          pendingSfxCallbacks.push((ctx) => {
            if (isActive()) playNow(ctx);
          });
          if (!coldUnlockPromise) {
            coldUnlockPromise = warmed
              .resume()
              .then(() => {
                flushPendingSfx(warmed);
              })
              .catch(() => {})
              .finally(() => {
                coldUnlockPromise = null;
              });
          }
          return;
        }
        playNow(warmed);
        return;
      }
      if (cached.state === "suspended") {
        pendingSfxCallbacks.push((ctx) => {
          if (isActive()) playNow(ctx);
        });
        if (!coldUnlockPromise) {
          coldUnlockPromise = cached
            .resume()
            .then(() => {
              flushPendingSfx(cached);
            })
            .catch(() => {})
            .finally(() => {
              coldUnlockPromise = null;
            });
        }
        return;
      }
      playNow(cached);
    },
  };
}
