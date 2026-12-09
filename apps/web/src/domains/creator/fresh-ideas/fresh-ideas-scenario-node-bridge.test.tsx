// @vitest-environment jsdom
import { exportComfyUiContiWorkflowJson, scenarioNodeGraphDocumentSchema } from "@toonstudio/contracts/scenario-node-pipeline";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioScenarioNodeWorkbench } from "../motion-webtoon/StudioScenarioNodeWorkbench";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import { runFreshIdeasModeCWorkflow } from "./fresh-ideas-quality-ecosystem";
import {
  buildScenarioGraphFromSeasonArcPack,
  buildScenarioGraphFromStoryboardPacket,
  clearPendingScenarioGraphSeed,
  consumePendingScenarioGraphSeed,
  inferSceneTimeFromLightingHint,
  mapShotCodeToCameraFramingRule,
  mapShotCodeToDirectorCameraMotion,
  peekPendingScenarioGraphSeed,
  stagePendingScenarioGraphFromStoryboard,
} from "./fresh-ideas-scenario-node-bridge";
import { buildSerializedArcBiblePack } from "./fresh-ideas-series-arc-and-sharpen";
import { resetFreshIdeasBridgeEnvelope } from "./fresh-ideas-spark-pace-bridge";
import { buildThreeCutStoryboardSeedPacket } from "./fresh-ideas-storyboard-seed-packet";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => null,
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/user-ai-store")>()),
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));

