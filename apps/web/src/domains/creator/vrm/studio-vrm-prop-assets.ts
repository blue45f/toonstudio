/**
 * VRM 소품 GLB 에셋 매핑과 지오메트리 소스 판정.
 *
 * Blender로 제작해 public 번들에 포함한 소품의 안정적인 직렬화 ID → GLB 경로 매핑을
 * 들고, 소품 ID가 GLB 에셋을 가지면 gltf 소스를, 아니면 절차형 소스를 돌려준다.
 * 채색 텍스처 소품 팩(assets/3d/meshy-painted-v1, 출처·권리는 같은 폴더의
 * painted-prop-manifest.json)은 원본 ID의 지오메트리를 바꾸지 않고 새 개정 ID로만 내놓는다.
 * (2026-10-03 파일 크기 래칫 해소로 studio-vrm-props에서 추출 — 동작 변경 없음.)
 */

import type { OriginalVrmPropId, PropDef, PropGeometrySource, PropGltfAssetUrl } from "./studio-vrm-props";

/** Blender로 제작해 public 번들에 포함한 소품의 안정적인 직렬화 ID → GLB 경로 매핑. */
export const BLENDER_PROP_GLTF_URLS = Object.freeze({
  mic: "/assets/3d/atelier_microphone.glb",
  beret: "/assets/3d/atelier_beret.glb",
  sunglasses: "/assets/3d/atelier_sunglasses.glb",
  headphones: "/assets/3d/atelier_headphones.glb",
  ribbon: "/assets/3d/atelier_ribbon.glb",
  beanie: "/assets/3d/atelier_beanie.glb",
  camera: "/assets/3d/atelier_camera.glb",
  medicalBag: "/assets/3d/atelier_medical_bag.glb",
  shoulderbag: "/assets/3d/atelier_shoulder_bag.glb",
  // Recommended-row stable IDs. Existing documents keep their IDs and rig profiles while the
  // renderer upgrades only their geometry source. The legacy blender phone ID below remains
  // resolvable and deliberately shares the same decoded GLB cache entry.
  smartphone: "/assets/3d/modern_smartphone_prop.glb",
  mug: "/assets/3d/everyday_mug.glb",
  book: "/assets/3d/everyday_book.glb",
  cap: "/assets/3d/everyday_cap.glb",
  glasses: "/assets/3d/everyday_glasses.glb",
  backpack: "/assets/3d/everyday_backpack.glb",
  stethoscope: "/assets/3d/medical_stethoscope.glb",
  blender_cyber_katana: "/assets/3d/cyber_katana.glb",
  blender_magic_staff: "/assets/3d/magic_staff_crystal.glb",
  blender_scifi_drone: "/assets/3d/scifi_drone_bot.glb",
  blender_neon_bench: "/assets/3d/neom_bench_prop.glb",
  blender_cyber_visor: "/assets/3d/cyber_helmet_visor.glb",
  blender_holo_tablet: "/assets/3d/hologram_tablet.glb",
  blender_rune_shield: "/assets/3d/ancient_rune_shield.glb",
  blender_arcade_cabinet: "/assets/3d/arcade_game_cabinet.glb",
  blender_medieval_greatsword: "/assets/3d/medieval_greatsword.glb",
  blender_cyber_hoverbike: "/assets/3d/cyberpunk_hoverbike.glb",
  blender_magic_chest: "/assets/3d/fantasy_magic_chest.glb",
  blender_modern_smartphone: "/assets/3d/modern_smartphone_prop.glb",
  blender_cyber_sniper_rifle: "/assets/3d/cyber_sniper_rifle.glb",
  blender_magic_wand_staff: "/assets/3d/fantasy_magic_wand_staff.glb",
  blender_steampunk_airship: "/assets/3d/steampunk_airship.glb",
  blender_cyberpunk_motorcycle: "/assets/3d/cyberpunk_motorcycle.glb",
  blender_scifi_laser_gun: "/assets/3d/scifi_laser_gun.glb",
  blender_magic_grimoire: "/assets/3d/magic_grimoire.glb",
  blender_cyber_glasses: "/assets/3d/cyber_glasses.glb",
  blender_medieval_shield: "/assets/3d/medieval_shield.glb",
  blender_street_lamp: "/assets/3d/street_lamp.glb",
  blender_vending_machine: "/assets/3d/vending_machine.glb",
  blender_royal_throne: "/assets/3d/royal_throne.glb",
  blender_crystal_orb: "/assets/3d/crystal_orb.glb",
  blender_tactical_helmet: "/assets/3d/tactical_helmet.glb",
  blender_school_desk: "/assets/3d/school_desk.glb",
  blender_adaptive_power_wheelchair: "/assets/3d/adaptive_power_wheelchair.glb",
  blender_ramen_bowl: "/assets/3d/ramen_bowl.glb",
  blender_ice_cream_cone: "/assets/3d/ice_cream_cone.glb",
  blender_bubble_tea: "/assets/3d/bubble_tea.glb",
  blender_paper_lantern: "/assets/3d/paper_lantern.glb",
  blender_potted_monstera: "/assets/3d/potted_monstera.glb",
  blender_bonsai_tree: "/assets/3d/bonsai_tree.glb",
  blender_street_food_cart: "/assets/3d/street_food_cart.glb",
  blender_traffic_light: "/assets/3d/traffic_light.glb",
  blender_mailbox: "/assets/3d/mailbox.glb",
  blender_grandfather_clock: "/assets/3d/grandfather_clock.glb",
  blender_fireplace: "/assets/3d/fireplace.glb",
  blender_bathtub: "/assets/3d/bathtub.glb",
  blender_kitchen_stove: "/assets/3d/kitchen_stove.glb",
  blender_campfire: "/assets/3d/campfire.glb",
  blender_wishing_well: "/assets/3d/wishing_well.glb",
  blender_robot_pet: "/assets/3d/robot_pet.glb",
  blender_mech_turret: "/assets/3d/mech_turret.glb",
  blender_fox_mask: "/assets/3d/fox_mask.glb",
  blender_wizard_hat: "/assets/3d/wizard_hat.glb",
  blender_tea_set: "/assets/3d/tea_set.glb",
  blender_hanging_sign: "/assets/3d/hanging_sign.glb",
} as const satisfies Readonly<Record<string, PropGltfAssetUrl>>);

