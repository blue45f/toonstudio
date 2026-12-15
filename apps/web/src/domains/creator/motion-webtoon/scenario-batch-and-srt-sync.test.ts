import { describe, expect, it } from "vitest";

import "./__tests__/scenario-device-database";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import {
  buildScenarioGraphFromStoryboardPacket,
  recommendComfyTemplateAndSafeZoneForCut,
} from "../editorial-remix/storyboard/scenario-node-bridge";
import { buildThreeCutStoryboardSeedPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import {
  planScenarioComfyBatchTargets,
  runScenarioComfyBatchQueue,
} from "./scenario-comfy-batch-queue";
import {
  buildScenarioMotionDubbingPack,
  exportScenarioMotionDubbingSrt,
} from "./scenario-motion-srt-cuesheet-sync";
import { loadScenarioRuntimeYieldEvents } from "./scenario-runtime-yield-telemetry";

function buildSampleScenarioFromFreshIdeas() {
  const bundle = ingestFreshIdeasSources([
    {
      id: "src-batch",
      title: "궤도 엘리베이터 탈출기",
      kind: "article",
      content:
        "모두가 상층부 격벽을 열려 할 때 주인공은 하부 감압 밸브를 먼저 잠가 추격을 따돌립니다.",
    },
  ]);
  const decon = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, decon);
  const packet = buildThreeCutStoryboardSeedPacket({
    lens: lenses[0]!,
    sourceTitle: "궤도 엘리베이터 탈출기",
    cutCountOption: 3,
  });
  return buildScenarioGraphFromStoryboardPacket(packet);
}

describe("04 샷 코드별 ComfyUI 라우팅 + 순차 배치 큐 + 모션 .srt 더빙 큐시트 동기화", () => {
  it("카메라 샷 코드와 대사 밀도에 따라 최적 ComfyUI 템플릿과 말풍선 안전영역을 자동 배정한다", () => {
    const wsRouting = recommendComfyTemplateAndSafeZoneForCut({
      shotCode: "WS",
      dialogueCharacterCount: 18,
      hasCharacterSpeaker: false,
      sceneNumber: 1,
    });
    expect(wsRouting.templateId).toBe("controlnet-lineart");
    expect(wsRouting.balloonSafeZoneLayout).toBe("top-right-lead");

    const cuSilentFace = recommendComfyTemplateAndSafeZoneForCut({
      shotCode: "ECU",
      dialogueCharacterCount: 0,
      hasCharacterSpeaker: true,
      sceneNumber: 2,
    });
    expect(cuSilentFace.templateId).toBe("ipadapter-faceid");
    expect(cuSilentFace.balloonSafeZoneLayout).toBe("none");

    const cuDialogueEnding = recommendComfyTemplateAndSafeZoneForCut({
      shotCode: "CU",
      dialogueCharacterCount: 22,
      hasCharacterSpeaker: true,
      sceneNumber: 3,
      isEpisodeEndingCut: true,
    });
    expect(cuDialogueEnding.templateId).toBe("controlnet-ipadapter-hybrid");
    expect(cuDialogueEnding.balloonSafeZoneLayout).toBe("dual-diagonal");
  });

  it("순차 배치 큐가 미렌더 컷만 실행하고, 중간 편집된 씬 덮어쓰기를 방지하며, AbortSignal 취소 시 완료된 컷을 보존한다", async () => {
    const built = buildSampleScenarioFromFreshIdeas();
    let liveGraph = built.graph;

    const initialTargets = planScenarioComfyBatchTargets({
      graph: liveGraph,
      cutWorkflowRouting: built.cutWorkflowRouting,
    });
    expect(initialTargets).toHaveLength(3);
    // 컷 1은 WS 설정 샷이므로 controlnet-lineart, 컷 2는 CU 대사 샷이므로 controlnet-ipadapter-hybrid
    expect(initialTargets[0]?.templateId).toBe("controlnet-lineart");
    expect(initialTargets[1]?.templateId).toBe("controlnet-ipadapter-hybrid");

    const abortController = new AbortController();
    const runResult = await runScenarioComfyBatchQueue({
      actorId: "author-batch-suite",
      graph: liveGraph,
      getLatestGraph: () => liveGraph,
      cutWorkflowRouting: built.cutWorkflowRouting,
      signal: abortController.signal,
      renderCut: async ({ target }) => {
        if (target.sceneNumber === 2) {
          // 2번 씬 렌더 도중 사용자가 2번 씬 대사를 수정한 상황 시뮬레이션
          liveGraph = {
            ...liveGraph,
            scenes: liveGraph.scenes.map((sc) =>
              sc.sceneNumber === 2
                ? {
                    ...sc,
                    dialogues: [{ speaker: "주인공", line: "방금 수정한 새 대사예요" }],
                  }
                : sc,
            ),
          };
          // 2번 씬 직후 사용자가 배치 취소를 누름 -> 3번 씬은 시작하지 않고 1번 씬 완료본은 보존돼야 함
          return { imageDataUrl: "data:image/png;base64,iVBORw0KGgo=" };
        }
        return { imageDataUrl: `data:image/png;base64,cut_${target.sceneNumber}` };
      },
      onProgress: (u) => {
        if (u.target.sceneNumber === 2 && u.phase === "skipped-mutated") {
          abortController.abort();
        }
      },
    });

    expect(runResult.completedCutIds).toEqual(["scene-1-cut-1"]);
    expect(runResult.skippedMutatedCutIds).toEqual(["scene-2-cut-1"]);
    expect(runResult.cancelled).toBe(true);
    expect(runResult.nextAppliedImages["scene-1-cut-1"]?.dataUrl).toBe(
      "data:image/png;base64,cut_1",
    );
    expect(runResult.nextAppliedImages["scene-2-cut-1"]).toBeUndefined();
    expect(runResult.recordedYieldEvents).toHaveLength(1);
    expect(runResult.telemetryWarnings).toEqual([]);
    expect(await loadScenarioRuntimeYieldEvents("author-batch-suite", liveGraph.projectId)).toEqual(runResult.recordedYieldEvents);
  });

  it("시나리오 대사와 말풍선 안전영역 좌표를 동기화해 표준 SubRip(.srt)과 화자별 더빙 큐시트를 생성한다", () => {
    const built = buildSampleScenarioFromFreshIdeas();
    const dubbingPack = buildScenarioMotionDubbingPack({
      graph: built.graph,
      cutWorkflowRouting: built.cutWorkflowRouting,
    });

    expect(dubbingPack.cues.length).toBe(3);
    expect(dubbingPack.cues[0]?.startTimecodeSrt).toMatch(
      /^\d{2}:\d{2}:\d{2},\d{3}$/u,
    );
    expect(dubbingPack.cues[0]?.safeZoneLayout).not.toBe("none");
    expect(dubbingPack.cues[0]?.safeZoneBox.widthNorm).toBeGreaterThan(0.4);

    const srt = exportScenarioMotionDubbingSrt(dubbingPack);
    expect(srt).toContain(
      `1\n${dubbingPack.cues[0]?.startTimecodeSrt} --> ${dubbingPack.cues[0]?.endTimecodeSrt}`,
    );
    expect(srt).toContain("[주인공]");
    expect(dubbingPack.cueSheetMarkdownKo).toContain("모션 더빙·자막 큐시트");
  });
});
