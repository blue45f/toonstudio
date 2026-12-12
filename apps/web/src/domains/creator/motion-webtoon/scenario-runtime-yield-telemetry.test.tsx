// @vitest-environment jsdom
import {
  batchGenerateAllContiCuts,
  parseScenarioToNodeGraph,
} from "@toonstudio/contracts/scenario-node-pipeline";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deviceCompareAndSet, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { scenarioDeviceKey } from "./scenario-device-store";

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import {
  clearStagedStudioComfyFaceSheet,
  clearStagedStudioComfyLineartGuide,
  stageStudioComfyLineartGuide,
} from "../ai/studio-comfy-lineart-guide-bridge";
import { clearStagedContiForLayeredStage } from "../ai/studio-conti-layered-roundtrip-bridge";

import type { ScenarioFetchFn } from "./scenario-runtime-endpoint-client";
import {
  clearScenarioRuntimeYieldEvents,
  computeScenarioRuntimeYieldSummary,
  evaluateHybridPipelineReadiness,
  inspectScenarioContinuityDiagnostics,
  loadScenarioRuntimeYieldEvents,
  importLegacyScenarioRuntimeYieldEvents,
  recordScenarioRuntimeYieldEvent,
  serializeScenarioRuntimeYieldCsv,
  subscribeScenarioRuntimeYield,
} from "./scenario-runtime-yield-telemetry";
import { StudioScenarioNodeWorkbench } from "./StudioScenarioNodeWorkbench";

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => "author-telemetry",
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
  clearStagedStudioComfyLineartGuide("author-telemetry");
  clearStagedStudioComfyFaceSheet("author-telemetry");
  clearStagedContiForLayeredStage("author-telemetry");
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