/**
 * 채색 텍스처 소품 팩: 원본 소품 ID → 채색 개정 GLB 경로. 원본의 앵커·그립 기준(+Y 위, +Z 앞, 미터)에
 * 맞춘 완성 텍스처 모델이라 색상으로 틴트하지 않는다(toonspectrum_tintable: false). 절차형 원본과
 * 형상·크기·원점이 달라, 저장된 문서의 원본 ID는 절차형 정의를 그대로 쓰고 새로 고를 때만
 * `<원본 ID>_painted_v1` 개정 ID를 기록한다.
 */
export const PAINTED_PROP_GLTF_URLS = Object.freeze({
  sword: "/assets/3d/meshy-painted-v1/painted_longsword.glb",
  staff: "/assets/3d/meshy-painted-v1/painted_wizard_staff.glb",
  fan: "/assets/3d/meshy-painted-v1/painted_folding_fan.glb",
  bouquet: "/assets/3d/meshy-painted-v1/painted_rose_bouquet.glb",
  flute: "/assets/3d/meshy-painted-v1/painted_flute.glb",
  wand: "/assets/3d/meshy-painted-v1/painted_star_wand.glb",
  laptop: "/assets/3d/meshy-painted-v1/painted_laptop.glb",
  shield: "/assets/3d/meshy-painted-v1/painted_round_shield.glb",
  torch: "/assets/3d/meshy-painted-v1/painted_torch.glb",
  plate: "/assets/3d/meshy-painted-v1/painted_dinner_plate.glb",
  gun: "/assets/3d/meshy-painted-v1/painted_pistol.glb",
  crown: "/assets/3d/meshy-painted-v1/painted_crown.glb",
  surgicalCap: "/assets/3d/meshy-painted-v1/painted_surgical_cap.glb",
  faceMask: "/assets/3d/meshy-painted-v1/painted_face_mask.glb",
  flowerCrown: "/assets/3d/meshy-painted-v1/painted_flower_crown.glb",
  catEars: "/assets/3d/meshy-painted-v1/painted_cat_ear_headband.glb",
  elfEars: "/assets/3d/meshy-painted-v1/painted_elf_ears.glb",
  horns: "/assets/3d/meshy-painted-v1/painted_crescent_horns.glb",
  eyepatch: "/assets/3d/meshy-painted-v1/painted_eyepatch.glb",
  earmuffs: "/assets/3d/meshy-painted-v1/painted_earmuffs.glb",
  hairpin: "/assets/3d/meshy-painted-v1/painted_flower_hairpin.glb",
  goggles: "/assets/3d/meshy-painted-v1/painted_goggles.glb",
  wings: "/assets/3d/meshy-painted-v1/painted_feather_wings.glb",
  backwing: "/assets/3d/meshy-painted-v1/painted_membrane_wings.glb",
  guitar: "/assets/3d/meshy-painted-v1/painted_acoustic_guitar.glb",
  quiver: "/assets/3d/meshy-painted-v1/painted_arrow_quiver.glb",
} as const satisfies Readonly<Partial<Record<OriginalVrmPropId, PropGltfAssetUrl>>>);

/** Meshy로 제작한 동백 머리핀. 꽃잎 재질만 개별 인스턴스에서 채색한다. */
export const PETAL_HAIR_CLIP_URL = "/assets/3d/petal_hair_clip.glb" satisfies PropGltfAssetUrl;

export const PETAL_HAIR_CLIP_PREVIEW_URL = "/assets/3d/petal_hair_clip.webp";

