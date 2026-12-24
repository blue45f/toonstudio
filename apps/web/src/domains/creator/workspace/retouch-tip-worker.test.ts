/** 따로 다시 계산하는 획도 붓끝 모양을 Worker까지 가져가는지. */
import { describe, expect, it } from "vitest";

import { wetMixStroke } from "../brush/studio-wet-mix";
import { dodgeBurnStroke } from "./dodge-burn";
import { RETOUCH_TIP_SIDE, type RetouchTip } from "./retouch-tip";
import { runStudioRetouchWorker } from "./retouch-worker-client";
import { applyStudioRetouchWorkerRequest } from "./retouch-worker-runtime";
import { smudgeStroke } from "./smudge";
import { runStudioSmudgeWorker } from "./smudge-worker-client";
import { studioSmudgeRequestStrokeOptions } from "./smudge-worker-protocol";

import type { StudioRetouchWorkerRunMessage, StudioRetouchWorkerRunRequest } from "./retouch-worker-protocol";
import type { StudioSmudgeWorkerRunMessage, StudioSmudgeWorkerRunRequest } from "./smudge-worker-protocol";

const W = 60, H = 48;
const points = [{ x: 14, y: 20 }, { x: 40, y: 26 }, { x: 46, y: 34 }];

const tip: RetouchTip = {
  cells: Uint8Array.from({ length: RETOUCH_TIP_SIDE ** 2 }, (_, index) => ((index >> 7) % 24 < 12 ? 255 : 0)),
  follows: true, rest: 0, angle: 0.3, wander: 0,
  layers: [{
    width: 3, height: 2, texels: Uint8Array.from([0, 60, 120, 180, 240, 90]), kept: Uint8Array.from({ length: 256 }, (_, value) => value),
    reads: [{ uX: 0.7, uY: 0, u0: 0, vX: 0, vY: 0.7, v0: 0, weight: 1 }],
  }],
};
const broken = { ...tip, cells: new Uint8Array(7) };

const picture = () => Uint8ClampedArray.from({ length: W * H * 4 }, (_, index) => (index % 4 === 3 ? 255 : (index * 7) % 256));

/** 메시지를 구조 복제로 받아 진짜 계산을 하는 Worker. 받은 요청을 적어 둔다. */
function workerOf<Message extends { readonly request: object }, Request>(kind: "smudge" | "retouch", answer: (request: Message["request"]) => object) {
  const received: Request[] = [];
  class Worker {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror = null;
    onmessageerror = null;
    constructor() {
      queueMicrotask(() => this.tell({ type: `studio-${kind}/ready`, version: 1 }));
    }
    tell(data: object): void {
      this.onmessage?.({ data } as MessageEvent);
    }
    postMessage(message: Message, transfer: Transferable[]): void {
      const { request } = structuredClone(message, { transfer });
      received.push(structuredClone(request) as Request);
      this.tell({ type: `studio-${kind}/success`, version: 1, ...answer(request) });
    }
    terminate(): void {}
  }
  return { received, workerFactory: () => new Worker() as never };
}

const smudgeWorker = () => workerOf<StudioSmudgeWorkerRunMessage, StudioSmudgeWorkerRunRequest>("smudge", (request) => {
  const { data, w, h, points: path, radiusPx, strength } = request as StudioSmudgeWorkerRunRequest;
  return { data: smudgeStroke(data, w, h, path, radiusPx, strength, studioSmudgeRequestStrokeOptions(request as StudioSmudgeWorkerRunRequest)) };
});
const retouchWorker = () => workerOf<StudioRetouchWorkerRunMessage, StudioRetouchWorkerRunRequest>(
  "retouch", (request) => applyStudioRetouchWorkerRequest(request as StudioRetouchWorkerRunRequest),
);

const dodge = { radiusPx: 11, hardness: 0.5, exposure: 60, mode: "dodge", range: "midtones", sponge: "saturate" } as const;
const mix = { radiusPx: 11, hardness: 0.5, strength: 0.6, wetness: 0.5, pickup: 0.4, paintColor: { r: 200, g: 40, b: 30 } };

describe("붓끝 모양을 Worker로 보내기", () => {
  it("문지르기: Worker의 결과가 바로 계산한 것과 같고, 보낸 뒤에도 붓끝을 계속 쓸 수 있다", async () => {
    const { workerFactory } = smudgeWorker(), before = tip.cells.slice();
    const { data } = await runStudioSmudgeWorker({ data: picture(), w: W, h: H, points, radiusPx: 11, strength: 0.6, tip }, { workerFactory });
    expect(data).toEqual(smudgeStroke(picture(), W, H, points, 11, 0.6, { tip }));
    expect(data).not.toEqual(smudgeStroke(picture(), W, H, points, 11, 0.6));
    expect(tip.cells).toEqual(before);
  });

  it("닷지/번과 혼색: Worker의 결과가 바로 계산한 것과 같다", async () => {
    const dodged = await runStudioRetouchWorker(
      { kind: "dodge-burn", data: picture(), w: W, h: H, points, settings: { ...dodge, tip } }, { workerFactory: retouchWorker().workerFactory },
    );
    expect(dodged.data).toEqual(dodgeBurnStroke(picture(), W, H, points, { ...dodge, tip }));
    expect(dodged.data).not.toEqual(dodgeBurnStroke(picture(), W, H, points, dodge));
    const mixed = await runStudioRetouchWorker(
      { kind: "wet-mix", data: picture(), w: W, h: H, points, settings: { ...mix, tip } }, { workerFactory: retouchWorker().workerFactory },
    );
    expect(mixed.data).toEqual(wetMixStroke(picture(), W, H, points, { ...mix, tip }));
    expect(mixed.data).not.toEqual(wetMixStroke(picture(), W, H, points, mix));
  });

  it("둥근 붓의 요청에는 붓끝 항목이 없다", async () => {
    const smudge = smudgeWorker(), retouch = retouchWorker();
    await runStudioSmudgeWorker({ data: picture(), w: W, h: H, points, radiusPx: 11, strength: 0.6 }, smudge);
    await runStudioRetouchWorker({ kind: "dodge-burn", data: picture(), w: W, h: H, points, settings: dodge }, retouch);
    await runStudioRetouchWorker({ kind: "wet-mix", data: picture(), w: W, h: H, points, settings: mix }, retouch);
    expect(smudge.received.map((request) => "tip" in request)).toEqual([false]);
    expect(retouch.received.map(({ settings }) => "tip" in settings)).toEqual([false, false]);
  });

  it("칸 수가 어긋난 붓끝은 Worker로 보내지 않고 거절한다", async () => {
    const run = [
      () => runStudioSmudgeWorker({ data: picture(), w: W, h: H, points, radiusPx: 11, strength: 0.6, tip: broken }, smudgeWorker()),
      () => runStudioRetouchWorker({ kind: "dodge-burn", data: picture(), w: W, h: H, points, settings: { ...dodge, tip: broken } }, retouchWorker()),
      () => runStudioRetouchWorker({ kind: "wet-mix", data: picture(), w: W, h: H, points, settings: { ...mix, tip: broken } }, retouchWorker()),
    ];
    for (const start of run) await expect((async () => start())()).rejects.toThrow("브러시 모양이 올바르지 않아요.");
  });
});