function buildSampleLenses() {
  const bundle = ingestFreshIdeasSources([
    {
      id: "fi-scenario-src-1",
      title: "중앙역 야간 열차",
      kind: "article",
      content:
        "주간 70컷 마감에서 2D 선화 가이드와 캐릭터 정면 시트를 먼저 잠그면 콘티 재작업률이 38%에서 9%로 줄어든다. 하지만 배경 색온도와 컷 호흡을 분리하지 않으면 엔딩 견인력이 급감한다.",
    },
  ]);
  const thesis = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, thesis);
  return { bundle, thesis, lenses };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearPendingScenarioGraphSeed();
  resetFreshIdeasBridgeEnvelope();
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  clearPendingScenarioGraphSeed();
  resetFreshIdeasBridgeEnvelope();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("fresh-ideas-scenario-node-bridge", () => {
  it("샷 코드와 켈빈 색온도 조명을 시나리오 카메라 프레이밍·모션·시간대로 결정론 매핑한다", () => {
    expect(mapShotCodeToCameraFramingRule("ECU")).toBe("extreme-closeup");
    expect(mapShotCodeToCameraFramingRule("LOW")).toBe("low-angle-dynamic");
    expect(mapShotCodeToCameraFramingRule("OTS")).toBe("over-the-shoulder");
    expect(mapShotCodeToCameraFramingRule("MCU")).toBe("two-shot-dialogue");
    expect(mapShotCodeToCameraFramingRule("EWS")).toBe("wide-landscape-establishing");
    expect(mapShotCodeToCameraFramingRule("MS")).toBe("character-and-bg-balanced");

    expect(mapShotCodeToDirectorCameraMotion("CU")).toBe("zoom-in");
    expect(mapShotCodeToDirectorCameraMotion("WS")).toBe("zoom-out");
    expect(mapShotCodeToDirectorCameraMotion("LOW")).toBe("shake");
    expect(mapShotCodeToDirectorCameraMotion("OTS")).toBe("pan-right");
    expect(mapShotCodeToDirectorCameraMotion("HIGH")).toBe("pan-left");

    expect(inferSceneTimeFromLightingHint("사선 노을빛 웜 키라이트(3400K)")).toBe("sunset");
    expect(inferSceneTimeFromLightingHint("차가운 청회색 역광(6500K)")).toBe("night");
    expect(inferSceneTimeFromLightingHint("균일 작업등(4800K)")).toBe("indoor");
    expect(inferSceneTimeFromLightingHint("균일한 중립 주광(5200K)")).toBe("day");
  });

  it("4컷 40/60 하이브리드 스토리보드 패킷을 스키마 검증된 5단계 시나리오 그래프와 ComfyUI 하이브리드 JSON으로 컴파일한다", () => {
    const { lenses } = buildSampleLenses();
    const packet4 = buildThreeCutStoryboardSeedPacket({
      lens: lenses[0]!,
      secondaryLens: lenses[2]!,
      sourceTitle: "중앙역 야간 열차",
      cutCountOption: 4,
    });

    const built = buildScenarioGraphFromStoryboardPacket(packet4, {
      autoSharpenCliffhanger: true,
    });

    expect(built.originKind).toBe("fresh-ideas-storyboard");
    expect(built.sceneCount).toBe(4);
    expect(built.totalCutCount).toBe(4);
    expect(built.averagePullScore).toBeGreaterThanOrEqual(82);
    expect(() => scenarioNodeGraphDocumentSchema.parse(built.graph)).not.toThrow();

    // ComfyUI 5종 커스텀 노드 템플릿(controlnet-ipadapter-hybrid) 직렬화 호환성 검증
    const workflowJson = exportComfyUiContiWorkflowJson(built.graph, built.graph.scenes[0]!.cuts[0]!.id, {
      templateId: "controlnet-ipadapter-hybrid",
      guideImageName: "studio_lineart.png",
      faceReferenceImageName: "turnaround_front.png",
    });
    const parsedWorkflow = JSON.parse(workflowJson) as {
      templateId: string;
      workflow: Record<string, { class_type: string }>;
    };
    expect(parsedWorkflow.templateId).toBe("controlnet-ipadapter-hybrid");
    const nodeTypes = Object.values(parsedWorkflow.workflow).map((node) => node.class_type);
    expect(nodeTypes).toContain("ControlNetApplyAdvanced");
    expect(nodeTypes).toContain("IPAdapterFaceID");
  });

  it("4부작 연재 아크 바이블을 12개 연속 씬 그래프와 계정 격리 세션 대기열로 무손실 변환한다", () => {
    const { lenses } = buildSampleLenses();
    const modeC = runFreshIdeasModeCWorkflow({
      lenses,
      sourceTitle: "중앙역 야간 열차",
      targetPersonaKo: "웹툰 연재 연출가 및 메인 작가",
      seriesPartCount: 4,
    });
    const arcPack = buildSerializedArcBiblePack({
      modeC,
      lenses,
      sourceTitle: "중앙역 야간 열차",
      cutCountOption: 3,
    });

    const built = buildScenarioGraphFromSeasonArcPack(arcPack);
    expect(built.originKind).toBe("fresh-ideas-season-arc");
    expect(built.sceneCount).toBe(12);
    expect(built.totalCutCount).toBe(12);
    expect(built.graph.locations).toHaveLength(4);
    expect(built.averagePullScore).toBeGreaterThanOrEqual(82);
    expect(() => scenarioNodeGraphDocumentSchema.parse(built.graph)).not.toThrow();

    const packet3 = arcPack.episodes[0]!.packet;
    stagePendingScenarioGraphFromStoryboard(packet3, { actorId: "creator-a" });
    expect(peekPendingScenarioGraphSeed("creator-b")).toBeNull();
    expect(peekPendingScenarioGraphSeed("creator-a")?.sceneCount).toBe(3);
    expect(consumePendingScenarioGraphSeed("creator-a")?.totalCutCount).toBe(3);
    expect(peekPendingScenarioGraphSeed("creator-a")).toBeNull();
  });

  it("Fresh Ideas 4컷 콘티 패킷 → 5단계 시나리오 노드 그래프 편집 → Fresh Ideas 5-Lens 역리믹스까지 실시간 UI 폐루프로 동작한다", async () => {
    render(
      <div>
        <StudioFreshIdeasV2WorkbenchCard
          sourceTitle="중앙역 야간 열차"
          sourceSummaryKo="주간 70컷 마감에서 2D 선화 가이드와 캐릭터 정면 시트를 먼저 잠그면 콘티 재작업률이 38%에서 9%로 줄어든다."
        />
        <StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />
      </div>,
    );

    // 1) Mode A에서 4컷(기·승·전·결) 선택 후 콘티 패킷 생성
    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));

    await waitFor(() =>
      expect(screen.getByTestId("fresh-ideas-stage-scenario-node-btn")).toBeTruthy(),
    );

    // 2) "5단계 시나리오·ComfyUI 노드로 보내기" 클릭 -> 시나리오 노드 워크벤치 수신 배너 즉시 표시
    fireEvent.click(screen.getByTestId("fresh-ideas-stage-scenario-node-btn"));

    await waitFor(() =>
      expect(screen.getByTestId("scenario-incoming-fresh-ideas-banner")).toBeTruthy(),
    );
    expect(
      screen.getByTestId("scenario-incoming-fresh-ideas-banner").textContent,
    ).toContain("4개 씬(4컷)");

    // 3) "5단계 노드 그래프로 바로 불러오기" 클릭 -> 4컷 그래프 반영 및 수신 배너 소멸
    fireEvent.click(screen.getByTestId("scenario-import-fresh-ideas-seed-btn"));

    await waitFor(() =>
      expect(screen.queryByTestId("scenario-incoming-fresh-ideas-banner")).toBeNull(),
    );
    expect(
      screen.getByTestId("scenario-quick-open-timeline-btn").textContent,
    ).toContain("4컷");

    // 4) 시나리오 노드 스튜디오에서 "Fresh Ideas 5-Lens 리믹스로 보내기" 역발행
    fireEvent.click(screen.getByTestId("scenario-send-fresh-ideas-remix-btn"));

    await waitFor(() =>
      expect(screen.getByTestId("fresh-ideas-inbound-bridge-banner")).toBeTruthy(),
    );
    expect(
      screen.getByTestId("fresh-ideas-inbound-motion-row").textContent,
    ).toContain("시나리오 노드 그래프 수신(4개 씬 · 4컷");

    // 5) Fresh Ideas에서 역수신한 시나리오 그래프 시드를 1클릭 임포트
    fireEvent.click(screen.getByTestId("fresh-ideas-import-motion-btn"));

    await waitFor(() =>
      expect(screen.queryByTestId("fresh-ideas-inbound-motion-row")).toBeNull(),
    );
  });
});
