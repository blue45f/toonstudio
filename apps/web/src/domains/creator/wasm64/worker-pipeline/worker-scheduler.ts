/**
 * Cooperative time-sliced pump scheduler keeping 120Hz paint ticks uninterrupted.
 */

export interface TimeSlicedPumpOptions {
  readonly budgetMs?: number;
  readonly getEpoch: () => number;
  readonly onItem: (epochAtEnqueue: number) => boolean | void;
}

export interface TimeSlicedPumpHandle {
  schedule(epoch?: number): void;
  cancel(): void;
  pendingCount(): number;
}

export function createTimeSlicedPump(options: TimeSlicedPumpOptions): TimeSlicedPumpHandle {
  const budgetMs = Math.max(0.5, options.budgetMs ?? 4);
  const queue: number[] = [];
  let scheduled = false;

  const scheduleNextTick = (cb: () => void) => {
    if (typeof MessageChannel === "function") {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => {
        ch.port1.close();
        ch.port2.close();
        cb();
      };
      ch.port2.postMessage(null);
      return;
    }
    setTimeout(cb, 0);
  };

  const runSlice = () => {
    scheduled = false;
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    while (queue.length > 0) {
      const currentEpoch = options.getEpoch();
      const itemEpoch = queue.shift()!;
      if (itemEpoch < currentEpoch) continue;
      const keepRunning = options.onItem(itemEpoch);
      if (keepRunning === false) {
        queue.length = 0;
        return;
      }
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - start >= budgetMs) break;
    }
    if (queue.length > 0 && !scheduled) {
      scheduled = true;
      scheduleNextTick(runSlice);
    }
  };

  return {
    schedule(epoch = options.getEpoch()) {
      queue.push(epoch);
      if (!scheduled) {
        scheduled = true;
        scheduleNextTick(runSlice);
      }
    },
    cancel() {
      queue.length = 0;
      scheduled = false;
    },
    pendingCount() {
      return queue.length;
    },
  };
}
