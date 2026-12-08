/**
 * 다중 포즈(14종: 요가·체조·댄스·하이파이브 포함) · 12종 실시간 표정 · 10,080+ 조합 레이어 2D 스프라이트 아바타 시스템.
 */
import {
  buildOffice2dRenderQueue,
  resolveOffice2dPoseKinematics,
  snapToDevicePixel,
  type Office2dRenderEntityKind,
  type Office2dRenderQueueInput,
  type Office2dRenderQueueItem,
} from "./office2d-avatar-presets";

export {
  buildOffice2dRenderQueue,
  snapToDevicePixel,
  type Office2dRenderEntityKind,
  type Office2dRenderQueueInput,
  type Office2dRenderQueueItem,
};

export type Office2dFacingDir = "down" | "up" | "left" | "right";

export type Office2dAvatarPoseId =
  | "idle-breathe"
  | "walk-4dir"
  | "draw-at-tablet"
  | "sip-coffee"
  | "stretch-break"
  | "deadline-slump"
  | "cheer-finish"
  | "focus-dnd-headphones"
  | "yoga-tree"
  | "yoga-warrior"
  | "gymnastics-jump"
  | "gymnastics-handstand"
  | "dance-groove"
  | "high-five-wave";

export type Office2dAvatarExpressionId =
  | "smile"
  | "deep-focus"
  | "idea-lightbulb"
  | "deadline-panic"
  | "sleepy"
  | "amazed"
  | "question"
  | "thanks"
  | "sparkle-joy"
  | "wink-playful"
  | "meditate-calm"
  | "cheer-fire";

export interface AvatarSkinToneOption {
  readonly id: string;
  readonly labelKo: string;
  readonly fill: string;
  readonly shade: string;
  readonly cheek: string;
}

export interface AvatarHairstyleOption {
  readonly id: string;
  readonly labelKo: string;
  readonly color: string;
  readonly highlight: string;
  readonly silhouette:
    | "short"
    | "ponytail"
    | "twintails"
    | "curly"
    | "wolf"
    | "bun"
    | "bob"
    | "wave"
    | "long"
    | "layered"
    | "braid"
    | "quiff"
    | "halfup"
    | "buzz";
}

export interface AvatarOutfitOption {
  readonly id: string;
  readonly labelKo: string;
  readonly primary: string;
  readonly secondary: string;
  readonly trim: string;
  readonly style: "apron" | "hoodie" | "blazer" | "tracksuit" | "knit" | "overalls" | "cardigan" | "smock" | "vest" | "shirt" | "windbreaker" | "jacket";
}

export interface AvatarAccessoryOption {
  readonly id: string;
  readonly labelKo: string;
  readonly color: string;
  readonly accent: string;
  readonly kind:
    | "none"
    | "glasses"
    | "headphones"
    | "beret"
    | "tablet-glove"
    | "coffee-cup"
    | "scarf"
    | "stylus"
    | "cat-ears"
    | "badge";
}

export interface Office2dAvatarPoseSpec {
  readonly id: Office2dAvatarPoseId;
  readonly labelKo: string;
  readonly frameCount: number;
  readonly frameDurationMs: number;
  readonly category: "locomotion" | "work" | "break" | "celebration" | "wellness";
}

export interface Office2dAvatarExpressionSpec {
  readonly id: Office2dAvatarExpressionId;
  readonly labelKo: string;
  readonly emblemText: string;
  readonly badgeTone: string;
}

export interface Office2dAvatarLook {
  readonly skinToneId: string;
  readonly hairstyleId: string;
  readonly outfitId: string;
  readonly accessoryId: string;
}

export interface Office2dAvatarPoseState {
  readonly pose: Office2dAvatarPoseId;
  readonly expression: Office2dAvatarExpressionId;
  readonly facing: Office2dFacingDir;
  readonly frameIndex: number;
  readonly elapsedMs: number;
}

