/**
 * 2D 스튜디오 웹툰 직군 캐릭터 프리셋(14종) 및 동적 포즈 기구학(요가·체조·댄스·하이파이브) 테이블.
 *
 * - OKLCH 토큰만 사용하며 보라 계열(hue 270~320°)과 raw #hex/rgb/hsl 리터럴을 배제한다.
 * - SVG 아바타(Office2dAvatarSvg)와 Canvas2D 렌더러(drawOffice2dAvatarSprite)가 동일한 좌표를 공유한다.
 */
import type {
  Office2dAvatarExpressionId,
  Office2dAvatarLook,
  Office2dAvatarPoseId,
} from "./office2d-avatar-sprite-system";

export type Office2dBaseCrewRole =
  | "artist"
  | "writer"
  | "colorist"
  | "bgartist"
  | "letterer"
  | "modeler"
  | "pd"
  | "editor";

export interface Office2dStudioCharacterPreset {
  readonly id: string;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly roleKo: string;
  readonly roleEn: string;
  readonly stageFocusKo: string;
  readonly baseCharacter: Office2dBaseCrewRole;
  readonly look: Office2dAvatarLook;
  readonly defaultPose: Office2dAvatarPoseId;
  readonly defaultExpression: Office2dAvatarExpressionId;
  readonly auraOklch: string;
}

