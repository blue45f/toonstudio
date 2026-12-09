// @vitest-environment jsdom
import { resetLayeredStagePersistence, restoreLayeredStagePersistenceLocks } from "../../../../../../tests/fixtures/layered-stage-persistence";
import {
  exportComfyUiContiWorkflowJson,
  inspectComfyInputRasterBytes,
  parseScenarioToNodeGraph,
} from "@toonstudio/contracts/scenario-node-pipeline";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import { StudioFreshIdeasV2WorkbenchCard } from "../fresh-ideas/StudioFreshIdeasV2WorkbenchCard";
import {
  withLayerComfyRecipe,
  serializeLayerComfyRecipeManifestJson,
} from "../generative/layered-stage-comfy-recipe-store";
import { StudioLayeredStageWorkbench } from "../generative/StudioLayeredStageWorkbench";
import type { ScenarioFetchFn } from "../motion-webtoon/scenario-runtime-endpoint-client";
import { StudioScenarioNodeWorkbench } from "../motion-webtoon/StudioScenarioNodeWorkbench";
import {
  applyBalloonSafeZoneMaskToRgba,
  renderStoryboardCutSafeZoneGuideDataUrl,
} from "./studio-comfy-balloon-safezone-mask";
import { clearStagedStudioComfyLineartGuide } from "./studio-comfy-lineart-guide-bridge";
import {
  clearStagedContiForLayeredStage,
  decodeContiRoundtripDataUrl,
  extractSeedFromComfyWorkflowJson,
  readStagedContiForLayeredStage,
  stageContiForLayeredStage,
} from "./studio-conti-layered-roundtrip-bridge";

vi.mock("../studio-local-database-runtime", async () => ({
  acquireStudioLocalDatabase: (await import("../../../../../../tests/fixtures/layered-stage-persistence")).acquireLayeredStageTestDatabase,
  retryFailedStudioLocalDatabaseOpen: async () => false,
}));
vi.mock("../studio-asset-library-sqlite-opfs-repository", async () => ({
  acquireProductStudioAssetCasStore: (await import("../../../../../../tests/fixtures/layered-stage-persistence")).acquireLayeredStageTestAssets,
}));

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => null,
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/user-ai-store")>()),
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));

const origGetContext = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  "getContext"
);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearStagedContiForLayeredStage(null);
  clearStagedStudioComfyLineartGuide(null);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number
      ) {}
    }
  );
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async (blob: Blob) => {
      const inspected = inspectComfyInputRasterBytes(
        new Uint8Array(await blob.arrayBuffer())
      );
      return {
        width: inspected.width,
        height: inspected.height,
        close: vi.fn(),
      };
    })
  );
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: function (this: HTMLCanvasElement) {
      return {
        putImageData: vi.fn(),
        drawImage: vi.fn(),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
        }),
        fillRect: vi.fn(),
        clearRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        scale: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
      };
    },
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (origGetContext) {
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      "getContext",
      origGetContext
    );
  } else {
    Reflect.deleteProperty(HTMLCanvasElement.prototype, "getContext");
  }
});

