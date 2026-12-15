// @vitest-environment jsdom
import "../generative/__tests__/layered-stage-storage-fixture";
import { parseScenarioToNodeGraph } from "@toonstudio/contracts/scenario-node-pipeline";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import {
  buildComfyProvenanceRecipeSnapshot,
  clearStagedContiForLayeredStage,
} from "../ai/studio-conti-layered-roundtrip-bridge";
import { resetFreshIdeasBridgeEnvelope } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import { StudioFreshIdeasV2WorkbenchCard } from "../editorial-remix/EditorialRemixWorkbenchCard";
import {
  importDocumentComfyRecipeSidecarJson,
  saveLayerComfyRecipe,
  serializeDocumentComfyRecipeSidecarJson,
} from "../generative/layered-stage-comfy-recipe-store";

import {
  auditEpisodeProvenanceAndRights,
  serializeEpisodeRightsBomJson,
} from "./episode-provenance-rights-audit";
import { buildMultilingualDubbingPack } from "./motion-interactive-director";
import { MotionWebtoonEpisodeMasterQaBar } from "./MotionWebtoonEpisodeMasterQaBar";
import {
  convertScenarioGraphToMotionEpisode,
  estimateSingleBreathSpeechSeconds,
  MAX_SINGLE_BREATH_DIALOGUE_SECONDS,
  parseScenarioGraphOrProvenanceBundle,
  serializeDubbingCuesToSubRipSrt,
  serializeScenarioGraphWithProvenanceBundle,
} from "./scenario-node-to-motion-bridge";
import type { ScenarioFetchFn } from "./scenario-runtime-endpoint-client";
import { clearScenarioRuntimeYieldEvents } from "./scenario-runtime-yield-telemetry";
import { StudioScenarioNodeWorkbench } from "./StudioScenarioNodeWorkbench";

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => "author-batch-qa",
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/user-ai-store")>()),
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));