export const OFFICE2D_STUDIO_CHARACTER_PRESETS: readonly Office2dStudioCharacterPreset[] = Object.freeze([
  {
    id: "lead-artist",
    nameKo: "서하",
    nameEn: "Seoha",
    roleKo: "메인 원화가",
    roleEn: "Lead Illustrator",
    stageFocusKo: "선화·캐릭터 작화",
    baseCharacter: "artist",
    look: { skinToneId: "warm-porcelain", hairstyleId: "high-ponytail", outfitId: "atelier-apron", accessoryId: "stylus-ear" },
    defaultPose: "draw-at-tablet",
    defaultExpression: "deep-focus",
    auraOklch: "oklch(0.62 0.14 215)",
  },
  {
    id: "line-assistant",
    nameKo: "하진",
    nameEn: "Hajin",
    roleKo: "선화 어시스턴트",
    roleEn: "Line Assistant",
    stageFocusKo: "펜터치·동세 보정",
    baseCharacter: "artist",
    look: { skinToneId: "sunlit-ivory", hairstyleId: "wolf-cut", outfitId: "cozy-hoodie", accessoryId: "tablet-glove" },
    defaultPose: "draw-at-tablet",
    defaultExpression: "cheer-fire",
    auraOklch: "oklch(0.64 0.14 168)",
  },
  {
    id: "bg3d-artist",
    nameKo: "테오",
    nameEn: "Theo",
    roleKo: "3D 배경 아티스트",
    roleEn: "3D Background Artist",
    stageFocusKo: "3D 투시·건축 컷",
    baseCharacter: "modeler",
    look: { skinToneId: "honey-apricot", hairstyleId: "textured-quiff", outfitId: "tech-windbreaker", accessoryId: "round-glasses" },
    defaultPose: "focus-dnd-headphones",
    defaultExpression: "amazed",
    auraOklch: "oklch(0.62 0.13 200)",
  },
  {
    id: "color-director",
    nameKo: "루카",
    nameEn: "Luca",
    roleKo: "색지정 디렉터",
    roleEn: "Color Director",
    stageFocusKo: "밑색·명암·분위기 보정",
    baseCharacter: "colorist",
    look: { skinToneId: "warm-porcelain", hairstyleId: "layered-hush", outfitId: "painter-smock", accessoryId: "artist-beret" },
    defaultPose: "high-five-wave",
    defaultExpression: "sparkle-joy",
    auraOklch: "oklch(0.66 0.14 38)",
  },
  {
    id: "lettering-master",
    nameKo: "다솜",
    nameEn: "Dasom",
    roleKo: "식자 마스터",
    roleEn: "Lettering Master",
    stageFocusKo: "말풍선·의성어 타이포",
    baseCharacter: "letterer",
    look: { skinToneId: "sunlit-ivory", hairstyleId: "twin-tails", outfitId: "studio-cardigan", accessoryId: "cat-ear-band" },
    defaultPose: "dance-groove",
    defaultExpression: "wink-playful",
    auraOklch: "oklch(0.66 0.15 24)",
  },
  {
    id: "storyboard-director",
    nameKo: "도윤",
    nameEn: "Doyun",
    roleKo: "콘티 감독",
    roleEn: "Storyboard Director",
    stageFocusKo: "컷 연출·동선 설계",
    baseCharacter: "writer",
    look: { skinToneId: "toasted-almond", hairstyleId: "short-crop", outfitId: "turtleneck-vest", accessoryId: "round-glasses" },
    defaultPose: "sip-coffee",
    defaultExpression: "idea-lightbulb",
    auraOklch: "oklch(0.64 0.12 145)",
  },
  {
    id: "motion-animator",
    nameKo: "리나",
    nameEn: "Rina",
    roleKo: "모션 애니메이터",
    roleEn: "Motion Animator",
    stageFocusKo: "쇼츠·액션 키프레임",
    baseCharacter: "artist",
    look: { skinToneId: "honey-apricot", hairstyleId: "messy-bun", outfitId: "deadline-tracksuit", accessoryId: "studio-headphones" },
    defaultPose: "gymnastics-jump",
    defaultExpression: "sparkle-joy",
    auraOklch: "oklch(0.68 0.15 72)",
  },
  {
    id: "chief-editor-pd",
    nameKo: "민재",
    nameEn: "Minjae",
    roleKo: "편집 PD",
    roleEn: "Chief Editor PD",
    stageFocusKo: "완고 합평·마감 총괄",
    baseCharacter: "editor",
    look: { skinToneId: "toasted-almond", hairstyleId: "side-part-wave", outfitId: "pd-blazer", accessoryId: "press-badge" },
    defaultPose: "cheer-finish",
    defaultExpression: "thanks",
    auraOklch: "oklch(0.56 0.11 160)",
  },
  {
    id: "story-architect",
    nameKo: "하나",
    nameEn: "Hana",
    roleKo: "스토리 작가",
    roleEn: "Story Architect",
    stageFocusKo: "시나리오·세계관 구축",
    baseCharacter: "pd",
    look: { skinToneId: "warm-porcelain", hairstyleId: "long-straight", outfitId: "cable-knit", accessoryId: "warm-scarf" },
    defaultPose: "stretch-break",
    defaultExpression: "smile",
    auraOklch: "oklch(0.66 0.11 85)",
  },
  {
    id: "bg-painter",
    nameKo: "아마라",
    nameEn: "Amara",
    roleKo: "배경 원화가",
    roleEn: "Background Painter",
    stageFocusKo: "원경·채광 리터칭",
    baseCharacter: "bgartist",
    look: { skinToneId: "bronze-amber", hairstyleId: "soft-curls", outfitId: "linen-jacket", accessoryId: "artist-beret" },
    defaultPose: "yoga-warrior",
    defaultExpression: "meditate-calm",
    auraOklch: "oklch(0.62 0.12 152)",
  },
  {
    id: "sound-director",
    nameKo: "유나",
    nameEn: "Yuna",
    roleKo: "사운드 디자이너",
    roleEn: "Sound & Foley Director",
    stageFocusKo: "효과음·공간 앰비언스",
    baseCharacter: "letterer",
    look: { skinToneId: "sunlit-ivory", hairstyleId: "bob-classic", outfitId: "oversized-shirt", accessoryId: "studio-headphones" },
    defaultPose: "dance-groove",
    defaultExpression: "wink-playful",
    auraOklch: "oklch(0.64 0.14 190)",
  },
  {
    id: "fan-community-lead",
    nameKo: "민지",
    nameEn: "Minji",
    roleKo: "팬 커뮤니티 매니저",
    roleEn: "Community Manager",
    stageFocusKo: "독자 피드백·연재 소통",
    baseCharacter: "pd",
    look: { skinToneId: "warm-porcelain", hairstyleId: "half-up-ribbon", outfitId: "denim-overalls", accessoryId: "press-badge" },
    defaultPose: "high-five-wave",
    defaultExpression: "thanks",
    auraOklch: "oklch(0.68 0.14 32)",
  },
  {
    id: "cafe-barista",
    nameKo: "시우",
    nameEn: "Siu",
    roleKo: "스튜디오 바리스타",
    roleEn: "Studio Barista",
    stageFocusKo: "에스프레소·휴식 루틴",
    baseCharacter: "writer",
    look: { skinToneId: "deep-espresso", hairstyleId: "buzz-neat", outfitId: "atelier-apron", accessoryId: "coffee-tumbler" },
    defaultPose: "sip-coffee",
    defaultExpression: "smile",
    auraOklch: "oklch(0.60 0.12 58)",
  },
  {
    id: "wellness-coach",
    nameKo: "채린",
    nameEn: "Chaerin",
    roleKo: "요가·체조 코치",
    roleEn: "Studio Wellness Coach",
    stageFocusKo: "거북목 스트레칭·물구나무",
    baseCharacter: "colorist",
    look: { skinToneId: "honey-apricot", hairstyleId: "braided-crown", outfitId: "deadline-tracksuit", accessoryId: "none" },
    defaultPose: "yoga-tree",
    defaultExpression: "meditate-calm",
    auraOklch: "oklch(0.66 0.15 156)",
  },
]);

