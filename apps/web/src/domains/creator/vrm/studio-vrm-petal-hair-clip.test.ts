import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { STUDIO_VRM_HAIR_CLIPS } from "./studio-vrm-hair-clips";
import { studioVrmPropAssetRequestUrl } from "./studio-vrm-prop-asset-runtime";
import { isAiGeneratedVrmPropId, paintedVrmPropRevisionId } from "./studio-vrm-prop-assets";
import { createPropInstance, propDefById } from "./studio-vrm-props";

interface ClipMaterial {
  name?: string;
  extras?: { toonspectrum_tintable?: boolean };
}

describe("관자놀이에 꽂는 머리핀", () => {
  const { assets } = JSON.parse(readFileSync(new URL(
    "../../../../public/assets/3d/hair-accessory-manifest.json", import.meta.url,
  ), "utf8")) as { assets: { id: string; tintableMaterial: string }[] };

  it("배포 목록과 작업실의 핀 세 종류가 중복 없이 일치한다", () => {
    const ids = ["petalHairClip", "lunarHairClip", "ribbonHairClip"];
    expect(STUDIO_VRM_HAIR_CLIPS.map(clip => clip.id)).toEqual(ids);
    expect(assets.map(clip => clip.id)).toEqual(ids);
  });

  it.each(STUDIO_VRM_HAIR_CLIPS)("$label 좌우 착용 앵커와 기본색을 설정한다", ({ id, assetUrl, label, defaultColor }) => {
    const definition = propDefById(id);
    expect(definition).toMatchObject({
      label, category: "head", defaultBone: "head", defaultColor,
      geometrySource: { kind: "gltf", url: assetUrl },
      anchors: [
        { id: "surface", role: "surface", position: [0, 0, 0] },
        { id: "right-temple", role: "surface", position: [0, 0, 0] },
      ], fit: { reference: "head" },
    });
    expect(isAiGeneratedVrmPropId(id)).toBe(true);
    expect(paintedVrmPropRevisionId(id)).toBe(id);
    expect(createPropInstance(id)).toMatchObject({ bone: "head", color: defaultColor, rig: { mode: "auto", anchorId: "surface" } });
  });

  it("기존 머리핀의 원본과 채색형을 유지한다", () => {
    expect(propDefById("hairpin")?.geometrySource.kind).toBe("procedural");
    expect(isAiGeneratedVrmPropId("hairpin")).toBe(false);
    expect(propDefById("hairpin_painted_v1")?.defaultColor).toBeNull();
    expect(propDefById("binyeo")?.defaultColor).toBeNull();
  });

  it.each(STUDIO_VRM_HAIR_CLIPS)("$label 원본 해시와 썸네일, 채색 전용 재질을 검증한다", ({
    id, label, assetUrl, thumbnailUrl, sha256: expectedHash, defaultColor,
  }) => {
    const bytes = readFileSync(new URL(`../../../../public${assetUrl}`, import.meta.url));
    expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
    expect(bytes.readUInt32LE(4)).toBe(2);
    expect(bytes.readUInt32LE(8)).toBe(bytes.length);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    expect(sha256).toBe(expectedHash);
    expect(studioVrmPropAssetRequestUrl(assetUrl)).toBe(`${assetUrl}?v=${sha256}`);
    const json = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12))) as {
      materials: ClipMaterial[];
      meshes: { primitives: { material: number }[] }[];
    };
    const used = new Set(json.meshes.flatMap(({ primitives }) => primitives.map(({ material }) => material)));
    const materials = [...used].map((index) => json.materials[index]!);
    expect(materials.some((material) => material.extras?.toonspectrum_tintable === true)).toBe(true);
    expect(materials.some((material) => material.extras?.toonspectrum_tintable !== true)).toBe(true);
    const tintableMaterial = {
      petalHairClip: "Camellia Petals", lunarHairClip: "Midnight Enamel", ribbonHairClip: "Grosgrain Fabric",
    }[id];
    expect(materials.filter(material => material.extras?.toonspectrum_tintable).map(material => material.name))
      .toEqual([tintableMaterial]);
    const preview = readFileSync(new URL(`../../../../public${thumbnailUrl}`, import.meta.url));
    expect(preview.toString("ascii", 0, 4)).toBe("RIFF");
    expect(preview.toString("ascii", 8, 12)).toBe("WEBP");
    expect(assets.find(entry => entry.id === id)).toMatchObject({
      id, label, defaultColor, sha256, bytes: bytes.length, tintableMaterial, contactAnchor: [0, 0, 0],
      file: assetUrl.split("/").pop(), thumbnail: thumbnailUrl.split("/").pop(),
      thumbnailSha256: createHash("sha256").update(preview).digest("hex"),
    });
  });
});
