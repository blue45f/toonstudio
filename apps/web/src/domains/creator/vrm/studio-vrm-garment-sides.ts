import { studioVrmHeroFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";

import type { BackSide, DoubleSide, Material, Mesh, Object3D } from "three";

const BACK: typeof BackSide = 1;
const BOTH: typeof DoubleSide = 2;
/** 앱의 카메라로 3.4m 앞에서 볼 때 7mm쯤이다. 외곽선 굵기(2mm)보다 크고 치맛단과 다리 사이보다 작다. */
const SKIRT_OUTLINE_PUSH = 1000;

function isMesh(object: Object3D): object is Mesh {
  return "isMesh" in object && object.isMesh === true;
}

function isOutline(material: Material): boolean {
  return "isOutline" in material && material.isOutline === true;
}

// 소매 안의 셔츠와 피부가 시선에 거의 평행할 때 MSAA의 일부 표본에서만
// 겉옷 앞으로 나온다. 깊이 경사에 비례해 안쪽 면을 뒤로 밀고 운동화는 외곽선만 보정한다.
const LINING_SLOPE = 0.75;
const SNEAKER_OUTLINE_SLOPE = 1.5;

function prepareUniformDepth(root: Object3D) {
  const slopes = new Map<Material, number>();
  root.traverse(object => {
    if (!isMesh(object)) return;
    const lining = object.name === "TS_Body" || object.name === "TS_HeroGar_dress-shirt_main";
    const shoe = object.name === "TS_HeroGar_sneakers_main" || object.name === "TS_HeroGar_sneakers_sole";
    for (const material of [object.material].flat()) {
      const slope = lining ? LINING_SLOPE : shoe && isOutline(material) ? SNEAKER_OUTLINE_SLOPE : 0;
      slopes.set(material, slopes.has(material) ? 0 : slope);
    }
  });
  // 장식·끈은 코트와 재질을 공유한다. 재사용 중인 재질과 기존 깊이 설정은 건드리지 않는다.
  for (const [material, slope] of slopes) {
    if (!slope || material.polygonOffset || material.polygonOffsetFactor || material.polygonOffsetUnits) continue;
    material.polygonOffset = true;
    material.polygonOffsetFactor = slope;
  }
}

/**
 * 직접 만든 캐릭터의 옷은 두께 3mm 안팎의 닫힌 껍질인데 바깥을 보는 면만 그렸다. 다리를 들어 천이 접히면 안쪽 면이 비고,
 * 그 자리에 부푼 외곽선 껍질이 검은 덩어리로 드러난다. 천을 양면으로 그려 메운다.
 * 치마는 접힌 모서리마다 외곽선이 겹쳐 뭉치므로, 외곽선을 천보다 조금 뒤로 물린다.
 */
export function prepareStudioVrmGarmentSides(root: Object3D, source: StudioVrmPortraitSource): void {
  const file = studioVrmHeroFile(source);
  if (!file) return;
  if (file === "academy-male.vrm" || file === "rofan-duke.vrm") prepareUniformDepth(root);
  root.traverse((object) => {
    if (!isMesh(object) || !object.name.startsWith("TS_HeroGar_")) return;
    const skirt = object.name.includes("skirt");
    for (const material of [object.material].flat()) {
      if (!isOutline(material)) {
        material.side = BOTH;
        // 그림자는 한쪽 면만 그릴 때처럼 뒷면으로 찍어, 천에 얼룩이 지지 않게 한다.
        material.shadowSide = BACK;
      } else if (skirt) {
        material.polygonOffset = true;
        material.polygonOffsetUnits = SKIRT_OUTLINE_PUSH;
      }
    }
  });
}
