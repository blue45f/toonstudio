import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { BackSide, DoubleSide, FrontSide, Group, Mesh, MeshBasicMaterial } from "three";
import { expect, it } from "vitest";

import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { identifyStudioVrmAttachment } from "./studio-vrm-portrait-source";

const studio = [
  "academy-female", "academy-female-blazer", "academy-male", "action-hunter", "chibi-mascot",
  "rofan-duke", "rofan-empress", "romance-female", "romance-male",
].map(name => `toonstudio-hero-v1/${name}.vrm`);
const bundled = ["sample.vrm", "Sendagaya_Shibu.vrm", "Sendagaya_Shino.vrm", "Darkness_Shibu.vrm", "Vivi.vrm", "Victoria_Rubin.vrm"];

// 사용자가 같은 메시 이름을 쓰고 장식과 옷이 재질 하나를 공유하는 원고.
function costume() {
  const root = new Group();
  const cloth = new MeshBasicMaterial();
  const outline = Object.assign(new MeshBasicMaterial({ side: BackSide }), { isOutline: true });
  const skirt = new Mesh(undefined, [cloth, outline]);
  skirt.name = "TS_HeroGar_pleated-skirt_main";
  const badge = new Mesh(undefined, cloth);
  root.add(skirt, badge);
  return { root, cloth, outline, badge };
}

it.each([...studio, ...bundled])("첨부한 %s는 원본만 인식하고, 한 바이트를 바꾸면 보정하지 않는다", async file => {
  const bytes = Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}`));
  const contentHash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  expect(await identifyStudioVrmAttachment(bytes.buffer)).toBe(contentHash);
  for (const source of [{ bundledUrl: `/vrm/${file}` }, { contentHash }]) {
    const { root, cloth, outline } = costume();
    prepareStudioVrmPortraitSurface(root, source);
    const madeHere = studio.includes(file);
    expect(cloth.side).toBe(madeHere ? DoubleSide : FrontSide);
    expect(cloth.shadowSide).toBe(madeHere ? BackSide : null);
    expect(outline.polygonOffset).toBe(madeHere);
  }

  bytes[bytes.length - 1] ^= 1;
  expect(await identifyStudioVrmAttachment(bytes.buffer)).toBeUndefined();
  const modified = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const { root, badge, outline } = costume();
  prepareStudioVrmPortraitSurface(root, { contentHash: modified });
  expect(badge.material.side).toBe(FrontSide);
  expect(badge.material.shadowSide).toBeNull();
  expect(outline.polygonOffset).toBe(false);
});

it("같은 이름의 외부 모델과 미등록 첨부는 옷·장식이 공유하는 재질과 외곽선을 바꾸지 않는다", () => {
  const { root, cloth, badge, outline } = costume();
  for (const bundledUrl of [
    "blob:custom", "https://example.org/vrm/toonstudio-hero-v1/academy-male.vrm",
    "/vrm/toonstudio-hero-v1/custom.vrm", "/vrm/toonstudio-hero-v1/academy-male.vrm?copy",
  ]) prepareStudioVrmPortraitSurface(root, { bundledUrl });
  expect(badge.material).toBe(cloth);
  expect(cloth.side).toBe(FrontSide);
  expect(cloth.shadowSide).toBeNull();
  expect(outline.polygonOffset).toBe(false);
  expect(outline.polygonOffsetUnits).toBe(0);
});