export type Office2dLegPoseKind = "standard" | "yoga-tree" | "yoga-warrior" | "gym-jump" | "handstand" | "dance-step";
export type Office2dArmPoseKind = "standard" | "up-cheer" | "tablet" | "coffee" | "yoga-lotus" | "warrior-spread" | "handstand" | "dance-wave" | "high-five";

export interface Office2dResolvedPoseKinematics {
  readonly bobOffsetY: number;
  readonly bodyTiltDeg: number;
  readonly strideSwing: number;
  readonly leftArmSwingDeg: number;
  readonly rightArmSwingDeg: number;
  readonly shadowScale: number;
  readonly inverted: boolean;
  readonly legKind: Office2dLegPoseKind;
  readonly armKind: Office2dArmPoseKind;
  readonly showAuraRing: boolean;
  readonly showSparkBurst: boolean;
}

/**
 * 14종 포즈와 프레임 인덱스를 바탕으로 관절·기울기·접지 그림자·오라 기구학을 계산한다.
 */
export function resolveOffice2dPoseKinematics(
  pose: Office2dAvatarPoseId,
  frameIndex: number,
  reducedMotion: boolean,
): Office2dResolvedPoseKinematics {
  const pulse = reducedMotion ? 0 : Math.sin((frameIndex / 4) * Math.PI * 2);
  const walkAngle = (frameIndex / 8) * Math.PI * 2;
  const walkPulse = reducedMotion ? 0 : Math.sin(walkAngle);

  switch (pose) {
    case "yoga-tree":
      return {
        bobOffsetY: reducedMotion ? 0 : pulse * 0.9,
        bodyTiltDeg: reducedMotion ? 0 : pulse * 2.5,
        strideSwing: 0,
        leftArmSwingDeg: 0,
        rightArmSwingDeg: 0,
        shadowScale: 0.95,
        inverted: false,
        legKind: "yoga-tree",
        armKind: "yoga-lotus",
        showAuraRing: true,
        showSparkBurst: false,
      };
    case "yoga-warrior":
      return {
        bobOffsetY: reducedMotion ? 1.2 : 1.2 + Math.abs(pulse) * 0.8,
        bodyTiltDeg: reducedMotion ? -2 : -2 + pulse * 2,
        strideSwing: 0,
        leftArmSwingDeg: 0,
        rightArmSwingDeg: 0,
        shadowScale: 1.12,
        inverted: false,
        legKind: "yoga-warrior",
        armKind: "warrior-spread",
        showAuraRing: true,
        showSparkBurst: false,
      };
    case "gymnastics-jump": {
      const air = reducedMotion ? 3.5 : Math.abs(Math.sin((frameIndex / 6) * Math.PI)) * 6.5;
      return {
        bobOffsetY: -air,
        bodyTiltDeg: reducedMotion ? 0 : walkPulse * 5,
        strideSwing: 0,
        leftArmSwingDeg: 0,
        rightArmSwingDeg: 0,
        shadowScale: Math.max(0.55, 1 - air * 0.06),
        inverted: false,
        legKind: "gym-jump",
        armKind: "up-cheer",
        showAuraRing: false,
        showSparkBurst: true,
      };
    }
    case "gymnastics-handstand":
      return {
        bobOffsetY: reducedMotion ? -1 : -1 + pulse * 1.1,
        bodyTiltDeg: reducedMotion ? 0 : pulse * 4,
        strideSwing: 0,
        leftArmSwingDeg: 0,
        rightArmSwingDeg: 0,
        shadowScale: 0.85,
        inverted: true,
        legKind: "handstand",
        armKind: "handstand",
        showAuraRing: true,
        showSparkBurst: true,
      };
    case "dance-groove":
      return {
        bobOffsetY: reducedMotion ? 0 : Math.abs(walkPulse) * 2.4,
        bodyTiltDeg: reducedMotion ? 0 : walkPulse * 8,
        strideSwing: reducedMotion ? 0 : walkPulse * 3.2,
        leftArmSwingDeg: reducedMotion ? 0 : walkPulse * 16,
        rightArmSwingDeg: reducedMotion ? 0 : -walkPulse * 16,
        shadowScale: 1.0,
        inverted: false,
        legKind: "dance-step",
        armKind: "dance-wave",
        showAuraRing: false,
        showSparkBurst: true,
      };
    case "high-five-wave":
      return {
        bobOffsetY: reducedMotion ? 0 : -Math.abs(pulse) * 2,
        bodyTiltDeg: reducedMotion ? -3 : -4 + pulse * 3,
        strideSwing: 0,
        leftArmSwingDeg: 0,
        rightArmSwingDeg: 0,
        shadowScale: 1.0,
        inverted: false,
        legKind: "standard",
        armKind: "high-five",
        showAuraRing: false,
        showSparkBurst: true,
      };
    case "cheer-finish":
    case "stretch-break":
      return {
        bobOffsetY: reducedMotion ? 0 : pose === "cheer-finish" ? -Math.abs(pulse) * 3.5 : pulse * 0.9,
        bodyTiltDeg: 0,
        strideSwing: 0,
        leftArmSwingDeg: 0,
        rightArmSwingDeg: 0,
        shadowScale: 1,
        inverted: false,
        legKind: "standard",
        armKind: "up-cheer",
        showAuraRing: false,
        showSparkBurst: pose === "cheer-finish",
      };
    case "draw-at-tablet":
      return { bobOffsetY: reducedMotion ? 0 : pulse * 0.6, bodyTiltDeg: 0, strideSwing: 0, leftArmSwingDeg: 0, rightArmSwingDeg: 0, shadowScale: 1, inverted: false, legKind: "standard", armKind: "tablet", showAuraRing: false, showSparkBurst: false };
    case "sip-coffee":
      return { bobOffsetY: reducedMotion ? 0 : pulse * 0.7, bodyTiltDeg: 0, strideSwing: 0, leftArmSwingDeg: 0, rightArmSwingDeg: 0, shadowScale: 1, inverted: false, legKind: "standard", armKind: "coffee", showAuraRing: false, showSparkBurst: false };
    case "deadline-slump":
      return { bobOffsetY: reducedMotion ? 2.4 : 2.8, bodyTiltDeg: -4, strideSwing: 0, leftArmSwingDeg: 0, rightArmSwingDeg: 0, shadowScale: 1.04, inverted: false, legKind: "standard", armKind: "standard", showAuraRing: false, showSparkBurst: false };
    case "walk-4dir":
      return {
        bobOffsetY: reducedMotion ? 0 : -Math.abs(walkPulse) * 2.1,
        bodyTiltDeg: reducedMotion ? 0 : Math.cos(walkAngle) * 1.4,
        strideSwing: walkPulse * 5.2,
        leftArmSwingDeg: reducedMotion ? 0 : walkPulse * 22,
        rightArmSwingDeg: reducedMotion ? 0 : -walkPulse * 22,
        shadowScale: reducedMotion ? 1 : 1 - Math.abs(walkPulse) * 0.1,
        inverted: false,
        legKind: "standard",
        armKind: "standard",
        showAuraRing: false,
        showSparkBurst: false,
      };
    default:
      return { bobOffsetY: reducedMotion ? 0 : pulse * 1.05, bodyTiltDeg: 0, strideSwing: 0, leftArmSwingDeg: 0, rightArmSwingDeg: 0, shadowScale: reducedMotion ? 1 : 1 + pulse * 0.045, inverted: false, legKind: "standard", armKind: "standard", showAuraRing: false, showSparkBurst: false };
  }
}

