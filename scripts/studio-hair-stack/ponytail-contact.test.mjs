import { Mesh } from "three";
import { describe, expect, it } from "vitest";

import fixture from "../../apps/web/src/domains/creator/vrm/__fixtures__/studio-vrm-head-profiles.json";
import { mergeStudioVrmAuthoredHairGeometry } from "../../apps/web/src/domains/creator/vrm/studio-vrm-authored-hair-geometry";
import { applyAvatarForgeHairStyleRecipe, buildAvatarForgeHairParts, createAvatarForgeState } from "../../apps/web/src/domains/creator/vrm/studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "../../apps/web/src/domains/creator/vrm/studio-vrm-avatar-forge-hair-object";
import { resolveStudioVrmHeadFit } from "../../apps/web/src/domains/creator/vrm/studio-vrm-head-fit";
import { measurePonytailContact } from "./ponytail-contact.mjs";
import { mountedTail } from "./tail-body.mjs";

function fitted(id) {
  const fit = resolveStudioVrmHeadFit(fixture.models.find(model => model.id === id));
  const state = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), "ponytail");
  const parts = buildAvatarForgeHairParts(state, expandAvatarForgeHairPartsForRender);
  const instances = fitAvatarForgeHairParts(parts, fit);
  return { fit, state, instances };
}

describe("렌더된 포니테일 접촉 검사", () => {
  it.each(["sample-vrm", "shion", "quaternius-modular-female-casual"])("%s 매듭은 본체 뿌리로, 상체 간섭은 양쪽 끝 가닥까지 검사한다", id => {
    const { fit, state, instances } = fitted(id);
    const merged = mergeStudioVrmAuthoredHairGeometry(instances);
    const mesh = new Mesh(merged);
    try {
      const contact = measurePonytailContact(merged, state, fit);
      expect(contact.rootVertices).toBeGreaterThan(0);
      expect(contact.insideKnot).toBe(contact.rootVertices);
      expect(contact.ranges.map(r => r.id)).toEqual(["pony-tail", "pony-tail-inner", "pony-tail-outer"]);
      const { geometry, sections } = mountedTail(mesh, contact);
      try {
        expect(geometry.getAttribute("position").count).toBe(contact.ranges.reduce((sum, r) => sum + r.vertexCount, 0));
        expect(sections[0].t).toBe(0);
        expect(sections.at(-1).t).toBe(1);
      } finally { geometry.dispose(); }
      // 템플릿이 아닌 실제 메시에서 매듭 이탈과 마지막 가닥의 손상을 검출해야 한다.
      const positions = merged.getAttribute("position");
      const uv = merged.getAttribute("uv");
      const root = contact.ranges[0].firstVertex;
      expect(uv.getY(root)).toBe(0);
      positions.setX(root, 100);
      expect(measurePonytailContact(merged, state, fit).insideKnot).toBe(contact.rootVertices - 1);
      uv.setX(contact.ranges.at(-1).firstVertex, -1);
      expect(() => measurePonytailContact(merged, state, fit)).toThrow(/UV/);
    } finally {
      merged.dispose();
      mesh.material.dispose();
    }
  });

  it("한 갈래를 빠뜨린 메시를 정상으로 판정하지 않는다", () => {
    const { fit, state, instances } = fitted("shion");
    const partial = mergeStudioVrmAuthoredHairGeometry(instances.slice(0, -1));
    try {
      expect(() => measurePonytailContact(partial, state, fit)).toThrow(/pony-tail-outer/);
    } finally { partial.dispose(); }
  });
});