export const AVATAR_CUSTOMIZATION_CATALOG = Object.freeze({
  skinTones: Object.freeze([
    { id: "warm-porcelain", labelKo: "밝은 상아빛", fill: "oklch(0.92 0.04 68)", shade: "oklch(0.84 0.05 64)", cheek: "oklch(0.78 0.11 22)" },
    { id: "sunlit-ivory", labelKo: "따뜻한 아이보리", fill: "oklch(0.88 0.05 65)", shade: "oklch(0.80 0.06 60)", cheek: "oklch(0.75 0.12 24)" },
    { id: "honey-apricot", labelKo: "살구 허니", fill: "oklch(0.83 0.07 62)", shade: "oklch(0.74 0.08 56)", cheek: "oklch(0.72 0.12 26)" },
    { id: "toasted-almond", labelKo: "구운 아몬드", fill: "oklch(0.74 0.08 58)", shade: "oklch(0.65 0.08 52)", cheek: "oklch(0.66 0.11 28)" },
    { id: "bronze-amber", labelKo: "브론즈 앰버", fill: "oklch(0.64 0.08 54)", shade: "oklch(0.54 0.08 48)", cheek: "oklch(0.58 0.10 26)" },
    { id: "deep-espresso", labelKo: "깊은 에스프레소", fill: "oklch(0.50 0.07 48)", shade: "oklch(0.40 0.07 44)", cheek: "oklch(0.48 0.09 24)" },
  ] as readonly AvatarSkinToneOption[]),

  hairstyles: Object.freeze([
    { id: "short-crop", labelKo: "단정한 숏컷", color: "oklch(0.28 0.03 255)", highlight: "oklch(0.42 0.05 255)", silhouette: "short" },
    { id: "high-ponytail", labelKo: "하이 포니테일", color: "oklch(0.35 0.08 42)", highlight: "oklch(0.52 0.10 48)", silhouette: "ponytail" },
    { id: "twin-tails", labelKo: "트윈테일", color: "oklch(0.44 0.14 348)", highlight: "oklch(0.62 0.14 352)", silhouette: "twintails" },
    { id: "soft-curls", labelKo: "자연스러운 곱슬", color: "oklch(0.32 0.07 52)", highlight: "oklch(0.48 0.09 56)", silhouette: "curly" },
    { id: "wolf-cut", labelKo: "울프컷", color: "oklch(0.30 0.06 238)", highlight: "oklch(0.48 0.09 232)", silhouette: "wolf" },
    { id: "messy-bun", labelKo: "내추럴 묶음머리", color: "oklch(0.38 0.06 62)", highlight: "oklch(0.56 0.08 66)", silhouette: "bun" },
    { id: "bob-classic", labelKo: "클래식 단발", color: "oklch(0.26 0.03 248)", highlight: "oklch(0.42 0.06 248)", silhouette: "bob" },
    { id: "side-part-wave", labelKo: "가르마 웨이브", color: "oklch(0.46 0.09 70)", highlight: "oklch(0.64 0.10 74)", silhouette: "wave" },
    { id: "long-straight", labelKo: "긴 생머리", color: "oklch(0.24 0.02 260)", highlight: "oklch(0.40 0.04 252)", silhouette: "long" },
    { id: "layered-hush", labelKo: "허쉬 레이어드", color: "oklch(0.36 0.08 188)", highlight: "oklch(0.54 0.10 186)", silhouette: "layered" },
    { id: "braided-crown", labelKo: "땋은 머리", color: "oklch(0.50 0.10 64)", highlight: "oklch(0.68 0.11 72)", silhouette: "braid" },
    { id: "textured-quiff", labelKo: "텍스처 리프컷", color: "oklch(0.31 0.05 46)", highlight: "oklch(0.47 0.07 52)", silhouette: "quiff" },
    { id: "half-up-ribbon", labelKo: "반묶음 스타일", color: "oklch(0.42 0.11 24)", highlight: "oklch(0.58 0.12 30)", silhouette: "halfup" },
    { id: "buzz-neat", labelKo: "깔끔한 반삭", color: "oklch(0.30 0.02 250)", highlight: "oklch(0.45 0.03 250)", silhouette: "buzz" },
  ] as readonly AvatarHairstyleOption[]),

  outfits: Object.freeze([
    { id: "atelier-apron", labelKo: "아틀리에 앞치마", primary: "oklch(0.36 0.07 156)", secondary: "oklch(0.95 0.015 84)", trim: "oklch(0.74 0.11 72)", style: "apron" },
    { id: "cozy-hoodie", labelKo: "작업실 후드", primary: "oklch(0.52 0.10 245)", secondary: "oklch(0.92 0.02 245)", trim: "oklch(0.76 0.08 245)", style: "hoodie" },
    { id: "pd-blazer", labelKo: "PD 테일러드 자켓", primary: "oklch(0.32 0.04 255)", secondary: "oklch(0.96 0.01 86)", trim: "oklch(0.68 0.13 42)", style: "blazer" },
    { id: "deadline-tracksuit", labelKo: "마감 트레이닝복", primary: "oklch(0.46 0.13 162)", secondary: "oklch(0.95 0.02 90)", trim: "oklch(0.80 0.14 82)", style: "tracksuit" },
    { id: "cable-knit", labelKo: "케이블 니트", primary: "oklch(0.84 0.05 78)", secondary: "oklch(0.46 0.05 56)", trim: "oklch(0.66 0.08 62)", style: "knit" },
    { id: "denim-overalls", labelKo: "데님 멜빵", primary: "oklch(0.48 0.10 252)", secondary: "oklch(0.94 0.02 82)", trim: "oklch(0.78 0.12 76)", style: "overalls" },
    { id: "studio-cardigan", labelKo: "스튜디오 가디건", primary: "oklch(0.62 0.09 36)", secondary: "oklch(0.95 0.015 84)", trim: "oklch(0.42 0.06 36)", style: "cardigan" },
    { id: "painter-smock", labelKo: "화실 작업복", primary: "oklch(0.78 0.04 94)", secondary: "oklch(0.44 0.08 212)", trim: "oklch(0.66 0.12 24)", style: "smock" },
    { id: "turtleneck-vest", labelKo: "터틀넥 베스트", primary: "oklch(0.42 0.07 148)", secondary: "oklch(0.30 0.02 250)", trim: "oklch(0.80 0.06 84)", style: "vest" },
    { id: "oversized-shirt", labelKo: "오버핏 셔츠", primary: "oklch(0.88 0.04 225)", secondary: "oklch(0.40 0.05 245)", trim: "oklch(0.72 0.08 225)", style: "shirt" },
    { id: "tech-windbreaker", labelKo: "경량 윈드브레이커", primary: "oklch(0.38 0.05 220)", secondary: "oklch(0.72 0.12 182)", trim: "oklch(0.92 0.02 182)", style: "windbreaker" },
    { id: "linen-jacket", labelKo: "린넨 재킷", primary: "oklch(0.76 0.05 82)", secondary: "oklch(0.34 0.05 156)", trim: "oklch(0.54 0.06 72)", style: "jacket" },
  ] as readonly AvatarOutfitOption[]),

  accessories: Object.freeze([
    { id: "none", labelKo: "액세서리 없음", color: "oklch(0.5 0 0 / 0)", accent: "oklch(0.5 0 0 / 0)", kind: "none" },
    { id: "round-glasses", labelKo: "둥근 안경", color: "oklch(0.34 0.04 68)", accent: "oklch(0.88 0.05 220 / 0.45)", kind: "glasses" },
    { id: "studio-headphones", labelKo: "스튜디오 헤드폰", color: "oklch(0.30 0.04 252)", accent: "oklch(0.68 0.14 162)", kind: "headphones" },
    { id: "artist-beret", labelKo: "화가 베레모", color: "oklch(0.48 0.13 22)", accent: "oklch(0.34 0.09 22)", kind: "beret" },
    { id: "tablet-glove", labelKo: "타블렛 드로잉 장갑", color: "oklch(0.28 0.03 255)", accent: "oklch(0.66 0.13 215)", kind: "tablet-glove" },
    { id: "coffee-tumbler", labelKo: "커피 텀블러", color: "oklch(0.88 0.03 82)", accent: "oklch(0.48 0.09 52)", kind: "coffee-cup" },
    { id: "warm-scarf", labelKo: "니트 스카프", color: "oklch(0.58 0.13 28)", accent: "oklch(0.82 0.08 78)", kind: "scarf" },
    { id: "stylus-ear", labelKo: "귀에 꽂은 펜촉", color: "oklch(0.32 0.03 250)", accent: "oklch(0.76 0.13 205)", kind: "stylus" },
    { id: "cat-ear-band", labelKo: "고양이 머리띠", color: "oklch(0.36 0.05 56)", accent: "oklch(0.80 0.10 18)", kind: "cat-ears" },
    { id: "press-badge", labelKo: "스튜디오 출입증", color: "oklch(0.95 0.01 86)", accent: "oklch(0.44 0.11 156)", kind: "badge" },
  ] as readonly AvatarAccessoryOption[]),
});

