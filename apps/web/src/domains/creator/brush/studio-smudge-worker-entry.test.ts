/**
 * 문지르기 Worker 진입점(`studio-smudge.worker.ts`)을 실제로 평가해, 요청의 선택 항목(가장자리 단단함·색 섞기 방식)이
 * 클라이언트 → 구조화 복제 → Worker → `smudgeStroke` 옵션까지 빠지지 않고 닿는지 본다.
 *
 * Worker 전역을 흉내 내려고 `globalThis.postMessage`·`onmessage` 를 끼운 뒤 진입점 모듈을 새로 불러오고, 진입점이 건
 * `onmessage` 처리기를 꺼내 직접 부른다. 클라이언트와 진입점 사이는 실제 Worker 경계처럼 `structuredClone`(전송 목록 포함)으로
 * 오간다. 클라이언트나 Worker 가 두 항목 중 하나라도 떨어뜨리면 결과 픽셀이 달라져 실패한다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { smudgeStroke, type SmudgeStrokeOptions } from "../workspace/smudge";
import { runStudioSmudgeWorker, type StudioSmudgeWorkerLike } from "../workspace/smudge-worker-client";
import {
  studioSmudgeRequestStrokeOptions,
  studioSmudgeRequestTransfers,
  type StudioSmudgeWorkerResponseMessage,
  type StudioSmudgeWorkerRunMessage,
  type StudioSmudgeWorkerRunRequest,
} from "../workspace/smudge-worker-protocol";

type EntryHandler = (event: MessageEvent<StudioSmudgeWorkerRunMessage>) => void;

interface EntryPost {
  readonly message: StudioSmudgeWorkerResponseMessage;
  readonly transfer: Transferable[];
}

interface WorkerEntry {
  readonly handler: EntryHandler;
  /** 진입점이 `postMessage` 로 내보낸 것(첫 항목은 평가 직후의 ready). */
  readonly posted: EntryPost[];
}

const BOTH = { hardness: 0.6, mixModel: "pigment" } as const satisfies SmudgeStrokeOptions;

/** 두 색 띠가 번갈아 놓인 불투명 이미지 — 물감 혼색과 단단함이 모두 결과를 바꾼다. */
function request(extra: Pick<StudioSmudgeWorkerRunRequest, "hardness" | "mixModel"> = {}): StudioSmudgeWorkerRunRequest {
  const w = 24;
  const h = 16;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      data.set(Math.floor(x / 4) % 2 === 0 ? [0, 71, 171, 255] : [255, 211, 0, 255], (y * w + x) * 4);
    }
  }
  return { data, w, h, points: [{ x: 4, y: 8 }, { x: 20, y: 9 }], radiusPx: 5, strength: 0.7, ...extra };
}

/** 같은 입력을 `smudgeStroke` 에 직접 넣은 기대값. */
function expected(options?: SmudgeStrokeOptions): number[] {
  const { data, w, h, points, radiusPx, strength } = request();
  return Array.from(smudgeStroke(data, w, h, points, radiusPx, strength, options));
}

async function loadWorkerEntry(): Promise<WorkerEntry> {
  const posted: EntryPost[] = [];
  vi.resetModules();
  vi.stubGlobal("postMessage", (message: StudioSmudgeWorkerResponseMessage, transfer: Transferable[]) => {
    posted.push({ message, transfer });
  });
  vi.stubGlobal("onmessage", null);
  await import("../studio-smudge.worker");
  const handler: unknown = Reflect.get(globalThis, "onmessage");
  if (typeof handler !== "function") throw new Error("Worker 진입점이 onmessage 처리기를 걸지 않았어요.");
  return { handler: handler as EntryHandler, posted };
}

function runMessage(runRequest: StudioSmudgeWorkerRunRequest): StudioSmudgeWorkerRunMessage {
  return { type: "studio-smudge/run", version: 1, request: runRequest };
}

/** 메시지를 Worker 경계처럼 복제해 진입점에 넣고, 그 호출로 나온 응답만 돌려준다. */
function dispatch(entry: WorkerEntry, message: StudioSmudgeWorkerRunMessage): EntryPost[] {
  const received = structuredClone(message, { transfer: studioSmudgeRequestTransfers(message) });
  const before = entry.posted.length;
  entry.handler({ data: received } as MessageEvent<StudioSmudgeWorkerRunMessage>);
  return entry.posted.slice(before);
}