describe("scenario-runtime-yield-telemetry (Lens 02 · 03 · 04 통합 검증)", () => {
  it("명시 가져오기 뒤 초기화한 기록은 이전 원문에서 다시 살아나지 않는다", async () => {
    const original = [{ id: "legacy-1", recordedAtIso: "2026-12-09T00:00:00.000Z", kind: "comfy-conti", sceneNumber: 1, targetId: "cut-1", durationMs: 10, adopted: true, failed: false }];
    const key = "toonstudio:scenario-runtime-yield:v1:author-a:proj-alpha";
    localStorage.setItem(key, JSON.stringify(original));
    const write = vi.spyOn(Storage.prototype, "setItem");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    expect(await loadScenarioRuntimeYieldEvents("author-a", "proj-alpha")).toEqual([]);
    expect(await importLegacyScenarioRuntimeYieldEvents("author-a", "proj-alpha")).toBe(true);
    expect(await loadScenarioRuntimeYieldEvents("author-a", "proj-alpha")).toEqual(original);
    await clearScenarioRuntimeYieldEvents("author-a", "proj-alpha");
    expect(await importLegacyScenarioRuntimeYieldEvents("author-a", "proj-alpha")).toBe(false);
    expect(await loadScenarioRuntimeYieldEvents("author-a", "proj-alpha")).toEqual([]);
    expect(await scenarioTestDatabase().kvGet("studio-scenario-runtime-yield", scenarioDeviceKey("author-a", "proj-alpha"))).toBe("[]");
    expect(localStorage.getItem(key)).toBe(JSON.stringify(original));
    expect(write).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });

  it("동시 기록은 CAS로 합치고 저장 실패는 알림·성공으로 보고하지 않는다", async () => {
    const base = { actorId: "author-a", projectId: "proj-alpha", kind: "comfy-conti" as const, sceneNumber: 1, adopted: true };
    await Promise.all(["cut-1", "cut-2", "cut-3"].map((targetId) => recordScenarioRuntimeYieldEvent({ ...base, targetId })));
    expect(await loadScenarioRuntimeYieldEvents("author-a", "proj-alpha")).toHaveLength(3);
    const changed = vi.fn();
    const otherAccount = vi.fn();
    const stop = subscribeScenarioRuntimeYield("author-a", "proj-alpha", changed);
    const stopOther = subscribeScenarioRuntimeYield("author-b", "proj-alpha", otherAccount);
    try {
      deviceCompareAndSet.mockRejectedValueOnce(new Error("write failed"));
      await expect(recordScenarioRuntimeYieldEvent({ ...base, targetId: "failed" })).rejects.toThrow();
      expect(changed).not.toHaveBeenCalled(); expect(otherAccount).not.toHaveBeenCalled();
      await recordScenarioRuntimeYieldEvent({ ...base, targetId: "saved" });
      expect(changed).toHaveBeenCalledTimes(1); expect(otherAccount).not.toHaveBeenCalled();
      expect(await loadScenarioRuntimeYieldEvents("author-a", "proj-alpha")).toHaveLength(4);
      deviceCompareAndSet.mockRejectedValueOnce(new Error("clear failed"));
      await expect(clearScenarioRuntimeYieldEvents("author-a", "proj-alpha")).rejects.toThrow();
      expect(changed).toHaveBeenCalledTimes(1);
      expect(await loadScenarioRuntimeYieldEvents("author-a", "proj-alpha")).toHaveLength(4);
    } finally { stop(); stopOther(); }
  });

  it("초기화 스냅샷 이후 다른 탭이 기록하면 충돌을 알리고 추가 저장을 이어간다", async () => {
    const actorId = "author-a";
    const projectId = "proj-alpha";
    const base = { actorId, projectId, kind: "llm-beat" as const, sceneNumber: 1, adopted: true };
    const original = await recordScenarioRuntimeYieldEvent({ ...base, targetId: "original" });
    const changed = vi.fn();
    const stop = subscribeScenarioRuntimeYield(actorId, projectId, changed);
    try {
      deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
        expect(expected).toBe(JSON.stringify([original]));
        expect(next).toBe("[]");
        await recordScenarioRuntimeYieldEvent({ ...base, targetId: "other-tab" });
        const saved = await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
        expect(saved).toBe(false);
        return saved;
      });

      await expect.soft(clearScenarioRuntimeYieldEvents(actorId, projectId)).rejects.toThrow(/다른 탭에서 기록이 바뀌어/u);
      expect(await loadScenarioRuntimeYieldEvents(actorId, projectId)).toEqual([
        original,
        expect.objectContaining({ targetId: "other-tab" }),
      ]);
      expect(changed).toHaveBeenCalledTimes(1);

      const later = await recordScenarioRuntimeYieldEvent({ ...base, targetId: "later" });
      expect(await loadScenarioRuntimeYieldEvents(actorId, projectId)).toEqual([
        original,
        expect.objectContaining({ targetId: "other-tab" }),
        later,
      ]);
    } finally {
      stop();
    }
  });

  it("손상 기록을 조용히 제거하거나 새 기록으로 덮어쓰지 않고 원문을 보존한다", async () => {
    const raw = JSON.stringify([{ kind: "unknown", originalText: "손상 원문" }]);
    const key = scenarioDeviceKey("author-a", "proj-alpha");
    await scenarioTestDatabase().kvSet("studio-scenario-runtime-yield", key, raw);
    await expect(loadScenarioRuntimeYieldEvents("author-a", "proj-alpha")).rejects.toThrow(/원문/u);
    await expect(recordScenarioRuntimeYieldEvent({ actorId: "author-a", projectId: "proj-alpha", kind: "llm-beat", sceneNumber: 1, targetId: "new", adopted: true })).rejects.toThrow(/원문/u);
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    expect(await scenarioTestDatabase().kvGet("studio-scenario-runtime-yield", key)).toBe(raw);
  });

  it("이전 치환 키의 계정 충돌을 가져오지 않고 새 raw 키는 구분한다", async () => {
    localStorage.setItem("toonstudio:scenario-runtime-yield:v1:actor_a:proj", "[]");
    await expect(importLegacyScenarioRuntimeYieldEvents("actor:a", "proj")).rejects.toThrow(/범위/u);
    await recordScenarioRuntimeYieldEvent({ actorId: "actor:a", projectId: "proj", kind: "llm-beat", sceneNumber: 1, targetId: "one", adopted: true });
    expect(await loadScenarioRuntimeYieldEvents("actor_a", "proj")).toEqual([]);
    expect(await loadScenarioRuntimeYieldEvents("actor:a", "proj")).toHaveLength(1);
  });

  it("계정·프로젝트별로 수율을 격리 집계하고 UTF-8 BOM CSV에서 원고 대사·수식 인젝션을 원천 차단한다", async () => {
    await recordScenarioRuntimeYieldEvent({
      actorId: "author-a",
      projectId: "proj-alpha",
      kind: "comfy-conti",
      sceneNumber: 1,
      targetId: "cut-01",
      durationMs: 1200,
      adopted: true,
      templateId: "controlnet-lineart",
      balloonSafeZoneLayout: "top-right-lead",
      recordedAtIso: "2026-12-09T01:00:00.000Z",
    });
    await recordScenarioRuntimeYieldEvent({
      actorId: "author-a",
      projectId: "proj-alpha",
      kind: "comfy-conti",
      sceneNumber: 2,
      targetId: "cut-02",
      durationMs: 1800,
      adopted: false,
      failed: true,
      templateId: "sdxl-base",
      recordedAtIso: "2026-12-09T01:02:00.000Z",
    });
    await recordScenarioRuntimeYieldEvent({
      actorId: "author-a",
      projectId: "proj-alpha",
      kind: "layered-roundtrip",
      sceneNumber: 1,
      targetId: "cut-01",
      adopted: true,
      templateId: "controlnet-lineart",
      roundtripTargetStage: "lineart",
      recordedAtIso: "2026-12-09T01:03:00.000Z",
    });
    await recordScenarioRuntimeYieldEvent({
      actorId: "author-b",
      projectId: "proj-alpha",
      kind: "comfy-conti",
      sceneNumber: 1,
      targetId: "other-user-cut",
      durationMs: 900,
      adopted: true,
      templateId: "ipadapter-faceid",
    });

    const eventsA = await loadScenarioRuntimeYieldEvents("author-a", "proj-alpha");
    expect(eventsA).toHaveLength(3);
    const summary = computeScenarioRuntimeYieldSummary(eventsA);
    expect(summary.comfyRuns).toBe(2);
    expect(summary.comfyAdoptions).toBe(1);
    expect(summary.comfyFailures).toBe(1);
    expect(summary.comfyOnePassRatePercent).toBe(50);
    expect(summary.averageComfyDurationMs).toBe(1500);
    expect(summary.balloonSafeZoneRuns).toBe(1);
    expect(summary.layeredRoundtripCount).toBe(1);
    expect(summary.layeredRoundtripRatioPercent).toBe(100);

    const lineartRow = summary.templateRows.find(
      (row) => row.templateId === "controlnet-lineart",
    );
    expect(lineartRow?.onePassRatePercent).toBe(100);
    expect(lineartRow?.safeZoneMaskRuns).toBe(1);
    expect(lineartRow?.roundtripRetouches).toBe(1);

    const csv = serializeScenarioRuntimeYieldCsv({
      projectId: "proj-alpha",
      events: eventsA,
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("template_summary,proj-alpha,controlnet-lineart");
    expect(csv).toContain("event,proj-alpha,comfy-conti:controlnet-lineart,1,cut-01,true,0,1200,top-right-lead");
    expect(csv).not.toContain("other-user-cut");
  });

  it("인접 씬의 동일 장소 색온도 급변(5600K → 3000K)과 원경→극클로즈업 구도 점프를 감지한다", () => {
    const baseGraph = parseScenarioToNodeGraph({
      title: "연속성 진단 테스트",
      genre: "modern-thriller",
      rawScenarioText: [
        "S#1. 옥상 정원 - 낮",
        "햇살 아래 주인공이 난간 앞에 선다.",
        "주인공: 아직 시간이 있어.",
        "",
        "S#2. 옥상 정원 - 밤",
        "같은 난간 위로 폭우와 어둠이 내려앉는다.",
        "주인공: 벌써 자정이야.",
      ].join("\n"),
    });

    const graphWithJump = {
      ...baseGraph,
      scenes: baseGraph.scenes.map((scene, index) => ({
        ...scene,
        locationName: "옥상 정원",
        timeOfDay: index === 0 ? ("day" as const) : ("night" as const),
        cuts: scene.cuts.map((cut) => ({
          ...cut,
          cameraRule:
            index === 0
              ? ("wide-landscape-establishing" as const)
              : ("extreme-closeup" as const),
        })),
      })),
    };

    const report = inspectScenarioContinuityDiagnostics(graphWithJump);
    expect(report.kelvinTimeline.map((p) => p.kelvin)).toEqual([5600, 3000]);
    expect(report.continuityScore).toBeLessThan(85);
    expect(
      report.diagnostics.some((item) => item.id.startsWith("kelvin-jump-1-2")),
    ).toBe(true);
    expect(
      report.diagnostics.some((item) => item.id.startsWith("camera-jump-1-2")),
    ).toBe(true);

    const readiness = evaluateHybridPipelineReadiness({
      graph: batchGenerateAllContiCuts(graphWithJump, {}),
      comfyTemplateId: "controlnet-ipadapter-hybrid",
      comfyGuideImageName: "guide.png",
      comfyFaceRefImageName: "face.png",
      hasStagedGuide: false,
      hasStagedFace: false,
      renderedCutCount: 1,
      layeredRoundtripCount: 1,
    });
    expect(readiness.completedSteps).toBe(3);
  });

  it("실시간 UI에서 말풍선 안전영역 가이드 렌더링 → 2D 역전송 → 3단계 준비 완료 → 원고 비노출 UTF-8 CSV 내보내기·초기화까지 동작한다", async () => {
    const pngBytes = base64ToBytes(LAYERED_TEST_PNG);
    const capturedBlobs: Blob[] = [];
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) capturedBlobs.push(obj);
      return `blob:yield-test-${capturedBlobs.length}`;
    });
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const mockFetch = vi.fn<ScenarioFetchFn>(async (url, init) => {
      if (url.includes("/scenario-node/projects")) {
        return new Response(JSON.stringify({ projects: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/system_stats")) {
        return new Response(JSON.stringify({ system: { comfyui_version: "0.3.10" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/upload/image") && init?.method === "POST") {
        return new Response(
          JSON.stringify({ name: "safezone_guide_01.png", subfolder: "", type: "input" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/prompt") && init?.method === "POST") {
        return new Response(JSON.stringify({ prompt_id: "prompt-yield-1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/history/prompt-yield-1")) {
        return new Response(
          JSON.stringify({
            "prompt-yield-1": {
              outputs: {
                "9": {
                  images: [{ filename: "conti_yield_1.png", subfolder: "", type: "output" }],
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

    try {
      await clearScenarioRuntimeYieldEvents("author-telemetry", "deeptoon-demo-ep1");
      render(<StudioScenarioNodeWorkbench onOpenDraft={vi.fn()} defaultExpanded />);
      await waitFor(() => expect(screen.getByTestId("runtime-exec-comfyui-btn").matches(":disabled")).toBe(false));

      expect(
        screen.getByTestId("hybrid-readiness-step-01").getAttribute("data-ready"),
      ).toBe("true");
      expect(
        screen.getByTestId("hybrid-readiness-step-02").getAttribute("data-ready"),
      ).toBe("false");

      // 1) 말풍선 안전영역 마스크 가이드를 스테이징하고 ComfyUI 입력으로 즉시 업로드
      act(() => {
        stageStudioComfyLineartGuide({
          actorId: "author-telemetry",
          origin: "2d-layered-canvas",
          labelKo: "비밀 원고 대사 절대 유출 금지 레이어",
          suggestedFileName: "safezone_guide_01.png",
          dataUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
          balloonSafeZoneLayout: "top-right-lead",
        });
      });

      await waitFor(() =>
        expect(screen.getByTestId("runtime-apply-studio-guide-btn")).toBeTruthy(),
      );
      fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
        target: { value: "https://comfy.example" },
      });
      fireEvent.click(screen.getByTestId("runtime-apply-studio-guide-btn"));

      await waitFor(() =>
        expect(
          screen.getByTestId("hybrid-readiness-step-02").getAttribute("data-ready"),
        ).toBe("true"),
      );

      // 2) ControlNet 모델명 입력 후 실제 렌더링 실행 -> 1-Pass 채택률 100% (1/1) 및 말풍선 안전영역 1회 기록
      fireEvent.change(screen.getByTestId("runtime-comfyui-controlnet-input"), {
        target: { value: "control_lineart_sdxl.safetensors" },
      });
      fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));

      await waitFor(() =>
        expect(screen.getByTestId("yield-kpi-onepass-rate").textContent).toContain(
          "100% (1/1)",
        ),
      );
      expect(screen.getByTestId("yield-kpi-safezone-count").textContent).toBe("1회");

      // 3) 04 콘티 탭에서 2D 02 선화로 역전송 -> 2D 역전송 리터치 1회 및 03 단계 준비 완료
      fireEvent.click(screen.getByTestId("conti-send-to-lineart-1"));

      await waitFor(() =>
        expect(screen.getByTestId("yield-kpi-roundtrip-count").textContent).toContain(
          "1회 (100%)",
        ),
      );
      expect(
        screen.getByTestId("hybrid-readiness-step-03").getAttribute("data-ready"),
      ).toBe("true");

      // 4) UTF-8 CSV 내보내기 -> 원고 본문 미포함 확인 후 초기화
      fireEvent.click(screen.getByTestId("runtime-yield-export-csv-btn"));
      expect(clickSpy).toHaveBeenCalled();
      const csvBlob = capturedBlobs[capturedBlobs.length - 1];
      expect(csvBlob).toBeDefined();
      const csvText = new TextDecoder("utf-8", { ignoreBOM: false }).decode(
        await csvBlob!.arrayBuffer(),
      );
      expect(csvText).toContain("comfy-conti:controlnet-lineart");
      expect(csvText).toContain("top-right-lead");
      expect(csvText).toContain("layered-roundtrip:controlnet-lineart");
      expect(csvText).not.toContain("비밀 원고 대사");

      fireEvent.click(screen.getByTestId("runtime-yield-clear-btn"));
      await waitFor(() =>
        expect(screen.getByTestId("yield-kpi-onepass-rate").textContent).toContain(
          "0% (0/0)",
        ),
      );
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});