export const AVATAR_COMBINATION_COUNT =
  AVATAR_CUSTOMIZATION_CATALOG.skinTones.length
  * AVATAR_CUSTOMIZATION_CATALOG.hairstyles.length
  * AVATAR_CUSTOMIZATION_CATALOG.outfits.length
  * AVATAR_CUSTOMIZATION_CATALOG.accessories.length;

export const OFFICE2D_AVATAR_POSES: readonly Office2dAvatarPoseSpec[] = Object.freeze([
  { id: "idle-breathe", labelKo: "대기 호흡", frameCount: 4, frameDurationMs: 420, category: "locomotion" },
  { id: "walk-4dir", labelKo: "4방향 보행", frameCount: 8, frameDurationMs: 115, category: "locomotion" },
  { id: "draw-at-tablet", labelKo: "타블렛 작화", frameCount: 4, frameDurationMs: 180, category: "work" },
  { id: "sip-coffee", labelKo: "커피 휴식", frameCount: 4, frameDurationMs: 360, category: "break" },
  { id: "stretch-break", labelKo: "스트레칭", frameCount: 4, frameDurationMs: 320, category: "break" },
  { id: "deadline-slump", labelKo: "마감 탈진", frameCount: 4, frameDurationMs: 480, category: "break" },
  { id: "cheer-finish", labelKo: "마감 환호", frameCount: 4, frameDurationMs: 210, category: "celebration" },
  { id: "focus-dnd-headphones", labelKo: "초집중 헤드폰", frameCount: 4, frameDurationMs: 380, category: "work" },
  { id: "yoga-tree", labelKo: "요가 나무 자세", frameCount: 4, frameDurationMs: 350, category: "wellness" },
  { id: "yoga-warrior", labelKo: "요가 전사 포즈", frameCount: 4, frameDurationMs: 360, category: "wellness" },
  { id: "gymnastics-jump", labelKo: "체조 점프", frameCount: 6, frameDurationMs: 150, category: "wellness" },
  { id: "gymnastics-handstand", labelKo: "물구나무 균형", frameCount: 4, frameDurationMs: 320, category: "wellness" },
  { id: "dance-groove", labelKo: "리듬 댄스", frameCount: 8, frameDurationMs: 130, category: "celebration" },
  { id: "high-five-wave", labelKo: "동료 하이파이브", frameCount: 4, frameDurationMs: 220, category: "celebration" },
]);

