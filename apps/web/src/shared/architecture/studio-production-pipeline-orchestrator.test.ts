import { describe, expect, it, vi } from "vitest";

import { createStudioCommandEventBus } from "./studio-command-event-bus";
import { featureNodeById, verifyFeatureGraphIntegrity } from "./studio-feature-graph";
import {
  STUDIO_FIVE_STAGE_DEFINITIONS,
  STUDIO_PIPELINE_HANDOFF_ACTIONS,
  dispatchPipelineHandoff,
  evaluateProductionPipeline,
  resolveHandoffForStage,
} from "./studio-production-pipeline-orchestrator";

describe("studio-production-pipeline-orchestrator", () => {
  it("5단계 공정 정의가 모두 기능 그래프의 유효 노드에 연결되어 있다", () => {
    expect(STUDIO_FIVE_STAGE_DEFINITIONS.map((stage) => stage.shortLabelKo)).toEqual([
      "1 기획·콘티",
      "2 3D·소재·리서치",
      "3 작화·채색·식자",
      "4 검수·연재 협업",
      "5 출고·독자 발견",
    ]);
    const integrity = verifyFeatureGraphIntegrity();
    expect(integrity.ok).toBe(true);
    for (const action of STUDIO_PIPELINE_HANDOFF_ACTIONS) {
      expect(featureNodeById(action.featureNodeId)).not.toBeNull();
      expect(integrity.orphanNodeIds).not.toContain(action.featureNodeId);
    }
  });

  it("공정 단계별 누락 체크(3D 구도 미적용 · 말풍선 0개 · Rights BOM 미검증)와 한 줄 요약을 계산한다", () => {
    const afterConti = evaluateProductionPipeline({
      cutCount: 4,
      scriptBeatsCount: 6,
      has3dComposition: false,
      strokeCount: 0,
      balloonCount: 0,
      rightsBomVerified: false,
    });
    expect(afterConti.stages[0]?.readiness).toBe("handoff-ready");
    expect(afterConti.nextHandoff.id).toBe("send-cut-to-3d-stage");
    expect(afterConti.nextHandoff.labelKo).toBe("현재 컷을 3D 스테이지로 보내기");
    expect(afterConti.missingChecks.map((m) => m.labelKo)).toEqual(
      expect.arrayContaining(["3D 구도 미적용", "말풍선 0개", "Rights BOM 미검증"]),
    );
    expect(afterConti.singleLineSummaryKo).toContain("현재 컷을 3D 스테이지로 보내기");

    const after3d = evaluateProductionPipeline({
      currentPath: "/studio/bg3d",
      cutCount: 4,
      has3dComposition: true,
      has3dRenderLayerApplied: false,
    });
    expect(after3d.stages[1]?.readiness).toBe("handoff-ready");
    expect(after3d.nextHandoff.id).toBe("apply-3d-render-to-drawing-layer");

    const afterArtwork = evaluateProductionPipeline({
      currentPath: "/studio/canvas",
      cutCount: 4,
      has3dComposition: true,
      has3dRenderLayerApplied: true,
      strokeCount: 120,
      coloringLayerCount: 2,
      balloonCount: 0,
    });
    expect(afterArtwork.stages[2]?.readiness).toBe("handoff-ready");
    expect(afterArtwork.nextHandoff.id).toBe("move-to-review-stage");
    expect(afterArtwork.singleLineSummaryKo).toContain("검수·연재 협업으로 넘기기");

    const readyToPublish = evaluateProductionPipeline({
      currentPath: "/studio/comic",
      cutCount: 4,
      has3dComposition: true,
      has3dRenderLayerApplied: true,
      strokeCount: 120,
      coloringLayerCount: 2,
      balloonCount: 18,
      rightsBomVerified: false,
      preflightChecked: false,
    });
    expect(readyToPublish.nextHandoff.id).toBe("open-publish-preflight");
    expect(readyToPublish.singleLineSummaryKo).toContain("출고 준비 열기");
  });

  it("원클릭 핸드오프가 Command Bus 이벤트, 라이브 명령 또는 라우트 이동, 루프 엔진 지표를 통합한다", () => {
    const bus = createStudioCommandEventBus();
    const loop = bus.createAttachedLoopEngine({ longTaskThresholdMs: 50 });
    loop.step(0);
    loop.step(65);
    loop.step(130);
    loop.step(195);
    const evaluated = evaluateProductionPipeline({
      cutCount: 3,
      has3dComposition: false,
      loopMetrics: loop.getMetrics(),
    });
    expect(evaluated.singleLineSummaryKo).toContain("프레임 지연 완화 권장");

    const events: string[] = [];
    bus.on("pipeline:handoff-requested", (ev) => events.push(`handoff:${ev.handoffId}:${ev.toStage}`));
    bus.on("intent:executed", (ev) => events.push(`intent:${ev.intentId}:${ev.route}`));
    bus.on("route:navigate-requested", (ev) => events.push(`nav:${ev.href}`));

    const onNavigate = vi.fn();
    const letteringHandoff = resolveHandoffForStage("review")!;
    const modeRoute = dispatchPipelineHandoff(letteringHandoff, {
      bus,
      source: "copilot",
      compiledPrompt: evaluated.compiledPrompt,
      onNavigate,
    });
    expect(modeRoute).toBe("route-navigate");
    expect(onNavigate).toHaveBeenCalledWith("/production");
    expect(bus.getHudSnapshot().lastPipelineHandoff?.handoffId).toBe("move-to-review-stage");
    expect(events).toEqual([
      "handoff:move-to-review-stage:review",
      "intent:virtual-studio-meeting:/production",
      "nav:/production",
    ]);

    const liveExecuted: string[] = [];
    const modeLive = dispatchPipelineHandoff(evaluated.nextHandoff, {
      bus,
      source: "palette",
      onExecuteCommand: (commandId) => {
        liveExecuted.push(commandId);
        return true;
      },
    });
    expect(modeLive).toBe("live-command");
    expect(liveExecuted).toEqual(["insert.background-3d"]);
  });
});