function successPixels(posts: readonly EntryPost[]): number[] {
  expect(posts).toHaveLength(1);
  const { message } = posts[0]!;
  if (message.type !== "studio-smudge/success") throw new Error(`성공 응답이 아니에요: ${message.type}`);
  return Array.from(message.data);
}

/** 실제 진입점에 연결한 Worker 대역. 클라이언트가 보낸 요청을 복제해 진입점에 넣고 응답을 복제해 돌려준다. */
class EntryBackedWorker implements StudioSmudgeWorkerLike {
  onmessage: StudioSmudgeWorkerLike["onmessage"] = null;
  onerror: StudioSmudgeWorkerLike["onerror"] = null;
  /** 클라이언트가 실제로 보낸 요청의 항목 이름(전송 직전 모양). */
  readonly sentKeys: string[][] = [];
  terminateCount = 0;

  constructor(private readonly entry: WorkerEntry) {
    // 진입점이 평가되며 내보낸 실제 ready 를 그대로 전달한다.
    queueMicrotask(() => this.deliver(entry.posted[0]!));
  }

  postMessage(message: StudioSmudgeWorkerRunMessage, transfer: Transferable[]): void {
    this.sentKeys.push(Object.keys(message.request).toSorted());
    const received = structuredClone(message, { transfer });
    const before = this.entry.posted.length;
    this.entry.handler({ data: received } as MessageEvent<StudioSmudgeWorkerRunMessage>);
    for (const post of this.entry.posted.slice(before)) this.deliver(post);
  }

  terminate(): void {
    this.terminateCount += 1;
  }

