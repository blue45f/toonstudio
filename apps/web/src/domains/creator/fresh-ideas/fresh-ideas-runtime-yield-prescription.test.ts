import { scenarioNodeGraphDocumentSchema } from "@toonstudio/contracts/scenario-node-pipeline";
import { describe, expect, it } from "vitest";

import type { ScenarioRuntimeYieldEvent } from "../motion-webtoon/scenario-runtime-yield-telemetry";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import {
  analyzeScenarioYieldForFreshIdeas,
  stageScenarioYieldPrescriptionToFreshIdeas,
} from "./fresh-ideas-runtime-yield-prescription";
import { buildScenarioGraphFromStoryboardPacket } from "./fresh-ideas-scenario-node-bridge";
import {
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "./fresh-ideas-spark-pace-bridge";
import { buildThreeCutStoryboardSeedPacket } from "./fresh-ideas-storyboard-seed-packet";

function makeTestGraph() {
  const bundle = ingestFreshIdeasSources([
    {
      id: "src-1",
      title: "옥상 추격전 1화",
      kind: "article",
      content:
        "낮 옥상 추격에서 심야 지하 작업실 대치로 넘어가는 스릴러 원고입니다. 하지만 조명 전환과 카메라 거리 변화가 급격합니다.",
    },
  ]);
  const decon = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, decon);
  const packet = buildThreeCutStoryboardSeedPacket({
    lens: lenses[0]!,
    sourceTitle: "옥상 추격전 1화",
    cutCountOption: 3,
  });
  const built = buildScenarioGraphFromStoryboardPacket(packet).graph;
  return scenarioNodeGraphDocumentSchema.parse({
    ...built,
    projectId: "proj-yield-rx-1",
    scenes: built.scenes.map((scene, index) => {
      if (index === 0) {
        return {
          ...scene,
          timeOfDay: "day" as const,
          cuts: scene.cuts.map((cut) => ({
            ...cut,
            cameraRule: "wide-landscape-establishing" as const,
          })),
        };
      }
      if (index === 1) {
        return {
          ...scene,
          timeOfDay: "night" as const,
          cuts: scene.cuts.map((cut) => ({
            ...cut,
            cameraRule: "extreme-closeup" as const,
          })),
        };
      }
      return scene;
    }),
  });
}

describe("03 런타임 수율·색온도·구도 연속성 → Fresh Ideas 교정 콘티 자동 역처방", () => {
  it("채택된 컷의 의도적 2D 리터치(layered-roundtrip)와 실제 생성 미채택·실패(comfy-conti)를 엄격히 분리한다", async () => {
    const graph = makeTestGraph();
    const events: readonly ScenarioRuntimeYieldEvent[] = [
      {
        id: "ev-1",
        recordedAtIso: "2026-12-09T01:00:00.000Z",
        kind: "comfy-conti",
        sceneNumber: 1,
        targetId: "scene-1-cut-1",
        durationMs: 2400,
        adopted: true,
        failed: false,
        templateId: "controlnet-lineart",
        balloonSafeZoneLayout: "top-right-lead",
      },
      {
        id: "ev-2",
        recordedAtIso: "2026-12-09T01:02:00.000Z",
        kind: "layered-roundtrip",
        sceneNumber: 1,
        targetId: "scene-1-cut-1",
        durationMs: 120,
        adopted: true,
        failed: false,
        templateId: "controlnet-lineart",
        roundtripTargetStage: "lineart",
      },
      {
        id: "ev-3",
        recordedAtIso: "2026-12-09T01:03:00.000Z",
        kind: "layered-roundtrip",
        sceneNumber: 1,
        targetId: "scene-1-cut-1",
        durationMs: 110,
        adopted: true,
        failed: false,
        templateId: "controlnet-lineart",
        roundtripTargetStage: "coloring",
      },
      {
        id: "ev-4",
        recordedAtIso: "2026-12-09T01:05:00.000Z",
        kind: "comfy-conti",
        sceneNumber: 2,
        targetId: "scene-2-cut-1",
        durationMs: 3100,
        adopted: false,
        failed: false,
        templateId: "ipadapter-faceid",
        balloonSafeZoneLayout: "none",
      },
      {
        id: "ev-5",
        recordedAtIso: "2026-12-09T01:06:00.000Z",
        kind: "comfy-conti",
        sceneNumber: 2,
        targetId: "scene-2-cut-1",
        durationMs: 2900,
        adopted: false,
        failed: true,
        templateId: "ipadapter-faceid",
      },
    ];

    const result = await analyzeScenarioYieldForFreshIdeas({ graph, events });

    expect(result.retouchSeparation.intentional2dRetouchCount).toBe(2);
    expect(result.retouchSeparation.intentional2dRetouchScenes).toEqual([1]);
    expect(result.retouchSeparation.actualFailureOrRejectionCount).toBe(2);
    expect(
      result.retouchSeparation.failureHotspots.map((h) => h.sceneNumber),
    ).toEqual([2]);

    // kelvin-jump(씬1->씬2, 씬2->씬3 등) + camera-jump + 씬2 저수율 핫스팟 포함
    expect(result.reviewFeedbackSignal.openFindingCount).toBeGreaterThanOrEqual(3);
    expect(result.reviewFeedbackSignal.recommendedCoreLensId).toBe("practical-playbook");
    expect(result.correctiveStoryboardPacket.cuts.length).toBeGreaterThanOrEqual(3);
    expect(result.correctiveStoryboardPacket.allCutsMobileLegible).toBe(true);
  });

  it("stageScenarioYieldPrescriptionToFreshIdeas 호출 시 Fresh Ideas 브리지 엔벨로프에 역처방 패킷과 reviewFeedback을 스테이징한다", async () => {
    resetFreshIdeasBridgeEnvelope();
    const graph = makeTestGraph();
    const staged = await stageScenarioYieldPrescriptionToFreshIdeas({
      graph,
      events: [],
      nowIso: "2026-12-09T02:00:00.000Z",
    });

    const envelope = loadFreshIdeasBridgeEnvelope();
    expect(envelope.motionHandoff?.handoffId).toBe(staged.handoffPacket.handoffId);
    expect(envelope.motionHandoff?.reviewFeedback?.feedbackId).toBe(
      staged.prescription.reviewFeedbackSignal.feedbackId,
    );
    expect(envelope.motionHandoff?.sourceTitleKo).toContain("[수율·연속성 역처방]");
  });
});
