import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS } from "../brush/living-ink-gpu-protocol";
import { STUDIO_LIVING_INK_EXECUTION_ENGINE_VERSION } from "../studio-living-ink-execution-protocol";
import { bindStudioCuttoonStagePointersReleaseSpecialist } from "./studio-cuttoon-stage-pointers-release-specialist";

import type { DrawEl, El, ImageEl } from "../studio-element-model";
import type { StudioCuttoonStagePointersApi } from "./studio-cuttoon-stage-pointers-api";
import type { StudioCuttoonStagePointersHost } from "./studio-cuttoon-stage-pointers-types";

const WIDTH = 1200;
const HEIGHT = 1600;

/** 물감이 화면 오른쪽(900~1000)에 남은 결과. 그림은 페이지의 절반 크기로 나온다. */
function finish(canvasW: number) {
  const route = { routeKey: "route", strokeId: "ink", kind: "living-ink" };
  const state = { strokeId: "ink", pageId: "page", surfaceKey: "surface", route };
  const frame = {
    receipt: {
      kind: "studio-living-ink-execution-receipt", version: 1, engineVersion: STUDIO_LIVING_INK_EXECUTION_ENGINE_VERSION, requestId: 1, revision: 1,
      operationKind: "advance", backend: "webgl2-offscreen-half-float", displaySha256: `sha256:${"b".repeat(64)}`, operationSha256: `sha256:${"c".repeat(64)}`,
      dirtyBounds: { x: 0, y: 0, width: 1, height: 1 }, dirtyTileCount: 1, passCount: 1, pressureIterations: 1, simulationTicks: 1, elapsedMilliseconds: 1,
      fixedPigmentPolicy: "immutable", dryingWindowSeconds: 2, fixDurationSeconds: 1,
    },
  };
  const commit = vi.fn<(next: El[]) => boolean>(() => true);
  const setError = vi.fn();
  const ref = <T>(current: T) => ({ current });
  const host = {
    canvasW, canvasH: HEIGHT, pages: [{ id: "page", elements: [], canvasH: HEIGHT }], pagesHistoryRef: ref([]), pagesHiRef: ref(0), currentPageIdRef: ref("page"),
    activeSurfaceReviewLockedRef: ref(false), collaborationAccessRef: ref({ locked: false }), commit, setError,
    livingInkStrokeRef: ref(state), livingInkConfigRef: ref({ displayWidth: 600, displayHeight: 800, fieldWidth: 600, fieldHeight: 800, coarseBase: 128, seed: 1,
      material: DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS, displayMode: "composite" }),
    livingInkCoordinatorRef: ref({
      finishStroke: async () => ({ frame, journal: [{ kind: "advance", version: 1, sequence: 1, fixedTicks: 1 }] }),
      acceptFinishedStroke: () => true, rollbackFinishedStroke: async () => undefined, cancelStroke: async () => undefined,
    }),
    livingInkOverlaySurfaceRef: ref({
      binding: { surfaceKey: "surface", projection: {} },
      renderer: {
        clear: vi.fn(),
        presentCanonical: async () => ({
          src: "data:image/png;base64,iVBORw0KGgo=", pngSha256: `sha256:${"a".repeat(64)}`, width: 600, height: 800,
          alphaCoverage: { pixelCount: 100, bounds: { x: 450, y: 100, width: 50, height: 50 } },
        }),
      },
    }),
    livingInkCanonicalHandoffRef: ref(null), livingInkAcceptedAuthorityRef: ref(null), livingInkRejectedAuthorityRef: ref(null), livingInkFinalizingRef: ref(false),
    livingInkOverlayVisibleRef: ref(false), livingInkWaterNoopStrokeIdsRef: ref(new Set()), studioStrokeSurfaceRouteRef: ref(null), liveDraftLayerRef: ref(null),
    armStudioLivingInkCanonicalHandoffTimeout: vi.fn(), clearStudioLivingInkRetainedDraftPixels: vi.fn(), releaseLivingInkInputPointer: vi.fn(),
    onStudioLivingInkOverlayPresented: vi.fn(), setLivingInkBusy: vi.fn(), setLivingInkScope: vi.fn(), setSelectedId: vi.fn(), announceDrawingShortcut: vi.fn(),
  };
  const api = {} as StudioCuttoonStagePointersApi;
  bindStudioCuttoonStagePointersReleaseSpecialist(host as unknown as StudioCuttoonStagePointersHost, api,
    { physicsFrameUnverified: () => "확인 못 함", textureResultUnverified: () => "확인 못 함" });
  const stroke = { id: "ink", type: "draw", mode: "pen", kind: "freehand", points: [920, 220, 980, 280], pressures: [0.5, 0.5], stroke: "#112233", strokeWidth: 8 } as DrawEl;
  return { done: api.finishStudioLivingInkStroke(state as never, stroke), commit, setError };
}

describe("수채 번짐 획을 넓은 페이지에 저장한다", () => {
  it("720px 오른쪽에 그은 획도 저장하고, 결과 그림이 페이지를 그대로 덮는다", async () => {
    const { done, commit, setError } = finish(WIDTH);
    await done;
    expect(setError).not.toHaveBeenCalled();
    const picture = commit.mock.calls[0]![0].find((element): element is ImageEl => element.type === "image");
    expect(picture).toMatchObject({ x: 0, y: 0, width: WIDTH, height: HEIGHT, livingInkReceipt: { documentWidth: WIDTH } });
  });
});
