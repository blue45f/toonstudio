import { describe, expect, it, vi } from "vitest";

import {
  drawStudioSelectionBorder,
  isStudioSelectionInnerFlashDrawRequest,
  type StudioSelectionBorderDrawIo,
  type StudioSelectionBorderDrawModel,
} from "./studio-selection-border-draw-apply";
import {
  computeStudioSelectionBorderCoverage,
  parseStudioSelectionBorderHexColor,
  planStudioSelectionBorderDrawMask,
} from "./studio-selection-border-draw";
import { runStudioSelectionBorderDrawWorker, type StudioSelectionBorderDrawWorkerLike } from "./studio-selection-border-draw-client";
import {
  assertStudioSelectionBorderDrawWorkerRequest,
  isStudioSelectionInnerFlashWorkerRequest,
  STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION,
  type StudioSelectionBorderDrawWorkerRequest,
  type StudioSelectionBorderDrawWorkerResponseMessage,
  type StudioSelectionBorderDrawWorkerRunMessage,
  type StudioSelectionDrawWorkerRequest,
  type StudioSelectionInnerFlashWorkerRequest,
} from "./studio-selection-border-draw-worker-protocol";
import { executeStudioSelectionBorderDrawRequest } from "./studio-selection-border-draw-worker-runtime";
import { computeStudioSelectionInnerFlashCoverage } from "./studio-selection-inner-flash";
import { STUDIO_SELECTION_INNER_FLASH_DEFAULTS } from "./studio-selection-inner-flash-options";

import { buildSelectionMaskPlan, type PixelSelection, type SelectionMaskPlan } from "../studio-selection-tools";

import type { El } from "../studio-element-model";

const version = STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION;
const DEFAULTS = STUDIO_SELECTION_INNER_FLASH_DEFAULTS;
const FLASH_REQUEST_ERROR = "안쪽 플래시 Worker 요청이 올바르지 않아요.";

const triangle: PixelSelection = {
  subpaths: [{ mode: "add", points: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.2 }, { x: 0.5, y: 0.9 }] }],
  featherPx: 3,
  invert: false,
};

function flashRequest(overrides: Partial<StudioSelectionInnerFlashWorkerRequest> = {}): StudioSelectionInnerFlashWorkerRequest {
  return { kind: "inner-flash", width: 64, height: 48, flash: DEFAULTS, selection: triangle, flipX: true, flipY: false, ...overrides };
}

function borderRequest(overrides: Partial<StudioSelectionBorderDrawWorkerRequest> = {}): StudioSelectionBorderDrawWorkerRequest {
  return { width: 37, height: 29, widthPx: 2.5, placement: "inside", canvasEdge: true, selection: triangle, flipX: false, flipY: true, ...overrides };
}

/** 계획 크기에서 결정적인 부드러운 원판 알파(Worker 의 오프스크린 캔버스 대신). */
function discAlpha(plan: SelectionMaskPlan): Uint8ClampedArray {
  const alpha = new Uint8ClampedArray(plan.width * plan.height);
  const r = Math.min(plan.width, plan.height) * 0.35;
  for (let y = 0; y < plan.height; y += 1) {
    for (let x = 0; x < plan.width; x += 1) {
      const distance = Math.sqrt((x + 0.5 - plan.width / 2) ** 2 + (y + 0.5 - plan.height / 2) ** 2);
      alpha[y * plan.width + x] = Math.round(255 * Math.min(1, Math.max(0, r + 0.5 - distance)));
    }
  }
  return alpha;
}

class FakeWorker implements StudioSelectionBorderDrawWorkerLike {
  onmessage: StudioSelectionBorderDrawWorkerLike["onmessage"] = null;
  onerror: StudioSelectionBorderDrawWorkerLike["onerror"] = null;
  readonly posted: StudioSelectionBorderDrawWorkerRunMessage[] = [];
  terminated = 0;
  postMessage(message: StudioSelectionBorderDrawWorkerRunMessage): void {
    this.posted.push(message);
  }
  terminate(): void {
    this.terminated += 1;
  }
  emit(message: StudioSelectionBorderDrawWorkerResponseMessage): void {
    this.onmessage?.({ data: message } as MessageEvent<StudioSelectionBorderDrawWorkerResponseMessage>);
  }
}