function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
  }
  return { width: 2, height: 2 };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetFreshIdeasBridgeEnvelope();
  clearStagedContiForLayeredStage("author-batch-qa");
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async (blob: Blob) => {
      const buf = new Uint8Array(await blob.arrayBuffer());
      const dims = readPngDimensions(buf);
      return { width: dims.width, height: dims.height, close: vi.fn() };
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("시나리오 배치 큐·사이드카 레시피·권리 BOM·수율 교정 환류 통합 검증", () => {
  it("05 · 사이드카 레시피 매니페스트(.recipe-manifest.json)를 타 기기 레이어 이름 매칭으로 복원하고 해시 변조를 차단한다", async () => {
    const pngBytes = base64ToBytes(LAYERED_TEST_PNG);
    const snapshot = buildComfyProvenanceRecipeSnapshot(
      {
        templateId: "controlnet-ipadapter-hybrid",
        workflowJson: JSON.stringify({
          "3": { class_type: "KSampler", inputs: { seed: 778899 } },
        }),
        checkpointName: "toon_sdxl_v4.safetensors",
        controlNetName: "cn_lineart_sdxl.safetensors",
        guideImageName: "guide_01.png",
        faceReferenceImageName: "hero_front.png",
        capturedAtIso: "2026-12-09T02:00:00.000Z",
      },
      pngBytes,
    );

    const recipes = await saveLayerComfyRecipe(
      "author-batch-qa",
      "doc-origin",
      "layer-origin-1",
      snapshot,
    );
    const sidecarJson = serializeDocumentComfyRecipeSidecarJson({
      documentId: "doc-origin",
      documentTitle: "1화 원고",
      layers: [{ id: "layer-origin-1", name: "선화 · 씬 1 주인공", stage: "lineart" }],
      recipes,
      exportedAtIso: "2026-12-09T02:05:00.000Z",
    });

    // 타 기기에서 PSD 재수입으로 레이어 ID가 바뀌어도 동일 레이어 이름으로 정확히 매칭 복원
    const restored = await importDocumentComfyRecipeSidecarJson({
      actorId: "collaborator-b",
      targetDocumentId: "doc-collab",
      targetLayers: [
        { id: "psd-reimported-layer-9", name: "선화 · 씬 1 주인공", stage: "lineart" },
      ],
      rawJson: sidecarJson,
    });
    expect(restored.importedCount).toBe(1);
    expect(restored.matchedByNameCount).toBe(1);
    expect(restored.nextRecipes["psd-reimported-layer-9"]?.seed).toBe(778899);
    expect(restored.nextRecipes["psd-reimported-layer-9"]?.checkpointName).toBe(
      "toon_sdxl_v4.safetensors",
    );

    // 시드 변조 시 integrityDigest 불일치로 즉시 차단
    const tamperedJson = sidecarJson.replace("778899", "111111");
    await expect(
      importDocumentComfyRecipeSidecarJson({
        actorId: "collaborator-b",
        targetDocumentId: "doc-collab",
        targetLayers: [],
        rawJson: tamperedJson,
      }),
    ).rejects.toThrow(/무결성 해시/u);
  });

  it("01·02·05 · 말풍선 안전영역 포커스·단일 호흡(<=4.5초) SRT·시나리오 레시피 번들·체크포인트 혼용 Rights BOM 감사를 수행한다", () => {
    const graph = parseScenarioToNodeGraph({
      title: "안전영역 및 권리 잠금 회차",
      genre: "modern-thriller",
      rawScenarioText: [
        "S#1. 중앙역 승강장 - 낮",
        "열차가 들어오며 바람이 분다.",
        "주은: 여기서 멈추면 모든 기록이 사라져.",
        "도윤: 그래도 끝까지 확인해야 해.",
        "",
        "S#2. 지하 보관실 - 밤",
        "어두운 서가 사이로 손전등 불빛이 흔들린다.",
        "주은: 이 문 뒤에 원본이 있어.",
      ].join("\n"),
    });

    const cut1Id = graph.scenes[0]!.cuts[0]!.id;
    const cut2Id = graph.scenes[1]!.cuts[0]!.id;

    const bundleJson = serializeScenarioGraphWithProvenanceBundle({
      graph,
      cutProvenance: {
        [cut1Id]: {
          templateId: "controlnet-ipadapter-hybrid",
          seed: 424242,
          checkpointName: "webtoon_master_v2.safetensors",
          commercialRightsVerified: true,
        },
        [cut2Id]: {
          templateId: "sdxl-base",
          seed: 989898,
          checkpointName: "different_anime_mix.safetensors",
          commercialRightsVerified: true,
        },
      },
    });
    const parsedBundle = parseScenarioGraphOrProvenanceBundle(bundleJson);
    expect(parsedBundle.cutProvenance[cut1Id]?.seed).toBe(424242);

    const episode = convertScenarioGraphToMotionEpisode(
      parsedBundle.graph,
      {
        [cut1Id]: `data:image/png;base64,${LAYERED_TEST_PNG}`,
        [cut2Id]: `data:image/png;base64,${LAYERED_TEST_PNG}`,
      },
      { cutProvenance: parsedBundle.cutProvenance },
    );

    // 02: 2인 대화 컷은 dual-diagonal, 1인 대사 컷은 top-right-lead 안전영역 및 피사체 포커스 자동 배치
    expect(episode.cuts[0]?.balloonSafeZone?.layout).toBe("dual-diagonal");
    expect(episode.cuts[0]?.direction.focusStart).toEqual(
      episode.cuts[0]?.balloonSafeZone?.subjectFocus,
    );
    expect(episode.cuts[1]?.balloonSafeZone?.layout).toBe("top-right-lead");
    expect(
      estimateSingleBreathSpeechSeconds("매우 긴 대사라도 한 호흡 한도를 넘기지 않도록 제한합니다".repeat(3)),
    ).toBeLessThanOrEqual(MAX_SINGLE_BREATH_DIALOGUE_SECONDS);

    // 02: 다국어 더빙 큐시트 -> SubRip(.srt) 직렬화 검증
    const dubbingPack = buildMultilingualDubbingPack(episode);
    const srt = serializeDubbingCuesToSubRipSrt(dubbingPack.sheets.ko.cues);
    expect(srt).toContain("00:00:");
    expect(srt).toContain("-->");
    expect(srt).toContain("[주은]");

    // 01: 체크포인트 혼용(checkpoint-drift) + 대사 컷 FaceID 누락(unanchored-character-cut) 탐지 및 BOM JSON 반출
    const audit = auditEpisodeProvenanceAndRights(episode);
    expect(audit.readyForCommercialDelivery).toBe(false);
    expect(audit.issues.map((i) => i.code)).toContain("checkpoint-drift");
    expect(audit.issues.map((i) => i.code)).toContain("unanchored-character-cut");
    const bomJson = serializeEpisodeRightsBomJson(episode, audit);
    expect(bomJson).toContain("toonstudio.episode-provenance-rights-bom/1");
    expect(bomJson).toContain("webtoon_master_v2.safetensors");

    render(
      <MotionWebtoonEpisodeMasterQaBar
        episode={episode}
        selectedCutId={episode.cuts[0]!.id}
        onSelectCut={vi.fn()}
        onEpisodeChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("mw-provenance-lock-badge").textContent).toContain(
      "2/2컷",
    );
    expect(screen.getByTestId("mw-provenance-issues").textContent).toContain(
      "체크포인트 모델 혼용",
    );
  });

  it("03·04 · 다중 씬 순차 배치 렌더링 큐·선화/채색 리터치 분리 집계·Fresh Ideas 교정 시드 실시간 환류가 폐루프로 동작한다", async () => {
    const pngBytes = base64ToBytes(LAYERED_TEST_PNG);
    let promptSeq = 0;
    const mockFetch = vi.fn<ScenarioFetchFn>(async (url, init) => {
      if (url.includes("/scenario-node/projects")) {
        return new Response(JSON.stringify({ projects: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/prompt") && init?.method === "POST") {
        promptSeq += 1;
        return new Response(
          JSON.stringify({ prompt_id: `batch-prompt-${promptSeq}` }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      const historyMatch = /\/history\/(batch-prompt-\d+)/u.exec(url);
      if (historyMatch) {
        const pid = historyMatch[1]!;
        return new Response(
          JSON.stringify({
            [pid]: {
              outputs: {
                "9": {
                  images: [{ filename: `${pid}.png`, subfolder: "", type: "output" }],
                },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/view?")) {
        return new Response(pngBytes.slice().buffer, {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    await clearScenarioRuntimeYieldEvents("author-batch-qa", "deeptoon-demo-ep1");
    render(
      <div>
        <StudioScenarioNodeWorkbench onOpenDraft={vi.fn()} defaultExpanded />
        <StudioFreshIdeasV2WorkbenchCard
          sourceTitle="초기 기획 메모"
          sourceSummaryKo="주인공이 중앙역에서 단서를 추적하는 스릴러 도입부"
        />
      </div>,
    );

    await waitFor(() => expect(screen.getByTestId("runtime-comfyui-url-input").matches(":disabled")).toBe(false));
    fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
      target: { value: "https://comfy.example" },
    });

    const batchBtn = screen.getByTestId("runtime-exec-batch-comfyui-btn");
    expect(batchBtn.textContent).toContain("미렌더 3개 씬 순차 배치 렌더링");
    await waitFor(() => expect(batchBtn.matches(":disabled")).toBe(false));
    fireEvent.click(batchBtn);

    await waitFor(() =>
      expect(screen.getByTestId("yield-kpi-onepass-rate").textContent).toContain(
        "100% (3/3)",
      ),
    );
    expect(promptSeq).toBe(3);

    // 씬 1은 선화 재작업, 씬 2는 채색 마감 보정으로 역전송 -> 분리 집계 확인
    fireEvent.click(screen.getByTestId("conti-send-to-lineart-1"));
    const shelfColorBtns = screen.getAllByText("2D 03 채색으로 역전송");
    fireEvent.click(shelfColorBtns[shelfColorBtns.length - 1]!);

    await waitFor(() =>
      expect(
        screen.getByTestId("yield-kpi-roundtrip-breakdown").textContent,
      ).toContain("선화 1 · 채색 1"),
    );

    // 03: 수율·연속성 교정 시드를 Fresh Ideas로 원클릭 전송 -> 인바운드 브리지 배너 수신 확인
    fireEvent.click(screen.getByTestId("runtime-yield-send-fresh-ideas-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("runtime-yield-feedback-status")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(
        screen.getByTestId("fresh-ideas-inbound-motion-row").textContent,
      ).toContain("색온도·구도 전환 보정용 브리지 컷 플레이북 시드를 제안해요."),
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-import-motion-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("studio-fresh-ideas-v2-workbench").textContent,
      ).toContain("[수율·연속성 교정]"),
    );
  });

  it("04 · 다중 씬 배치 렌더링 도중 취소해도 이미 완료된 앞선 씬 콘티 이미지와 수율 기록은 유실 없이 보존한다", async () => {
    const pngBytes = base64ToBytes(LAYERED_TEST_PNG);
    let promptSeq = 0;
    let releaseSecondPrompt!: () => void;
    const secondPromptGate = new Promise<void>((resolve) => {
      releaseSecondPrompt = resolve;
    });

    const mockFetch = vi.fn<ScenarioFetchFn>(async (url, init) => {
      if (url.includes("/scenario-node/projects")) {
        return new Response(JSON.stringify({ projects: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/prompt") && init?.method === "POST") {
        promptSeq += 1;
        if (promptSeq === 2) {
          await secondPromptGate;
        }
        return new Response(
          JSON.stringify({ prompt_id: `cancel-prompt-${promptSeq}` }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      const historyMatch = /\/history\/(cancel-prompt-\d+)/u.exec(url);
      if (historyMatch) {
        const pid = historyMatch[1]!;
        return new Response(
          JSON.stringify({
            [pid]: {
              outputs: {
                "9": {
                  images: [{ filename: `${pid}.png`, subfolder: "", type: "output" }],
                },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/view?")) {
        return new Response(pngBytes.slice().buffer, {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    await clearScenarioRuntimeYieldEvents("author-batch-qa", "deeptoon-demo-ep1");
    render(<StudioScenarioNodeWorkbench onOpenDraft={vi.fn()} defaultExpanded />);

    await waitFor(() => expect(screen.getByTestId("runtime-comfyui-url-input").matches(":disabled")).toBe(false));
    fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
      target: { value: "https://comfy.example" },
    });
    await waitFor(() => expect(screen.getByTestId("runtime-exec-batch-comfyui-btn").matches(":disabled")).toBe(false));
    fireEvent.click(screen.getByTestId("runtime-exec-batch-comfyui-btn"));

    // 씬 1 완료 후 씬 2 진행 중(2/3씬) 상태에서 요청 중단 클릭
    await waitFor(() =>
      expect(
        screen.getByTestId("runtime-batch-comfy-progress").textContent,
      ).toContain("2/3씬"),
    );
    expect(screen.getByTestId("yield-kpi-onepass-rate").textContent).toContain(
      "100% (1/1)",
    );

    fireEvent.click(screen.getByRole("button", { name: /요청 취소/u }));
    releaseSecondPrompt();

    // 중단 이후에도 씬 1의 렌더 결과(2D 역전송 버튼 활성)와 1/1 수율 기록이 보존되고 미렌더는 2개 씬으로 갱신됨
    await waitFor(() =>
      expect(
        screen.getByTestId("runtime-exec-batch-comfyui-btn").textContent,
      ).toContain("미렌더 2개 씬 순차 배치 렌더링"),
    );
    fireEvent.click(screen.getByRole("tab", { name: /콘티/u }));
    expect(screen.getByTestId("conti-send-to-lineart-1")).toBeTruthy();
  });
});