  private deliver(post: EntryPost): void {
    const returned = structuredClone(post.message, { transfer: post.transfer });
    this.onmessage?.({ data: returned } as MessageEvent<StudioSmudgeWorkerResponseMessage>);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("문지르기 Worker 요청의 선택 항목 → smudgeStroke 옵션", () => {
  it("두 항목만 옮기고 다른 요청 항목은 섞지 않는다", () => {
    expect(studioSmudgeRequestStrokeOptions(request(BOTH))).toStrictEqual({ hardness: 0.6, mixModel: "pigment" });
    expect(studioSmudgeRequestStrokeOptions({ hardness: 0 })).toStrictEqual({ hardness: 0, mixModel: undefined });
    expect(studioSmudgeRequestStrokeOptions({ mixModel: "rgb" })).toStrictEqual({ hardness: undefined, mixModel: "rgb" });
    expect(studioSmudgeRequestStrokeOptions(request())).toStrictEqual({ hardness: undefined, mixModel: undefined });
  });

  it("이 시험의 입력은 두 항목이 각각 결과를 바꾼다(아래 비교가 헛돌지 않게 하는 확인)", () => {
    const variants = [expected(), expected({ hardness: 0.6 }), expected({ mixModel: "pigment" }), expected(BOTH)];
    for (let a = 0; a < variants.length; a += 1) {
      for (let b = a + 1; b < variants.length; b += 1) expect(variants[a]).not.toEqual(variants[b]);
    }
    // 값이 undefined 인 옵션은 옵션을 생략한 것과 같다(항목이 없는 요청이 Worker 에서 받는 모양).
    expect(expected({ hardness: undefined, mixModel: undefined })).toEqual(expected());
  });
});

describe("문지르기 Worker 진입점", () => {
  it("평가되면 ready 를 알리고 onmessage 처리기를 건다", async () => {
    const entry = await loadWorkerEntry();
    expect(entry.posted).toEqual([{ message: { type: "studio-smudge/ready", version: 1 }, transfer: [] }]);
  });

  it("run 요청의 hardness·mixModel 을 smudgeStroke 옵션으로 쓴다", async () => {
    const entry = await loadWorkerEntry();
    const pixels = successPixels(dispatch(entry, runMessage(request(BOTH))));
    expect(pixels).toEqual(expected(BOTH));
    // 어느 한 항목이라도 Worker 에서 빠졌다면 아래 셋 중 하나와 같아진다.
    expect(pixels).not.toEqual(expected());
    expect(pixels).not.toEqual(expected({ hardness: 0.6 }));
    expect(pixels).not.toEqual(expected({ mixModel: "pigment" }));
  });

  it("항목을 하나씩만 실어도 그 항목만 반영한다", async () => {
    const entry = await loadWorkerEntry();
    expect(successPixels(dispatch(entry, runMessage(request({ hardness: 0.6 }))))).toEqual(expected({ hardness: 0.6 }));
    expect(successPixels(dispatch(entry, runMessage(request({ mixModel: "pigment" })))))
      .toEqual(expected({ mixModel: "pigment" }));
    expect(successPixels(dispatch(entry, runMessage(request({ mixModel: "rgb" }))))).toEqual(expected());
    expect(successPixels(dispatch(entry, runMessage(request({ hardness: 0 }))))).toEqual(expected());
  });

  it("두 항목이 없는 요청은 옵션 없이 부른 것과 같다", async () => {
    const entry = await loadWorkerEntry();
    expect(successPixels(dispatch(entry, runMessage(request())))).toEqual(expected());
  });

  it("결과 픽셀 버퍼는 전송 목록에 실어 돌려준다", async () => {
    const entry = await loadWorkerEntry();
    const [post] = dispatch(entry, runMessage(request(BOTH)));
    if (post?.message.type !== "studio-smudge/success") throw new Error("성공 응답이 아니에요.");
    expect(post.transfer).toEqual([post.message.data.buffer]);
  });
});

describe("문지르기 클라이언트 ↔ Worker 진입점 왕복", () => {
  it("클라이언트에 넘긴 hardness·mixModel 이 Worker 의 smudgeStroke 까지 닿는다", async () => {
    const entry = await loadWorkerEntry();
    const worker = new EntryBackedWorker(entry);
    const input = request(BOTH);

    const result = await runStudioSmudgeWorker(input, { workerFactory: () => worker });

    expect(result.execution).toBe("worker");
    const pixels = Array.from(result.data);
    expect(pixels).toEqual(expected(BOTH));
    // 클라이언트나 Worker 가 한 항목이라도 떨어뜨리면 아래 셋 중 하나와 같아진다.
    expect(pixels).not.toEqual(expected());
    expect(pixels).not.toEqual(expected({ hardness: 0.6 }));
    expect(pixels).not.toEqual(expected({ mixModel: "pigment" }));
    expect(worker.sentKeys).toEqual([["data", "h", "hardness", "mixModel", "points", "radiusPx", "strength", "w"]]);
    expect(input.data.byteLength).toBe(0); // 픽셀 소유권은 예전처럼 Worker 로 넘어간다.
    expect(worker.terminateCount).toBe(1);
  });

  it.each([
    ["단단함만", { hardness: 0.6 }, ["data", "h", "hardness", "points", "radiusPx", "strength", "w"]],
    ["색 섞기 방식만", { mixModel: "pigment" }, ["data", "h", "mixModel", "points", "radiusPx", "strength", "w"]],
  ] as const)("%s 실은 요청도 그대로 왕복한다", async (_label, extra, keys) => {
    const entry = await loadWorkerEntry();
    const worker = new EntryBackedWorker(entry);
    const result = await runStudioSmudgeWorker(request(extra), { workerFactory: () => worker });
    expect(Array.from(result.data)).toEqual(expected(extra));
    expect(worker.sentKeys).toEqual([keys]);
  });

  it("두 항목이 없는 요청은 예전과 같은 항목만 보내고 결과도 예전과 같다", async () => {
    const entry = await loadWorkerEntry();
    const worker = new EntryBackedWorker(entry);
    const result = await runStudioSmudgeWorker(request(), { workerFactory: () => worker });
    expect(Array.from(result.data)).toEqual(expected());
    expect(worker.sentKeys).toEqual([["data", "h", "points", "radiusPx", "strength", "w"]]);
  });

  it("직접 실행과 Worker 실행의 결과가 같다(두 항목 포함)", async () => {
    const entry = await loadWorkerEntry();
    const viaWorker = await runStudioSmudgeWorker(request(BOTH), { workerFactory: () => new EntryBackedWorker(entry) });
    const direct = await runStudioSmudgeWorker(request(BOTH), { executionMode: "direct" });
    expect(direct.execution).toBe("direct");
    expect(Array.from(direct.data)).toEqual(Array.from(viaWorker.data));
  });
});
