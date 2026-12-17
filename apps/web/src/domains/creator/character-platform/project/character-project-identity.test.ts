import { describe, expect, it } from "vitest";

import { rebaseCharacterSurfaceInkIdentity } from "./character-project-identity";

import type {
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";

const from = { modelId: "device-a-model-1", documentId: "character-shaper:device-a-model-1" };
const to = { modelId: "device-b-model-9", documentId: "character-shaper:device-b-model-9" };

function stroke(strokeId: string, topologyRevision: string, extra: Partial<CharacterSurfaceInkStroke> = {}): CharacterSurfaceInkStroke {
  const anchor = {
    meshAssetId: "Root/Body", topologyRevision, primitiveIndex: 0, triangleIndex: 3,
    barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
    skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
  };
  return {
    strokeId, meshAssetId: "Root/Body", topologyRevision, status: "valid",
    style: { color: "#111111", widthMode: "surface", baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
      pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true },
    anchors: [anchor, { ...anchor, triangleIndex: 4 }],
    ...extra,
  };
}

function documentOf(strokes: readonly CharacterSurfaceInkStroke[]): CharacterSurfaceInkDocument {
  return { version: 1, layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes }] };
}

function revisions(document: CharacterSurfaceInkDocument): readonly string[][] {
  return document.layers.flatMap((layer) => layer.strokes.map((item) => [item.topologyRevision, ...item.anchors.map((anchor) => anchor.topologyRevision)]));
}

describe("3D 펜선 기기 식별자 옮기기", () => {
  it("대칭 대기 획(mirror-pending:)도 안쪽 개정의 모델 ID 를 옮긴다", () => {
    const geometry = `${from.modelId}:Root/Body:geometry-v2:5f2c`;
    const rebased = rebaseCharacterSurfaceInkIdentity(documentOf([
      stroke("source", geometry, { pairId: "ink:pair-1" }),
      stroke("mirror", `mirror-pending:${geometry}`, { status: "needs-reprojection", pairId: "ink:pair-1" }),
      stroke("topology", `mirror-pending:topology:${from.modelId}:abc`, { status: "needs-reprojection" }),
    ]), from, to);
    const moved = `${to.modelId}:Root/Body:geometry-v2:5f2c`;
    expect(revisions(rebased)).toEqual([
      [moved, moved, moved],
      [`mirror-pending:${moved}`, `mirror-pending:${moved}`, `mirror-pending:${moved}`],
      [`mirror-pending:topology:${to.modelId}:abc`, `mirror-pending:topology:${to.modelId}:abc`, `mirror-pending:topology:${to.modelId}:abc`],
    ]);
    expect(rebased.layers[0]?.strokes.map((item) => item.pairId)).toEqual(["ink:pair-1", "ink:pair-1", undefined]);
  });

  it("다른 모델의 개정과 프리셋 보관 개정은 그대로 두고, 색 출처도 지킨다", () => {
    const other = "other-model:Root/Body:geometry-v2:9999";
    const rebased = rebaseCharacterSurfaceInkIdentity(documentOf([
      stroke("other", other),
      stroke("pending-other", `mirror-pending:${other}`, { status: "needs-reprojection" }),
      stroke("preset", "preset-ink:conn:10:30:abc", { status: "needs-reprojection" }),
      stroke("outline", `${from.modelId}:Root/Body:geometry-v2:1`, {
        style: { ...stroke("x", "r").style, colorSource: "outline" },
      }),
    ]), from, to);
    expect(revisions(rebased).map((item) => item[0])).toEqual([
      other, `mirror-pending:${other}`, "preset-ink:conn:10:30:abc", `${to.modelId}:Root/Body:geometry-v2:1`,
    ]);
    expect(rebased.layers[0]?.strokes[3]?.style.colorSource).toBe("outline");
  });

  it("식별자가 같으면 문서를 그대로 돌려준다", () => {
    const document = documentOf([stroke("same", `mirror-pending:${from.modelId}:Root/Body:geometry-v2:1`)]);
    expect(rebaseCharacterSurfaceInkIdentity(document, from, from)).toBe(document);
  });
});
