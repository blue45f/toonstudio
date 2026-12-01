/**
 * 생성 VRM 스프링 체인의 구조 불변식.
 *
 * three-vrm 은 이웃한 두 마디마다 조인트를 만들고(마지막 마디는 꼬리), VRM 0.0 변환기는 체인 뿌리 하나로
 * 묶음을 만들어 그 아래를 모두 흔든다. 그래서 체인이 곧은 사슬이 아니거나, 두 스프링이 노드를 나누거나,
 * 한 스프링의 뿌리가 다른 스프링 안에 매달리면 흔들림이 조용히 깨진다(다른 앱에서 두 번 흔들리거나 가지가
 * 빠진다). VRMC_springBone 쓰기 검증은 값 범위만 보므로, 헤어·의상 스프링을 더하는 생성 경로가 내보내기
 * 전에 여기서 구조를 확인한다.
 */

import type { StudioVrmExportSceneSnapshot } from "./studio-vrm-export-plan";

/** 스냅샷의 스프링 체인 구조 문제 목록. 비면 문제가 없다. */
export function listStudioVrmSpringChainIssues(
  snapshot: Pick<StudioVrmExportSceneSnapshot, "nodes" | "humanoidBones" | "springBone">,
): readonly string[] {
  const springs = snapshot.springBone?.springs ?? [];
  if (springs.length === 0) return [];
  const { nodes } = snapshot;
  const parentOf = new Map<number, number>();
  nodes.forEach((node, index) => node.children?.forEach((child) => parentOf.set(child, index)));
  const humanoid = new Set<number>(Object.values(snapshot.humanoidBones));
  const owner = new Map<number, string>();
  const issues: string[] = [];

  springs.forEach((spring, springIndex) => {
    const label = spring.name ?? `#${springIndex}`;
    const chain = spring.joints.map((joint) => joint.node);
    if (chain.length === 0) issues.push(`${label}: 마디가 없음`);
    chain.forEach((node, index) => {
      const shared = owner.get(node);
      if (shared !== undefined) issues.push(`${label}: 노드 ${node} 를 ${shared} 와 함께 씀`);
      else owner.set(node, label);
      if (humanoid.has(node)) issues.push(`${label}: 노드 ${node} 가 휴머노이드 본`);
      const children = nodes[node]?.children ?? [];
      const next = chain[index + 1];
      if (next === undefined) {
        if (children.length > 0) issues.push(`${label}: 끝 마디 ${node} 에 자식이 있음`);
      } else if (children.length !== 1 || children[0] !== next) {
        issues.push(`${label}: 마디 ${node} 의 자식이 다음 마디 ${next} 하나가 아님`);
      }
    });
  });

  springs.forEach((spring, springIndex) => {
    const root = spring.joints[0]?.node;
    const parent = root === undefined ? undefined : parentOf.get(root);
    const holder = parent === undefined ? undefined : owner.get(parent);
    if (holder !== undefined) issues.push(`${spring.name ?? `#${springIndex}`}: 뿌리의 부모 ${parent} 가 ${holder} 안에 있음`);
  });
  return issues;
}
