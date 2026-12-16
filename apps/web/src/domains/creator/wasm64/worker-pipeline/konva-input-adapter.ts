/**
 * Konva Input Adapter: forwards coalesced pointer samples into the SAB/transferable
 * worker command ring while leaving Konva Stage interaction & selection authority intact.
 */

import {
  SabRingFlag,
  SabRingOp,
  SabRingStatus,
  packStrokeSample,
  type SabRingStatusCode,
  type StrokeSampleRecord,
} from "./sab-command-ring";
import type { WorkerEngineClient } from "./worker-engine-client";

export interface KonvaStrokeBridgeBatch {
  readonly pushedCount: number;
  readonly droppedCount: number;
  readonly lastStatus: SabRingStatusCode;
}

export class KonvaInputAdapter {
  private readonly client: WorkerEngineClient;
  private sequence = 0;

  public constructor(client: WorkerEngineClient) {
    this.client = client;
  }

  public forwardSamples(
    samples: readonly StrokeSampleRecord[],
    options: { readonly urgent?: boolean } = {},
  ): KonvaStrokeBridgeBatch {
    let pushedCount = 0;
    let droppedCount = 0;
    let lastStatus: SabRingStatusCode = SabRingStatus.Ok;
    const epoch = this.client.currentEpoch();
    const isCoalesced = samples.length > 1;
    const flags = (isCoalesced ? SabRingFlag.Coalesced : SabRingFlag.None)
      | (options.urgent ? SabRingFlag.Urgent : SabRingFlag.None);

    for (const sample of samples) {
      const bodyBytes = packStrokeSample(sample);
      const status = this.client.ring.pushCommand({
        op: SabRingOp.StrokeDab,
        flags: sample.strokePhase === 3 ? flags | SabRingFlag.HoverOnly : flags,
        epoch,
        sequence: (this.sequence += 1),
        bodyBytes,
      });
      lastStatus = status;
      if (status === SabRingStatus.Ok) {
        pushedCount += 1;
      } else {
        droppedCount += 1;
      }
    }

    if (pushedCount > 0) {
      this.client.requestDrainSab();
    }
    return { pushedCount, droppedCount, lastStatus };
  }

  public invalidateCanvasEpoch(): number {
    return this.client.advanceEpoch();
  }
}