const TRIPO_PROP_GLTF_URLS: Readonly<Record<string, PropGltfAssetUrl>> = Object.freeze({
  gat: "/assets/3d/tripo_gat.glb",
  binyeo: "/assets/3d/tripo_binyeo.glb",
  tiara: "/assets/3d/tripo_tiara.glb",
  strawHat: "/assets/3d/tripo_straw_hat.glb",
  gradCap: "/assets/3d/tripo_grad_cap.glb",
  bunnyEars: "/assets/3d/tripo_bunny_ear_headband.glb",
  rose: "/assets/3d/tripo_long_stem_rose.glb",
  giftBox: "/assets/3d/tripo_gift_box.glb",
  briefcase: "/assets/3d/tripo_briefcase.glb",
  shoppingBag: "/assets/3d/tripo_shopping_bag.glb",
  archeryBow: "/assets/3d/tripo_recurve_bow.glb",
  teddyBear: "/assets/3d/tripo_teddy_bear.glb",
});

type PaintedPropOriginalId = keyof typeof PAINTED_PROP_GLTF_URLS;
export type PaintedPropRevisionId = `${PaintedPropOriginalId}_painted_v1`;

const PAINTED_REVISION_SUFFIX = "_painted_v1";

/** 원본 힌트가 색상 변경을 안내하는 소품만 채색 개정에 맞는 문구로 바꾼다. */
const PAINTED_REVISION_HINTS: Readonly<Partial<Record<PaintedPropOriginalId, string>>> = Object.freeze({
  bouquet: "고백·축하 컷. 포장 아래를 쥐고 다른 손으로 받쳐 들 수 있어요.",
  crown: "공주·왕자 컷. 보석 장식 왕관을 머리 위에 얹어요.",
});

function isPaintedPropOriginalId(id: string): id is PaintedPropOriginalId {
  return Object.prototype.hasOwnProperty.call(PAINTED_PROP_GLTF_URLS, id);
}

/**
 * 채색 개정 ID면 원본 소품 ID를, 그 밖의 ID는 받은 그대로 돌려준다. 채색 개정은 원본의 저작 프로필을
 * 물려받으므로 머리 표면 안착점·크라운 눌림처럼 소품 ID로 찾는 표와, 항목을 원본 ID로 저장하는
 * 셰이퍼 카탈로그의 대조는 이 값으로 한다.
 */
export function paintedVrmPropOriginalId(id: string): string {
  if (!id.endsWith(PAINTED_REVISION_SUFFIX)) return id;
  const originalId = id.slice(0, -PAINTED_REVISION_SUFFIX.length);
  return isPaintedPropOriginalId(originalId) ? originalId : id;
}

/** 원본 소품 ID에 채색 개정이 있으면 새로 고를 때 기록할 개정 ID를, 없으면 받은 그대로 돌려준다. */
export function paintedVrmPropRevisionId(id: string): string {
  return isPaintedPropOriginalId(id) ? `${id}${PAINTED_REVISION_SUFFIX}` : id;
}

/**
 * 생성 AI로 만든 에셋을 쓰는 소품 ID인지 알려 준다. 채색 팩은 26종 모두 Meshy AI 산출물이다(팩 폴더
 * painted-prop-manifest.json의 `rights.aiGenerated`). Tripo 소품 12종도 별도 팩에서 같은 표시를 쓴다. 권리·출처를 요약하는 화면이 "AI 생성"으로 알리는 근거다.
 */
export function isAiGeneratedVrmPropId(id: string): boolean {
  return id === "petalHairClip" || paintedVrmPropOriginalId(id) !== id || Object.hasOwn(TRIPO_PROP_GLTF_URLS, id);
}

/** 원본 정의의 부착 본·앵커·그립·맞춤 프로필을 물려받는 채색 개정 정의. 채색 개정이 없으면 undefined. */
export function paintedPropRevision(def: PropDef): PropDef | undefined {
  if (!isPaintedPropOriginalId(def.id)) return undefined;
  return {
    ...def,
    id: `${def.id}${PAINTED_REVISION_SUFFIX}`,
    label: `${def.label} · 채색형`,
    defaultColor: null,
    hint: PAINTED_REVISION_HINTS[def.id] ?? def.hint,
    geometrySource: Object.freeze({ kind: "gltf" as const, url: PAINTED_PROP_GLTF_URLS[def.id] }),
  };
}

const PROCEDURAL_PROP_GEOMETRY_SOURCE = Object.freeze({ kind: "procedural" } as const);

export function geometrySourceForPropId(id: string): PropGeometrySource {
  if (id === "petalHairClip") return Object.freeze({ kind: "gltf" as const, url: PETAL_HAIR_CLIP_URL });
  const url = (BLENDER_PROP_GLTF_URLS as Readonly<Record<string, PropGltfAssetUrl>>)[id] ?? TRIPO_PROP_GLTF_URLS[id];
  return url ? Object.freeze({ kind: "gltf" as const, url }) : PROCEDURAL_PROP_GEOMETRY_SOURCE;
}
