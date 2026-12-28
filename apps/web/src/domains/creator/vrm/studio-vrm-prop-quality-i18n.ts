/**
 * 품질 개선 대기 소품의 안내 문구 ko/en 사전. 사유의 한국어 정본은 `STUDIO_VRM_PROP_VISUAL_QUARANTINE`이다.
 */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";
import { STUDIO_VRM_PROP_VISUAL_QUARANTINE, studioVrmPropQualityNotice } from "./studio-vrm-prop-quality-policy";

const { useText: useNoticeText } = defineStudioVrmTexts("studio.vrmPropQuality.", {
  notice: "품질 개선 대기 소품이에요. 기존 장면의 부착과 편집은 유지되지만 새로 추가할 수 없어요. {reason}",
}, {
  notice: "This prop is waiting for a quality update. You can still edit it where it is already attached, but you can’t add a new one. {reason}",
});

const REASONS_EN: Readonly<Record<string, string>> = {
  blender_potted_monstera: "The monstera leaves float away from the ends of their stems.",
  blender_ramen_bowl: "The red rim stands upright across the opening of the ramen bowl.",
  crown: "Made of cylinders and cones, without a proper rim or band",
  surgicalCap: "A plain half-sphere without seams or edging",
  faceMask: "A thick flat plate that doesn’t follow the face or show folds",
  flowerCrown: "Uses floating spheres instead of petals, detached from the band",
  catEars: "Plain cones without an inner ear shape",
  elfEars: "Cone pieces without an ear shape or a join to the head",
  horns: "Angular cones without a curve or base",
  eyepatch: "Made of a bar and a box that don’t follow the eye area",
  earmuffs: "Made of spheres and a thick tube, without cushions or ear cups",
  hairpin: "Only a sphere and a bar, without a pin",
  goggles: "Polygon rings without lens housings or a face seal",
  shoulderbag: "The strap and shoulder contact sink into the body, so the fit needs another review",
  cape: "A flat rectangle without shoulder shaping or drape",
  wings: "Two rounded pieces without feathers or a wing outline",
  scarf: "A thick ring and rectangular bars without fabric folds",
  holster: "Made of boxes and bars, without straps or a pocket",
  belt: "A thick tube instead of a flat belt",
  backwing: "Two rounded pieces without joints or a wing structure",
  gloves: "A single sphere without fingers or a palm",
  guitar: "Made of boxes and bars, without curves, strings, or a neck",
  quiver: "An angular cylinder and bars without an opening or leather detail",
  apron: "A flat plate and bars without body shaping or neck straps",
  tail: "Separate cylinders and spheres instead of one continuous curve",
  sword: "An early bar-shaped sword without a blade profile or grip detail",
  staff: "Only a bar and a sphere, without any sculpted detail",
  fan: "A flat half-circle without ribs or folds",
  bouquet: "Uses spheres instead of petals, in a cone-shaped wrap",
  umbrella: "In Alicia’s default idle pose, the umbrella points sideways and the supporting hand is away from the shaft",
  flute: "An early bar-shaped instrument without keys or a tube",
  wand: "A bar, sphere, and cone without sculpted detail",
  laptop: "An early flat laptop without a keyboard, hinge, or input surface",
  shield: "The shield face and decorative ring don’t line up in direction or outline",
  torch: "A single cone instead of a flame",
  plate: "The plate surface and rim ring sit at right angles to each other",
  gun: "An early stand-in with an outline made only of boxes and cylinders",
};

const { useText: useReasonText } = defineStudioVrmTexts(
  "studio.vrmPropQualityReason.",
  STUDIO_VRM_PROP_VISUAL_QUARANTINE,
  REASONS_EN,
);

/** 새로 추가할 수 없는 소품이면 그 이유까지 적은 안내, 아니면 null. */
export function useStudioVrmPropQualityNotice(propId: string): string | null {
  const text = useNoticeText();
  const reasonText = useReasonText();
  return studioVrmPropQualityNotice(propId) === null ? null : text("notice", { reason: reasonText(propId) });
}
