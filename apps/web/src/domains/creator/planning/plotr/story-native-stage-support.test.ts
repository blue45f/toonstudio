import { describe, expect, it, vi } from "vitest";
import { studioBg3dRoomFurnitureParts } from "../../bg3d/studio-bg3d-room-furniture";
import { createDefaultStudioBg3dSceneDocument } from "../../contracts/studio-bg3d-scene-document";
import { measureStoryNativeStageSupport, placeStoryNativeStageOnSupport } from "./story-native-stage-support";
import type { StudioBg3dSceneDocument, StudioBg3dSceneNode } from "../../contracts/studio-bg3d-scene-document";

vi.mock("@/shared/lib/i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n")>();
  const { default: ko } = await import("../../../../../public/i18n/app/storyNativeStage/ko.json");
  return { ...actual, translateNow: (...args: Parameters<typeof actual.translateNow>) => {
    const value: unknown = Reflect.get(ko, args[0]);
    return typeof value === "string" ? value : actual.translateNow(...args);
  } };
});

function furniture(kind: "chair" | "bed"): StudioBg3dSceneDocument {
  return { ...createDefaultStudioBg3dSceneDocument(), nodes: studioBg3dRoomFurnitureParts(kind, 2.5).map((part, index): StudioBg3dSceneNode => ({
    kind: "primitive", id: `object-${index}`, name: `이름을 바꾼 부품 ${index}`, primitiveKind: part.kind,
    color: part.color, transform: { position: part.offset, rotation: [0, 0, 0], scale: part.scale },
    visible: true, locked: false, castsShadow: true, receivesShadow: true,
  })) };
}

describe("실제 가구 메시의 지지면", () => {
  it.each([["chair", "object-0", 0.47], ["bed", "object-1", 0.55]] as const)("%s의 %s 실제 도형에서 %sm 지지면을 찾는다", (kind, nodeId, height) => {
    const scene = furniture(kind), before = JSON.stringify(scene);
    const hit = measureStoryNativeStageSupport(scene, nodeId, 0, 0);
    expect(hit?.point[1]).toBeCloseTo(height, 8);
    expect(hit?.normal[1]).toBeCloseTo(1, 8);
    expect(JSON.stringify(scene)).toBe(before);
  });

  it("월드 부모의 이동·회전·스케일을 실제 Three 계층과 똑같이 적용한다", () => {
    const scene = furniture("chair"), seat = scene.nodes[0];
    if (!seat) throw new Error("좌판 fixture 누락");
    const parent: StudioBg3dSceneNode = { ...seat, id: "parent", transform: { position: [1, 0.7, 2], rotation: [0, Math.PI / 3, 0], scale: [1.5, 2, 1.5] } };
    const nested = { ...scene, nodes: [parent, ...scene.nodes.map((node) => ({ ...node, parentId: parent.id }))] };
    expect(measureStoryNativeStageSupport(nested, seat.id, 1, 2)?.point[1]).toBeCloseTo(1.64, 8);
    expect(measureStoryNativeStageSupport(nested, seat.id, 8, 8)).toBeNull();
    expect(measureStoryNativeStageSupport({ ...nested, nodes: nested.nodes.map((node) => node.id === parent.id ? { ...node, visible: false } : node) }, seat.id, 1, 2)).toBeNull();
  });

  it("숨김 태그와 없는 면은 건너뛰고 명시한 접촉 오프셋만 루트에 반영한다", () => {
    const scene = furniture("bed");
    const hidden = { ...scene, meta: { hiddenTags: ["hidden"] }, nodes: scene.nodes.map((node) => ({ ...node, tags: ["hidden"] })) };
    expect(measureStoryNativeStageSupport(hidden, "object-1", 0, 0)).toBeNull();
    expect(measureStoryNativeStageSupport(scene, "missing", 0, 0)).toBeNull();
    const hit = measureStoryNativeStageSupport(scene, "object-1", 0, 0);
    if (!hit) throw new Error("실제 침대 지지면을 찾지 못함");
    const transform = { position: [0, 0, 0], rotationY: 0.3 } as const;
    expect(placeStoryNativeStageOnSupport(transform, hit, 0.2)?.position[1]).toBeCloseTo(0.35, 8);
    expect(transform.position).toEqual([0, 0, 0]);
    expect(placeStoryNativeStageOnSupport(transform, hit, Number.NaN)).toBeNull();
  });
});
