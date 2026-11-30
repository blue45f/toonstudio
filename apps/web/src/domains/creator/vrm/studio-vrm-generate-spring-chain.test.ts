import { describe, expect, it } from "vitest";

import { AVATAR_FORGE_PRESETS, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { buildStudioVrmGenerateAuthoringSnapshot, createStudioVrmGenerateRecipe } from "./studio-vrm-generate-recipe";
import { listStudioVrmSpringChainIssues } from "./studio-vrm-generate-spring-chain";

import type { StudioVrmExportNode, StudioVrmExportSceneSnapshot } from "./studio-vrm-export-plan";

function snapshotOf(presetId: string, bones?: number): StudioVrmExportSceneSnapshot {
  const state = createAvatarForgeState(presetId);
  return buildStudioVrmGenerateAuthoringSnapshot(createStudioVrmGenerateRecipe({
    state: bones === undefined ? state : withAvatarForgeVrmAuthoring(state, { hairSway: { global: { bones } } }),
    allowDefaultPreset: false,
  }));
}

/** 노드 하나의 자식을 바꾼 스냅샷. */
function withChildren(snapshot: StudioVrmExportSceneSnapshot, node: number, children: readonly number[]): StudioVrmExportSceneSnapshot {
  const nodes: StudioVrmExportNode[] = snapshot.nodes.map((entry, index) => (index === node ? { ...entry, children } : entry));
  return { ...snapshot, nodes };
}

describe("생성 VRM 스프링 체인 불변식", () => {
  it.each(AVATAR_FORGE_PRESETS.flatMap(({ id }) => [undefined, 2, 8].map((bones) => ({ id, bones }))))(
    "$id · 본 수 $bones: 모든 스프링이 곧은 사슬이고 서로 노드를 나누지 않는다",
    ({ id, bones }) => {
      const snapshot = snapshotOf(id, bones);
      expect(listStudioVrmSpringChainIssues(snapshot), id).toEqual([]);
    },
  );

  it("스프링이 없으면 문제도 없다", () => {
    const snapshot = snapshotOf("pop-twin");
    expect(listStudioVrmSpringChainIssues({ ...snapshot, springBone: undefined })).toEqual([]);
  });

  describe("깨뜨린 체인을 규칙별로 알린다", () => {
    const base = snapshotOf("pop-twin");
    const springs = base.springBone?.springs ?? [];
    const first = springs[0]!;
    const second = springs[1]!;
    const middle = first.joints[1]!.node;
    const last = first.joints[first.joints.length - 1]!.node;

    it("가지 친 마디", () => {
      const broken = withChildren(base, middle, [...(base.nodes[middle]?.children ?? []), second.joints[0]!.node]);
      expect(listStudioVrmSpringChainIssues(broken).some((issue) => issue.includes(`마디 ${middle} 의 자식`))).toBe(true);
    });

    it("두 스프링이 함께 쓰는 노드", () => {
      const broken: StudioVrmExportSceneSnapshot = {
        ...base,
        springBone: {
          ...base.springBone!,
          springs: springs.map((spring, index) => (index === 1 ? { ...spring, joints: [...spring.joints, first.joints[0]!] } : spring)),
        },
      };
      expect(listStudioVrmSpringChainIssues(broken).some((issue) => issue.includes("함께 씀"))).toBe(true);
    });

    it("다른 스프링 안에 매달린 뿌리", () => {
      // 둘째 스프링의 뿌리를 첫 스프링의 끝 마디 아래로 옮긴다(끝 마디에 자식이 생기는 것도 함께 알린다).
      const root = second.joints[0]!.node;
      const detached = base.nodes.map((node) => (node.children?.includes(root) ? { ...node, children: node.children.filter((child) => child !== root) } : node));
      const broken = withChildren({ ...base, nodes: detached }, last, [root]);
      const issues = listStudioVrmSpringChainIssues(broken);
      expect(issues.some((issue) => issue.includes("뿌리의 부모"))).toBe(true);
      expect(issues.some((issue) => issue.includes(`끝 마디 ${last}`))).toBe(true);
    });

    it("휴머노이드 본을 스프링에 넣음", () => {
      const head = base.humanoidBones.head;
      if (head === undefined) throw new Error("expected a head bone node");
      const broken: StudioVrmExportSceneSnapshot = {
        ...base,
        springBone: { ...base.springBone!, springs: [{ ...first, joints: [{ ...first.joints[0]!, node: head }, ...first.joints.slice(1)] }, ...springs.slice(1)] },
      };
      expect(listStudioVrmSpringChainIssues(broken).some((issue) => issue.includes("휴머노이드 본"))).toBe(true);
    });
  });
});