describe("말풍선 안전영역 마스크 ControlNet 가이드 + ComfyUI 레시피 박제·복원 검증", () => {
  it("말풍선 안전영역 배제 박스는 순백색(255)으로 비우고 피사체 앵커를 보완 구도 영역으로 이동시킨다", () => {
    const w = 120;
    const h = 160;
    const darkInk = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      darkInk[i * 4] = 15;
      darkInk[i * 4 + 1] = 15;
      darkInk[i * 4 + 2] = 15;
      darkInk[i * 4 + 3] = 255;
    }

    const plan = applyBalloonSafeZoneMaskToRgba(
      darkInk,
      w,
      h,
      "top-right-lead"
    );
    expect(plan.exclusionRects).toHaveLength(1);
    expect(plan.subjectAnchor.cx).toBeLessThan(Math.round(w * 0.45));

    const rect = plan.exclusionRects[0]!;
    const insideIdx = ((rect.y + 4) * w + (rect.x + 4)) * 4;
    expect(Array.from(darkInk.subarray(insideIdx, insideIdx + 4))).toEqual([
      255, 255, 255, 255,
    ]);

    // 좌하단 인물 영역 먹선은 그대로 보존된다
    const subjectSideIdx = ((h - 12) * w + 12) * 4;
    expect(
      Array.from(darkInk.subarray(subjectSideIdx, subjectSideIdx + 4))
    ).toEqual([15, 15, 15, 255]);

    // 결정론 스토리보드 PNG 가이드가 엄격한 PNG 바이너리 검사를 통과한다
    const guide = renderStoryboardCutSafeZoneGuideDataUrl({
      layout: "dual-diagonal",
      cameraShotCode: "LOW",
    });
    const pngBytes = decodeContiRoundtripDataUrl(guide.dataUrl);
    const inspected = inspectComfyInputRasterBytes(pngBytes);
    expect(inspected.mime).toBe("image/png");
    expect(inspected.width).toBe(guide.width);
    expect(inspected.height).toBe(guide.height);
  });

  it("ComfyUI 워크플로 시드 추출 및 2D 레이어 레시피 스냅샷 박제·매니페스트 직렬화를 무손실 수행한다", () => {
    const graph = parseScenarioToNodeGraph({
      title: "레시피 검증 원고",
      rawScenarioText:
        "S#1. 중앙역 승강장 (밤)\n주은이 야간 열차를 바라본다.\n주은: 시드 해시를 확인해야 해.",
    });
    const cutId = graph.scenes[0]!.cuts[0]!.id;
    const workflowJson = exportComfyUiContiWorkflowJson(graph, cutId, {
      templateId: "controlnet-ipadapter-hybrid",
      checkpointName: "illustrious_toon_xl.safetensors",
      controlNetName: "control_lineart_sdxl.safetensors",
      guideImageName: "safezone_guide.png",
      faceReferenceImageName: "jueun_front.png",
    });

    const extractedSeed = extractSeedFromComfyWorkflowJson(workflowJson);
    expect(extractedSeed).not.toBeNull();
    expect(extractedSeed).toBeGreaterThan(0);

    const staged = stageContiForLayeredStage({
      actorId: "creator-1",
      targetStage: "lineart",
      projectTitle: "레시피 검증 원고",
      sceneNumber: 1,
      cutId,
      dataUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
      recipe: {
        templateId: "controlnet-ipadapter-hybrid",
        workflowJson,
        checkpointName: "illustrious_toon_xl.safetensors",
        controlNetName: "control_lineart_sdxl.safetensors",
        guideImageName: "safezone_guide.png",
        faceReferenceImageName: "jueun_front.png",
        promptFingerprint: "fp-scene-1-cut-1",
      },
    });

    expect(staged.recipeSnapshot?.seed).toBe(extractedSeed);
    expect(staged.recipeSnapshot?.imageContentHash).toMatch(/^[0-9a-f]{16}$/u);
    expect(
      readStagedContiForLayeredStage("creator-1")?.recipeSnapshot?.checkpointName
    ).toBe("illustrious_toon_xl.safetensors");

    const map = withLayerComfyRecipe(
      {},
      "layer-roundtrip-1",
      staged.recipeSnapshot!
    );
    expect(map["layer-roundtrip-1"]?.guideImageName).toBe("safezone_guide.png");
    expect(withLayerComfyRecipe({}, "independent-layer", staged.recipeSnapshot!)).not.toHaveProperty("layer-roundtrip-1");

    const manifest = JSON.parse(
      serializeLayerComfyRecipeManifestJson({
        documentId: "doc-42",
        documentTitle: "레시피 검증 원고",
        layerId: "layer-roundtrip-1",
        layerName: "02 선화 · 씬 #1 콘티",
        recipe: staged.recipeSnapshot!,
      })
    ) as { schema: string; recipe: { seed: number } };
    expect(manifest.schema).toBe("toonstudio.comfy-layer-provenance/1");
    expect(manifest.recipe.seed).toBe(extractedSeed);
  });

  it("말풍선 여백 가이드 전송 → ComfyUI 렌더링 → 2D 선화 레시피 박제 → 드리프트 이후 1클릭 레시피 복원까지 실시간 폐루프로 동작한다", async () => {
    const pngBytes = Uint8Array.from(atob(LAYERED_TEST_PNG), (c) =>
      c.charCodeAt(0)
    );
    const fetchMock = vi.fn<ScenarioFetchFn>(async (url) => {
      if (url.endsWith("/upload/image")) {
        return new Response(
          JSON.stringify({
            name: "safezone_uploaded_guide.png",
            subfolder: "",
            type: "input",
          }),
          { headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/prompt")) {
        return new Response(
          JSON.stringify({ prompt_id: "provenance-job-1" }),
          { headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/history/provenance-job-1")) {
        return new Response(
          JSON.stringify({
            "provenance-job-1": {
              outputs: {
                "15": {
                  images: [
                    { filename: "conti.png", subfolder: "", type: "output" },
                  ],
                },
              },
            },
          }),
          { headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/view?")) {
        return new Response(pngBytes, {
          headers: { "Content-Type": "image/png" },
        });
      }
      throw new Error(`예상하지 않은 요청: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <div>
        <StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />
        <StudioLayeredStageWorkbench />
      </div>
    );

    await waitFor(
      () =>
        expect(
          screen.getByRole("button", { name: "새 레이어" }).hasAttribute("disabled")
        ).toBe(false),
      { timeout: 5000 },
    );

    // 1) 2D 작화대에서 "대각 S-커브 2단 여백" 선택 후 ControlNet 가이드 전송
    fireEvent.change(screen.getByTestId("layered-balloon-safezone-select"), {
      target: { value: "dual-diagonal" },
    });
    fireEvent.click(screen.getByTestId("layered-send-layer-to-controlnet-btn"));

    // 2) 시나리오 런타임 브리지 카드에 말풍선 여백 마스크 배지 실시간 표시 확인
    await waitFor(() =>
      expect(
        screen.getByTestId("runtime-studio-guide-safezone-badge").textContent
      ).toContain("말풍선 여백: 대각 S-커브 2단")
    );

    // 3) ComfyUI 주소 설정 -> 가이드 서버 업로드 반영 -> ControlNet 모델명 입력 -> 렌더링 실행
    fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
      target: { value: "https://comfy.example" },
    });
    fireEvent.click(screen.getByTestId("runtime-apply-studio-guide-btn"));

    await waitFor(() =>
      expect(
        (
          screen.getByTestId(
            "runtime-comfyui-template-select"
          ) as HTMLSelectElement
        ).value
      ).toBe("controlnet-lineart")
    );
    expect(
      (screen.getByTestId("runtime-comfyui-guide-input") as HTMLInputElement)
        .value
    ).toBe("safezone_uploaded_guide.png");

    fireEvent.change(screen.getByTestId("runtime-comfyui-controlnet-input"), {
      target: { value: "control_lineart_sdxl.safetensors" },
    });
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));

    await waitFor(() =>
      expect(screen.getByTestId("conti-send-to-lineart-1")).toBeTruthy()
    );

    // 4) 04 콘티 이미지를 2D 02 선화 레이어로 역전송 -> 수신 배너에 레시피 박제 배지 확인 후 삽입
    fireEvent.click(screen.getByTestId("conti-send-to-lineart-1"));

    await waitFor(() =>
      expect(
        screen.getByTestId("layered-incoming-conti-recipe-badge").textContent
      ).toContain("레시피 박제: controlnet-lineart")
    );
    fireEvent.click(screen.getByTestId("layered-apply-incoming-conti-btn"));

    await waitFor(() =>
      expect(
        screen.getByTestId("layered-active-comfy-recipe-card").textContent
      ).toContain("safezone_uploaded_guide.png")
    );

    // 5) 환경 드리프트 시뮬레이션: 시나리오 런타임 템플릿을 sdxl-base로 변경
    fireEvent.change(screen.getByTestId("runtime-comfyui-template-select"), {
      target: { value: "sdxl-base" },
    });
    expect(
      (
        screen.getByTestId(
          "runtime-comfyui-template-select"
        ) as HTMLSelectElement
      ).value
    ).toBe("sdxl-base");

    // 6) 2D 레이어의 "이 레이어 레시피로 ComfyUI 설정 복원" 원클릭 -> 즉시 controlnet-lineart 및 파일명 복원 검증
    fireEvent.click(screen.getByTestId("layered-restore-comfy-recipe-btn"));

    await waitFor(() =>
      expect(
        (
          screen.getByTestId(
            "runtime-comfyui-template-select"
          ) as HTMLSelectElement
        ).value
      ).toBe("controlnet-lineart")
    );
    expect(
      (
        screen.getByTestId(
          "runtime-comfyui-controlnet-input"
        ) as HTMLInputElement
      ).value
    ).toBe("control_lineart_sdxl.safetensors");
    expect(
      (screen.getByTestId("runtime-comfyui-guide-input") as HTMLInputElement)
        .value
    ).toBe("safezone_uploaded_guide.png");
  });

  it("Fresh Ideas 4컷 스토리보드 프리뷰에서 말풍선 안전영역 ControlNet 가이드를 시나리오 런타임으로 즉시 전송한다", async () => {
    render(
      <div>
        <StudioFreshIdeasV2WorkbenchCard
          sourceTitle="야간 열차 1화"
          sourceSummaryKo="말풍선 여백과 시드 레시피를 잠그면 콘티 재작업이 사라진다."
        />
        <StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />
      </div>
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));

    await waitFor(() =>
      expect(screen.getByTestId("fresh-ideas-send-safezone-guide-btn")).toBeTruthy()
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-send-safezone-guide-btn"));

    await waitFor(() =>
      expect(
        screen.getByTestId("runtime-studio-guide-safezone-badge").textContent
      ).toContain("말풍선 여백: 대각 S-커브 2단")
    );
    expect(
      screen.getByTestId("runtime-studio-guide-bridge-card").textContent
    ).toContain("Fresh Ideas 콘티 여백");
  });
});

beforeEach(() => resetLayeredStagePersistence());
afterEach(() => restoreLayeredStagePersistenceLocks());