export function studioCharacterPresetById(id: string): Office2dStudioCharacterPreset | undefined {
  return OFFICE2D_STUDIO_CHARACTER_PRESETS.find((preset) => preset.id === id);
}

export type Office2dRenderEntityKind = "desk" | "prop" | "partition" | "avatar";

export interface Office2dRenderQueueInput {
  readonly id: string;
  readonly kind: Office2dRenderEntityKind;
  readonly x: number;
  readonly y: number;
  readonly footY: number;
  readonly zBias?: number;
}

export interface Office2dRenderQueueItem extends Office2dRenderQueueInput {
  readonly snappedX: number;
  readonly snappedY: number;
  readonly snappedFootY: number;
}

/** 반픽셀 흐림 방지를 위한 DPR 기준 정수 픽셀 스냅. */
export function snapToDevicePixel(value: number, dpr = 1): number {
  const safeValue = Number.isFinite(value) ? value : 0;
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(4, dpr) : 1;
  return Math.round(safeValue * safeDpr) / safeDpr;
}

/** 발바닥 기준 snappedFootY → zBias → 코드포인트 순으로 엄격 전순서 정렬한다. */
export function buildOffice2dRenderQueue<T extends Office2dRenderQueueInput>(
  items: readonly T[],
  dpr = 1,
): readonly (T & {
  readonly snappedX: number;
  readonly snappedY: number;
  readonly snappedFootY: number;
})[] {
  const wrapped = items.map((item) => {
    const safeFootY = Number.isFinite(item.footY) ? item.footY : 0;
    const safeZBias = Number.isFinite(item.zBias) ? (item.zBias ?? 0) : 0;
    const snappedFootY = snapToDevicePixel(safeFootY, dpr);
    return {
      entry: {
        ...item,
        snappedX: snapToDevicePixel(item.x, dpr),
        snappedY: snapToDevicePixel(item.y, dpr),
        snappedFootY,
      },
      snappedFootY,
      safeZBias,
      id: item.id,
    };
  });
  wrapped.sort((a, b) => {
    if (a.snappedFootY !== b.snappedFootY) return a.snappedFootY - b.snappedFootY;
    if (a.safeZBias !== b.safeZBias) return a.safeZBias - b.safeZBias;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return wrapped.map((w) => w.entry);
}