export const OFFICE2D_AVATAR_EXPRESSIONS: readonly Office2dAvatarExpressionSpec[] = Object.freeze([
  { id: "smile", labelKo: "미소", emblemText: "", badgeTone: "oklch(0.68 0.12 156)" },
  { id: "deep-focus", labelKo: "초집중", emblemText: "집중", badgeTone: "oklch(0.48 0.11 245)" },
  { id: "idea-lightbulb", labelKo: "아이디어", emblemText: "!", badgeTone: "oklch(0.76 0.15 82)" },
  { id: "deadline-panic", labelKo: "마감 비상", emblemText: "급", badgeTone: "oklch(0.60 0.18 26)" },
  { id: "sleepy", labelKo: "졸림", emblemText: "zZ", badgeTone: "oklch(0.60 0.08 258)" },
  { id: "amazed", labelKo: "감탄", emblemText: "오!", badgeTone: "oklch(0.66 0.14 205)" },
  { id: "question", labelKo: "질문", emblemText: "?", badgeTone: "oklch(0.62 0.13 215)" },
  { id: "thanks", labelKo: "감사", emblemText: "고마워요", badgeTone: "oklch(0.66 0.13 156)" },
  { id: "sparkle-joy", labelKo: "신남", emblemText: "★", badgeTone: "oklch(0.72 0.16 68)" },
  { id: "wink-playful", labelKo: "윙크", emblemText: ";)", badgeTone: "oklch(0.66 0.15 24)" },
  { id: "meditate-calm", labelKo: "요가 명상", emblemText: "숨", badgeTone: "oklch(0.60 0.13 160)" },
  { id: "cheer-fire", labelKo: "마감 파이팅", emblemText: "불꽃", badgeTone: "oklch(0.64 0.17 34)" },
]);

