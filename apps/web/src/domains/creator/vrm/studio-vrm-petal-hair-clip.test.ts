import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { studioVrmPropAssetRequestUrl } from "./studio-vrm-prop-asset-runtime";
import { isAiGeneratedVrmPropId, paintedVrmPropRevisionId, PETAL_HAIR_CLIP_PREVIEW_URL, PETAL_HAIR_CLIP_URL } from "./studio-vrm-prop-assets";
import { createPropInstance, propDefById } from "./studio-vrm-props";

interface ClipMaterial {
  name?: string;
  extras?: { toonspectrum_tintable?: boolean };
}

describe("동백 머리핀", () => {
  it("새 소품 ID와 착용 앵커를 등록하고 기존 머리핀은 고유한 원본·채색형을 유지한다", () => {
    const definition = propDefById("petalHairClip");
    expect(definition).toMatchObject({
      label: "동백 머리핀", category: "head", defaultBone: "head", defaultColor: "#d74658",
      geometrySource: { kind: "gltf", url: PETAL_HAIR_CLIP_URL },
      anchors: [
        { id: "surface", role: "surface", position: [0, 0, 0] },
        { id: "right-temple", role: "surface", position: [0, 0, 0] },
      ], fit: { reference: "head" },
    });
    expect(isAiGeneratedVrmPropId("petalHairClip")).toBe(true);
    expect(paintedVrmPropRevisionId("petalHairClip")).toBe("petalHairClip");
    expect(createPropInstance("petalHairClip")).toMatchObject({ bone: "head", color: "#d74658", rig: { mode: "auto", anchorId: "surface" } });
    expect(propDefById("hairpin")?.geometrySource.kind).toBe("procedural");
    expect(isAiGeneratedVrmPropId("hairpin")).toBe(false);
    expect(propDefById("hairpin_painted_v1")?.defaultColor).toBeNull();
    expect(propDefById("binyeo")?.defaultColor).toBeNull();
  });

  it("배포 GLB 바이트의 해시를 요청에 사용하고 꽃잎 재질만 채색 대상으로 내보낸다", () => {
    const bytes = readFileSync(new URL(`../../../../public${PETAL_HAIR_CLIP_URL}`, import.meta.url));
    expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
    expect(bytes.readUInt32LE(4)).toBe(2);
    expect(bytes.readUInt32LE(8)).toBe(bytes.length);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    expect(studioVrmPropAssetRequestUrl(PETAL_HAIR_CLIP_URL)).toBe(`${PETAL_HAIR_CLIP_URL}?v=${sha256}`);
    const json = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12))) as {
      materials: ClipMaterial[];
      meshes: { primitives: { material: number }[] }[];
    };
    const used = new Set(json.meshes.flatMap(({ primitives }) => primitives.map(({ material }) => material)));
    const materials = [...used].map((index) => json.materials[index]!);
    expect(materials.some((material) => material.extras?.toonspectrum_tintable === true)).toBe(true);
    expect(materials.some((material) => material.extras?.toonspectrum_tintable !== true)).toBe(true);
    for (const material of materials) {
      expect(material.extras?.toonspectrum_tintable === true, material.name).toBe(/petal/iu.test(material.name ?? ""));
    }
    const preview = readFileSync(new URL(`../../../../public${PETAL_HAIR_CLIP_PREVIEW_URL}`, import.meta.url));
    expect(preview.toString("ascii", 0, 4)).toBe("RIFF");
    expect(preview.toString("ascii", 8, 12)).toBe("WEBP");
  });
});
