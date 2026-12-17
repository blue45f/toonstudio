/** Worker 안에서 선택을 굳은 마스크로 래스터화하고 테두리(여백 포함) 또는 안쪽 플래시 덮임 정도를 계산한다. */
import { computeStudioSelectionBorderCoverage, planStudioSelectionBorderDrawMask } from "./studio-selection-border-draw";
import {
  assertStudioSelectionBorderDrawWorkerRequest,
  isStudioSelectionInnerFlashWorkerRequest,
  type StudioSelectionDrawWorkerRequest,
} from "./studio-selection-border-draw-worker-protocol";
import { computeStudioSelectionInnerFlashCoverage, planStudioSelectionInnerFlashMask } from "./studio-selection-inner-flash";

import { paintSelectionMaskSteps, type SelectionMaskPlan } from "../studio-selection-tools";

/** 계획을 오프스크린 캔버스에 칠해 알파(반전 반영)를 읽는다. 쓸 선택이 없으면 전부 0이다. */
function readPaddedMaskAlpha(plan: SelectionMaskPlan): Uint8ClampedArray {
  if (typeof OffscreenCanvas !== "function") {
    throw new Error("선택 테두리 그리기에 필요한 오프스크린 캔버스를 사용할 수 없어요.");
  }
  const canvas = new OffscreenCanvas(plan.width, plan.height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("선택 테두리 마스크를 준비하지 못했어요.");
  try {
    paintSelectionMaskSteps(context, plan);
    const data = context.getImageData(0, 0, plan.width, plan.height).data;
    const alpha = new Uint8ClampedArray(plan.width * plan.height);
    for (let index = 0; index < alpha.length; index += 1) {
      alpha[index] = plan.invert ? 255 - data[index * 4 + 3]! : data[index * 4 + 3]!;
    }
    return alpha;
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

export function executeStudioSelectionBorderDrawRequest(
  request: StudioSelectionDrawWorkerRequest,
  readMask: (plan: SelectionMaskPlan) => Uint8ClampedArray = readPaddedMaskAlpha,
): Uint8ClampedArray {
  assertStudioSelectionBorderDrawWorkerRequest(request);
  if (isStudioSelectionInnerFlashWorkerRequest(request)) {
    const flashPlan = planStudioSelectionInnerFlashMask(request.selection, request, request);
    return flashPlan ? computeStudioSelectionInnerFlashCoverage(readMask(flashPlan), request) : new Uint8ClampedArray(request.width * request.height);
  }
  const plan = planStudioSelectionBorderDrawMask(request.selection, request, request);
  if (!plan) return new Uint8ClampedArray(request.width * request.height);
  return computeStudioSelectionBorderCoverage(readMask(plan), request);
}