describe("안쪽 플래시 Worker 요청 형식", () => {
  it("올바른 요청은 지나가고, 잘못된 크기·설정·선택·뒤집기는 안쪽 플래시 문구로 거절한다", () => {
    expect(() => assertStudioSelectionBorderDrawWorkerRequest(flashRequest())).not.toThrow();
    const invalid: StudioSelectionInnerFlashWorkerRequest[] = [
      flashRequest({ flash: { ...DEFAULTS, density: 0 } }),
      flashRequest({ flash: undefined as never }),
      flashRequest({ width: 0 }),
      flashRequest({ width: 8193 }),
      flashRequest({ width: 4097, height: 4097 }),
      flashRequest({ selection: null as never }),
      flashRequest({ flipX: "no" as never }),
      flashRequest({ flash: { ...DEFAULTS, seed: 1.5 } }),
    ];
    for (const request of invalid) {
      expect(() => assertStudioSelectionBorderDrawWorkerRequest(request), JSON.stringify(request)).toThrow(new RangeError(FLASH_REQUEST_ERROR));
    }
    // kind 가 없으면 지금처럼 테두리 요청으로 검사한다.
    expect(() => assertStudioSelectionBorderDrawWorkerRequest(borderRequest())).not.toThrow();
    expect(() => assertStudioSelectionBorderDrawWorkerRequest(borderRequest({ widthPx: 0 })))
      .toThrow(new RangeError("선택 테두리 그리기 Worker 요청이 올바르지 않아요."));
    expect(isStudioSelectionInnerFlashWorkerRequest(flashRequest())).toBe(true);
    expect(isStudioSelectionInnerFlashWorkerRequest(borderRequest())).toBe(false);
  });
});

describe("안쪽 플래시 Worker 실행부", () => {
  it("페더 없는 캔버스 크기 계획을 한 번 읽어 코어와 같은 덮임을 내고, 쓸 선택이 없으면 읽지 않고 0 을 낸다", () => {
    const request = flashRequest();
    const plans: SelectionMaskPlan[] = [];
    const coverage = executeStudioSelectionBorderDrawRequest(request, (plan) => {
      plans.push(plan);
      return discAlpha(plan);
    });
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ width: 64, height: 48, featherPx: 0, invert: false });
    expect(plans[0]).toEqual(buildSelectionMaskPlan({ ...triangle, featherPx: 0 }, 64, 48, { flipX: true, flipY: false }));
    expect(coverage).toEqual(computeStudioSelectionInnerFlashCoverage(discAlpha(plans[0]), request));
    expect(coverage.some((value) => value > 0)).toBe(true);

    const readMask = vi.fn(discAlpha);
    const empty = executeStudioSelectionBorderDrawRequest(flashRequest({ selection: { subpaths: [], featherPx: 0, invert: false } }), readMask);
    expect(empty).toEqual(new Uint8ClampedArray(64 * 48));
    expect(readMask).not.toHaveBeenCalled();
  });

  it("테두리 요청은 지금과 같은 계획과 덮임을 낸다", () => {
    for (const placement of ["inside", "center", "outside"] as const) {
      for (const canvasEdge of [true, false]) {
        const request = borderRequest({ placement, canvasEdge });
        const plan = planStudioSelectionBorderDrawMask(request.selection, request, request);
        if (!plan) throw new Error("테두리 계획이 있어야 한다");
        expect(executeStudioSelectionBorderDrawRequest(request, discAlpha), `${placement}/${canvasEdge}`)
          .toEqual(computeStudioSelectionBorderCoverage(discAlpha(plan), request));
      }
    }
  });
});

