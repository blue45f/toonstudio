import { describe, expect, it } from "vitest";

import {
  STUDIO_FEATURE_NODES,
  composeIntentContextPrompt,
  recommendNextFeatureSteps,
  routeNaturalLanguageIntent,
  verifyFeatureGraphIntegrity,
} from "./studio-feature-graph";

describe("studio-feature-graph", () => {
  it("passes DAG acyclicity, zero-orphan reachability, and reference integrity", () => {
    const report = verifyFeatureGraphIntegrity();

    expect(report.ok).toBe(true);
    expect(report.cycles).toEqual([]);
    expect(report.orphanNodeIds).toEqual([]);
    expect(report.missingReferences).toEqual([]);
    expect(report.duplicateIds).toEqual([]);
    expect(report.nodeCount).toBe(STUDIO_FEATURE_NODES.length);
  });

  it("detects cycles and orphan nodes when fed an invalid graph fixture", () => {
    const base = STUDIO_FEATURE_NODES.slice(0, 2);
    const report = verifyFeatureGraphIntegrity(
      [
        { ...base[0]!, nextSteps: ["story-script-lab"], dependsOn: ["story-script-lab"] },
        { ...base[1]!, nextSteps: [], dependsOn: [] },
        {
          ...base[1]!,
          id: "orphan-island",
          dependsOn: [],
          nextSteps: [],
        },
      ],
      ["creator-start-hub"],
    );

    expect(report.ok).toBe(false);
    expect(report.cycles.length).toBeGreaterThan(0);
    expect(report.orphanNodeIds).toContain("orphan-island");
  });

  it.each([
    ["웹툰 컷 그리기", "draw-webtoon-panels", "/studio/canvas"],
    ["만화 펜선/수채화 시작", "draw-webtoon-panels", "/studio/canvas"],
    ["3D 배경+캐릭터 배치", "stage-3d-background-character", "/studio/bg3d"],
    ["캐릭터와 3D 배경 한 화면에 놓기", "stage-3d-background-character", "/studio/bg3d"],
    ["가상 스튜디오 회의", "virtual-studio-meeting", "/studio/space?zone=stage"],
    ["가상 스튜디오 팀 회의실 들어가기", "virtual-studio-meeting", "/studio/space?zone=stage"],
    ["방음 부스", "soundproof-focus-booth", "/studio/space?zone=desk"],
    ["크레딧·구독 예측", "credit-subscription-forecast", "/studio/ai-lab#ai-credit-playbook"],
    ["크레딧 소모 계산하기", "credit-subscription-forecast", "/studio/ai-lab#ai-credit-playbook"],
    ["자동 마감 점검", "auto-deadline-preflight", "/studio/publish"],
  ])("routes Korean natural goal '%s' -> %s (%s)", (query, expectedId, expectedRoute) => {
    const matches = routeNaturalLanguageIntent(query);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0]?.node.id).toBe(expectedId);
    expect(matches[0]?.node.route).toBe(expectedRoute);
    expect(matches[0]?.compiledPrompt.length).toBeGreaterThan(10);
  });

  it("recommends fastest next step based on role, goals, and current route", () => {
    const teamRecs = recommendNextFeatureSteps({
      collaborationMode: "team",
      role: "director",
      goals: ["team-production"],
      limit: 3,
    });
    expect(teamRecs).toHaveLength(3);
    expect(teamRecs[0]?.isFastestNextStep).toBe(true);
    expect(teamRecs.map((item) => item.node.id)).toContain("virtual-studio-meeting");

    const after3dRecs = recommendNextFeatureSteps({
      currentPath: "/studio/bg3d",
      role: "creator",
      limit: 3,
    });
    expect(after3dRecs.map((item) => item.node.id)).toContain("draw-webtoon-panels");
  });

  it("compiles bounded AI context prompts without duplicating fragments", () => {
    const prompt = composeIntentContextPrompt({
      basePrompt: "빛 방향을 맞춰 줘",
      intentTitle: "웹툰 컷 그리기",
      roleLabel: "선화",
      goalLabels: ["연재 작품 제작"],
      contextFragments: ["선화", "300자 안에 담기"],
      maxLength: 140,
    });

    expect(prompt.length).toBeLessThanOrEqual(140);
    expect(prompt).toContain("빛 방향을 맞춰 줘");
    expect(prompt).toContain("역할: 선화");
  });
});