function fnv1aHash32(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function lookFromCombinationIndex(comboIndex: number): Office2dAvatarLook {
  const skins = AVATAR_CUSTOMIZATION_CATALOG.skinTones;
  const hairs = AVATAR_CUSTOMIZATION_CATALOG.hairstyles;
  const outfits = AVATAR_CUSTOMIZATION_CATALOG.outfits;
  const accs = AVATAR_CUSTOMIZATION_CATALOG.accessories;
  const total = AVATAR_COMBINATION_COUNT;
  const normalized = ((Math.trunc(Number.isFinite(comboIndex) ? comboIndex : 0) % total) + total) % total;

  const accIdx = normalized % accs.length;
  const rem1 = Math.floor(normalized / accs.length);
  const outfitIdx = rem1 % outfits.length;
  const rem2 = Math.floor(rem1 / outfits.length);
  const hairIdx = rem2 % hairs.length;
  const skinIdx = Math.floor(rem2 / hairs.length) % skins.length;

  return {
    skinToneId: skins[skinIdx]?.id ?? skins[0]!.id,
    hairstyleId: hairs[hairIdx]?.id ?? hairs[0]!.id,
    outfitId: outfits[outfitIdx]?.id ?? outfits[0]!.id,
    accessoryId: accs[accIdx]?.id ?? accs[0]!.id,
  };
}

export function avatarLookKey(look: Office2dAvatarLook): string {
  return `${look.skinToneId}|${look.hairstyleId}|${look.outfitId}|${look.accessoryId}`;
}

/**
 * 결정론적 시드 기반 팀원 외형 자동 배정 (팀 내부 동일 조합 중복 0건 보장).
 */
export function assignUniqueTeamAvatarLooks(
  memberIds: readonly string[],
  studioSeed = "toonstudio-office2d-v1",
): Readonly<Record<string, Office2dAvatarLook>> {
  const total = AVATAR_COMBINATION_COUNT;
  const used = new Set<number>();
  const result: Record<string, Office2dAvatarLook> = {};

  for (const memberId of memberIds) {
    const base = fnv1aHash32(`${studioSeed}:${memberId}`) % total;
    let slot = base;
    let probe = 0;
    while (used.has(slot) && probe < total) {
      probe += 1;
      // 서로소 보폭(97) 선형·이차 혼합 탐색으로 10,080 슬롯 전체를 빠짐없이 순회한다.
      slot = (base + probe * 97) % total;
    }
    used.add(slot);
    result[memberId] = lookFromCombinationIndex(slot);
  }
  return result;
}

export function resolveAvatarLookParts(look: Office2dAvatarLook): {
  readonly skin: AvatarSkinToneOption;
  readonly hair: AvatarHairstyleOption;
  readonly outfit: AvatarOutfitOption;
  readonly accessory: AvatarAccessoryOption;
} {
  const skin =
    AVATAR_CUSTOMIZATION_CATALOG.skinTones.find((item) => item.id === look.skinToneId)
    ?? AVATAR_CUSTOMIZATION_CATALOG.skinTones[0]!;
  const hair =
    AVATAR_CUSTOMIZATION_CATALOG.hairstyles.find((item) => item.id === look.hairstyleId)
    ?? AVATAR_CUSTOMIZATION_CATALOG.hairstyles[0]!;
  const outfit =
    AVATAR_CUSTOMIZATION_CATALOG.outfits.find((item) => item.id === look.outfitId)
    ?? AVATAR_CUSTOMIZATION_CATALOG.outfits[0]!;
  const accessory =
    AVATAR_CUSTOMIZATION_CATALOG.accessories.find((item) => item.id === look.accessoryId)
    ?? AVATAR_CUSTOMIZATION_CATALOG.accessories[0]!;
  return { skin, hair, outfit, accessory };
}

export function stepAvatarPoseExpressionState(
  current: Office2dAvatarPoseState,
  input: {
    readonly dtMs: number;
    readonly moving?: boolean;
    readonly dndActive?: boolean;
    readonly forcedPose?: Office2dAvatarPoseId | null;
    readonly forcedExpression?: Office2dAvatarExpressionId | null;
    readonly facing?: Office2dFacingDir;
    readonly prefersReducedMotion?: boolean;
  },
): Office2dAvatarPoseState {
  // DND(방해금지) 활성 중에는 강제 포즈가 없는 한 집중 헤드폰 포즈를 유지해 이동 클릭으로 덮어쓰지 않는다.
  const nextPose: Office2dAvatarPoseId = input.forcedPose
    ? input.forcedPose
    : input.dndActive
      ? "focus-dnd-headphones"
      : input.moving
        ? "walk-4dir"
        : current.pose === "walk-4dir"
          ? "idle-breathe"
          : current.pose;

  const nextExpression: Office2dAvatarExpressionId = input.forcedExpression
    ? input.forcedExpression
    : input.dndActive && current.expression === "smile"
      ? "deep-focus"
      : current.expression;

  const nextFacing = input.facing ?? current.facing;
  const spec = OFFICE2D_AVATAR_POSES.find((p) => p.id === nextPose) ?? OFFICE2D_AVATAR_POSES[0]!;

  if (input.prefersReducedMotion || !Number.isFinite(input.dtMs) || input.dtMs <= 0) {
    return {
      pose: nextPose,
      expression: nextExpression,
      facing: nextFacing,
      frameIndex: nextPose === current.pose && !input.prefersReducedMotion ? current.frameIndex % spec.frameCount : 0,
      elapsedMs: 0,
    };
  }

  const resetOnChange = nextPose !== current.pose;
  const elapsed = (resetOnChange ? 0 : current.elapsedMs) + Math.min(input.dtMs, 500);
  const steps = Math.floor(elapsed / spec.frameDurationMs);
  const frameIndex = ((resetOnChange ? 0 : current.frameIndex) + steps) % spec.frameCount;

  return {
    pose: nextPose,
    expression: nextExpression,
    facing: nextFacing,
    frameIndex,
    elapsedMs: elapsed % spec.frameDurationMs,
  };
}

export interface Office2dCanvasDrawOptions {
  readonly x: number;
  readonly y: number;
  readonly scale?: number;
  readonly dpr?: number;
  readonly look: Office2dAvatarLook;
  readonly poseState: Office2dAvatarPoseState;
  readonly reducedMotion?: boolean;
}

const OUTLINE_INK = "oklch(0.24 0.02 252)";
const SHADOW_FILL = "oklch(0.20 0.02 252 / 0.22)";
const WHITE_GLOSS = "oklch(0.98 0.005 90)";

/**
 * 2D 캔버스 벡터 다층 레이어 아바타 렌더러.
 * 정수 픽셀 스냅 좌표에 그림자 → 뒷머리 → 의상 → 포즈 팔/소품 → 얼굴 → 8종 표정 → 앞머리 → 액세서리 순으로 그린다.
 */
export function drawOffice2dAvatarSprite(
  ctx: CanvasRenderingContext2D,
  options: Office2dCanvasDrawOptions,
): void {
  const { skin, hair, outfit, accessory } = resolveAvatarLookParts(options.look);
  const scale = Number.isFinite(options.scale ?? 1) && (options.scale ?? 1) > 0 ? (options.scale ?? 1) : 1;
  const dpr = options.dpr ?? 1;
  const sx = snapToDevicePixel(options.x, dpr);
  const sy = snapToDevicePixel(options.y, dpr);
  const { pose, expression, frameIndex } = options.poseState;
  const kin = resolveOffice2dPoseKinematics(pose, frameIndex, Boolean(options.reducedMotion));

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(scale, scale);

  // 1. 접지 그림자 + 요가/균형 포즈 오라 링
  ctx.fillStyle = SHADOW_FILL;
  ctx.beginPath();
  ctx.ellipse(0, 14, 13 * kin.shadowScale, 4.5 * kin.shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  if (kin.showAuraRing) {
    ctx.strokeStyle = outfit.trim;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 13.5, 16, 5.4, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.translate(0, kin.bobOffsetY);
  if (kin.inverted) {
    ctx.translate(0, -4);
    ctx.rotate(Math.PI + (kin.bodyTiltDeg * Math.PI) / 180);
  } else if (kin.bodyTiltDeg !== 0) {
    ctx.rotate((kin.bodyTiltDeg * Math.PI) / 180);
  }

  // 2. 다리 (보행·요가 나무/전사·체조 점프·물구나무·댄스)
  ctx.strokeStyle = OUTLINE_INK;
  ctx.lineWidth = 1.6;
  ctx.fillStyle = outfit.secondary;
  ctx.beginPath();
  if (kin.legKind === "yoga-tree") {
    ctx.roundRect(-2.5, 5, 5, 8.8, 2.5);
    ctx.roundRect(1.5, 2.2, 6.2, 4.2, 2.1);
  } else if (kin.legKind === "yoga-warrior") {
    ctx.roundRect(-10.5, 5.2, 5.2, 8.2, 2.4);
    ctx.roundRect(5.2, 5.2, 5.2, 8.2, 2.4);
  } else if (kin.legKind === "gym-jump" || kin.legKind === "handstand") {
    ctx.roundRect(-9.2, 4.2, 4.8, 8.4, 2.3);
    ctx.roundRect(4.4, 4.2, 4.8, 8.4, 2.3);
  } else {
    ctx.roundRect(-6.5, 5 + kin.strideSwing * 0.25, 5, 8.5, 2.5);
    ctx.roundRect(1.5, 5 - kin.strideSwing * 0.25, 5, 8.5, 2.5);
  }
  ctx.fill();
  ctx.stroke();

  // 3. 뒷머리 실루엣
  ctx.fillStyle = hair.color;
  if (hair.silhouette === "long" || hair.silhouette === "wave" || hair.silhouette === "layered") {
    ctx.beginPath();
    ctx.roundRect(-12, -20, 24, 24, 10);
    ctx.fill();
  } else if (hair.silhouette === "ponytail") {
    ctx.beginPath();
    ctx.ellipse(11, -15, 5, 9, 0.25, 0, Math.PI * 2);
    ctx.fill();
  } else if (hair.silhouette === "twintails") {
    ctx.beginPath();
    ctx.ellipse(-13, -12, 4.5, 9, -0.2, 0, Math.PI * 2);
    ctx.ellipse(13, -12, 4.5, 9, 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (hair.silhouette === "bun") {
    ctx.beginPath();
    ctx.arc(0, -27, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. 몸통 / 의상
  ctx.fillStyle = outfit.primary;
  ctx.beginPath();
  ctx.roundRect(-10, -7, 20, 15, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = outfit.trim;
  ctx.fillRect(-4, -5, 8, 9);

  // 5. 포즈별 팔/손 소품
  ctx.fillStyle = skin.fill;
  if (kin.armKind === "up-cheer" || kin.armKind === "yoga-lotus" || kin.armKind === "handstand") {
    ctx.beginPath();
    ctx.roundRect(kin.armKind === "yoga-lotus" ? -9 : -14, -18, 4.5, 11.5, 2.4);
    ctx.roundRect(kin.armKind === "yoga-lotus" ? 4.5 : 9.5, -18, 4.5, 11.5, 2.4);
    ctx.fill();
    ctx.stroke();
  } else if (kin.armKind === "warrior-spread") {
    ctx.beginPath();
    ctx.roundRect(-18, -6, 9, 4.4, 2.2);
    ctx.roundRect(9, -6, 9, 4.4, 2.2);
    ctx.fill();
    ctx.stroke();
  } else if (kin.armKind === "dance-wave" || kin.armKind === "high-five") {
    ctx.beginPath();
    ctx.roundRect(-13, -4, 4.5, 8.8, 2.2);
    ctx.roundRect(9.5, -18, 4.5, 11.8, 2.4);
    ctx.fill();
    ctx.stroke();
  } else if (kin.armKind === "tablet") {
    ctx.beginPath();
    ctx.roundRect(-13, -4, 4.5, 9, 2.2);
    ctx.roundRect(8.5, -6, 4.5, 9, 2.2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = outfit.trim;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(11, -2);
    ctx.lineTo(16, -9);
    ctx.stroke();
  } else if (kin.armKind === "coffee") {
    ctx.beginPath();
    ctx.roundRect(-13, -4, 4.5, 9, 2.2);
    ctx.roundRect(6.5, -7, 5, 7, 2.2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = WHITE_GLOSS;
    ctx.fillRect(6, -10, 6, 6);
  } else {
    const drawSwungArm = (ax: number, ay: number, deg: number) => {
      ctx.save();
      ctx.translate(ax + 2.2, ay + 1);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.beginPath();
      ctx.roundRect(-2.2, -1, 4.5, 9.5, 2.2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawSwungArm(-13, -5 - kin.strideSwing * 0.2, kin.leftArmSwingDeg);
    drawSwungArm(8.5, -5 + kin.strideSwing * 0.2, kin.rightArmSwingDeg);
  }

  // 6. 얼굴 / 피부톤
  ctx.strokeStyle = OUTLINE_INK;
  ctx.lineWidth = 1.6;
  ctx.fillStyle = skin.fill;
  ctx.beginPath();
  ctx.arc(0, -16, 10.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 볼터치
  ctx.fillStyle = skin.cheek;
  ctx.beginPath();
  ctx.ellipse(-5.5, -13.5, 2.2, 1.3, 0, 0, Math.PI * 2);
  ctx.ellipse(5.5, -13.5, 2.2, 1.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // 7. 표정 12종 (눈·입)
  ctx.strokeStyle = OUTLINE_INK;
  ctx.fillStyle = OUTLINE_INK;
  ctx.lineWidth = 1.4;
  if (expression === "sleepy" || expression === "meditate-calm") {
    ctx.beginPath();
    ctx.moveTo(-5.5, -16.5);
    ctx.lineTo(-2.5, -16.5);
    ctx.moveTo(2.5, -16.5);
    ctx.lineTo(5.5, -16.5);
    ctx.stroke();
  } else if (expression === "wink-playful") {
    ctx.beginPath();
    ctx.arc(-3.8, -16.5, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(2.2, -16.2);
    ctx.lineTo(5.6, -16.8);
    ctx.stroke();
  } else if (expression === "deadline-panic" || expression === "amazed" || expression === "sparkle-joy" || expression === "cheer-fire") {
    ctx.beginPath();
    ctx.arc(-4, -16.5, 2.0, 0, Math.PI * 2);
    ctx.arc(4, -16.5, 2.0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(-3.8, -16.5, 1.4, 0, Math.PI * 2);
    ctx.arc(3.8, -16.5, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  if (expression === "smile" || expression === "thanks" || expression === "sparkle-joy" || expression === "wink-playful" || expression === "meditate-calm") {
    ctx.arc(0, -13.2, 2.6, 0.15 * Math.PI, 0.85 * Math.PI);
  } else if (expression === "deadline-panic" || expression === "cheer-fire") {
    ctx.ellipse(0, -11.8, 2.4, 1.8, 0, 0, Math.PI * 2);
  } else if (expression === "deep-focus") {
    ctx.moveTo(-2.5, -12.2);
    ctx.lineTo(2.5, -12.2);
  } else {
    ctx.arc(0, -12.4, 1.6, 0, Math.PI * 2);
  }
  ctx.stroke();

  // 8. 앞머리
  ctx.fillStyle = hair.color;
  ctx.beginPath();
  ctx.arc(0, -18.5, 10.6, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hair.highlight;
  ctx.beginPath();
  ctx.ellipse(-3, -23, 3.8, 1.5, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // 9. 액세서리 또는 집중 헤드폰
  const showHeadphones = accessory.kind === "headphones" || pose === "focus-dnd-headphones";
  if (showHeadphones) {
    ctx.strokeStyle = accessory.kind === "headphones" ? accessory.accent : outfit.trim;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, -17, 11.8, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.fillStyle = OUTLINE_INK;
    ctx.fillRect(-13, -19, 3.5, 7);
    ctx.fillRect(9.5, -19, 3.5, 7);
  } else if (accessory.kind === "glasses") {
    ctx.strokeStyle = accessory.color;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(-4, -16.5, 3.1, 0, Math.PI * 2);
    ctx.arc(4, -16.5, 3.1, 0, Math.PI * 2);
    ctx.stroke();
  } else if (accessory.kind === "beret") {
    ctx.fillStyle = accessory.color;
    ctx.beginPath();
    ctx.ellipse(1, -26, 9.5, 4.2, -0.18, 0, Math.PI * 2);
    ctx.fill();
  } else if (accessory.kind === "scarf") {
    ctx.fillStyle = accessory.color;
    ctx.beginPath();
    ctx.roundRect(-8.5, -8.5, 17, 4.5, 2);
    ctx.fill();
  } else if (accessory.kind === "cat-ears") {
    ctx.fillStyle = accessory.color;
    ctx.beginPath();
    ctx.moveTo(-8, -24);
    ctx.lineTo(-5, -31);
    ctx.lineTo(-1, -25);
    ctx.moveTo(8, -24);
    ctx.lineTo(5, -31);
    ctx.lineTo(1, -25);
    ctx.fill();
  }

  ctx.restore();
}