describe("안쪽 플래시 Worker 클라이언트", () => {
  it("준비 신호 뒤에 같은 실행 메시지로 안쪽 플래시 요청을 보내고 결과를 돌려준다", async () => {
    const worker = new FakeWorker();
    const pending = runStudioSelectionBorderDrawWorker(flashRequest(), { workerFactory: () => worker });
    worker.emit({ type: "studio-selection-border-draw/ready", version });
    expect(worker.posted).toEqual([{ type: "studio-selection-border-draw/run", version, request: flashRequest() }]);
    const coverage = new Uint8ClampedArray(64 * 48).fill(7);
    worker.emit({ type: "studio-selection-border-draw/success", version, coverage });
    await expect(pending).resolves.toBe(coverage);
    expect(worker.terminated).toBe(1);
  });

  it("잘못된 안쪽 플래시 요청은 Worker 를 만들기 전에 거절한다", async () => {
    const workerFactory = vi.fn(() => new FakeWorker());
    await expect(runStudioSelectionBorderDrawWorker(flashRequest({ flash: { ...DEFAULTS, density: 0 } }), { workerFactory }))
      .rejects.toThrow(FLASH_REQUEST_ERROR);
    expect(workerFactory).not.toHaveBeenCalled();
  });
});

type FakeImage = { readonly naturalWidth: number; readonly naturalHeight: number };

const modelSelection: PixelSelection = { subpaths: [], featherPx: 0, invert: true };

function model(): StudioSelectionBorderDrawModel {
  const element = { id: "img", type: "image", x: 0, y: 0, width: 40, height: 20, src: "data:image/png;base64,AAA", flipped: true } as El;
  return {
    selected: element,
    selectedReadableImageSource: element.type === "image" ? element.src : undefined,
    pixelSel: modelSelection,
    elements: [element],
    groups: [],
    masterEditMode: false,
    activeSurfaceReviewLocked: false,
    collaborationDocumentLocked: false,
    commit: vi.fn(() => true),
    resetPixelSelectionState: vi.fn(),
  } as StudioSelectionBorderDrawModel;
}

function io(coverage = new Uint8ClampedArray(8).fill(255)) {
  return {
    loadImage: vi.fn(async (): Promise<FakeImage> => ({ naturalWidth: 4, naturalHeight: 2 })),
    coverage: vi.fn(async (_request: StudioSelectionDrawWorkerRequest, _signal: AbortSignal) => coverage),
    compose: vi.fn(async (_image: FakeImage, _overlay: Uint8ClampedArray<ArrayBuffer>, _signal: AbortSignal) => "data:image/png;base64,NEW"),
    resolveColor: vi.fn(parseStudioSelectionBorderHexColor),
  } satisfies StudioSelectionBorderDrawIo<FakeImage>;
}

describe("안쪽 플래시 반영", () => {
  const request = { kind: "inner-flash", color: "#102030", flash: DEFAULTS } as const;

  it("같은 반영 경로로 자연 크기·뒤집기와 설정을 Worker 에 넘기고 commit 한 번 뒤 선택 이력을 새로 만든다", async () => {
    expect(isStudioSelectionInnerFlashDrawRequest(request)).toBe(true);
    expect(isStudioSelectionInnerFlashDrawRequest({ widthPx: 2, placement: "inside", canvasEdge: true, color: "#102030" })).toBe(false);
    const current = model();
    const fake = io();
    await expect(drawStudioSelectionBorder(() => current, request, new AbortController().signal, fake)).resolves.toBe("applied");
    expect(fake.coverage).toHaveBeenCalledTimes(1);
    expect(fake.coverage.mock.calls[0][0]).toStrictEqual({
      kind: "inner-flash", width: 4, height: 2, flash: DEFAULTS, selection: modelSelection, flipX: true, flipY: false,
    });
    expect([...fake.compose.mock.calls[0][1].subarray(0, 4)]).toEqual([16, 32, 48, 255]);
    expect(current.commit).toHaveBeenCalledTimes(1);
    expect(current.commit).toHaveBeenCalledWith([expect.objectContaining({ id: "img", src: "data:image/png;base64,NEW" })]);
    expect(current.resetPixelSelectionState).toHaveBeenCalledTimes(1);
  });

  it("그릴 선이 없으면 empty 이고 바꾸지 않는다", async () => {
    const current = model();
    await expect(drawStudioSelectionBorder(() => current, request, new AbortController().signal, io(new Uint8ClampedArray(8))))
      .resolves.toBe("empty");
    expect(current.commit).not.toHaveBeenCalled();
    expect(current.resetPixelSelectionState).not.toHaveBeenCalled();
  });
});
