import { artStylePack, type ArtStylePack } from "@toonstudio/studio-project-model/character-art-style";
import type { StudioVrmFacePatchId, StudioVrmFacePatchMorphOp } from "./studio-vrm-generate-expressions";
import type { StudioVrmHeadSurface } from "./studio-vrm-humanoid-head";
import type { StudioVrmRigHeadFit } from "./studio-vrm-humanoid-rig";

export const STUDIO_WEBTOON_STYLES = ["kr-webtoon-romance", "kr-webtoon-action", "sd-chibi"] as const;
export type StudioWebtoonStyleId = (typeof STUDIO_WEBTOON_STYLES)[number];

export const WEBTOON_EYES = ["almond", "round", "upturned", "downturned", "narrow"] as const;
export type WebtoonEyes = (typeof WEBTOON_EYES)[number];
export type WebtoonStylePack = ArtStylePack & { readonly eyes?: WebtoonEyes };

export function webtoonStylePack(id: unknown, eyes?: unknown): WebtoonStylePack | undefined {
  const known = STUDIO_WEBTOON_STYLES.find((style) => style === id);
  return known ? { ...artStylePack(known), eyes: WEBTOON_EYES.find((shape) => shape === eyes) } : undefined;
}

// Aperture, angle (rad), iris radius and brow lift in head-local proportions.
const eyeShapes = {
  almond:     { width: 1.02, height: 0.99, tilt: 0, brow: 0, iris: 1 },
  round:      { width: 0.98, height: 1.18, tilt: -0.041, brow: 0.013, iris: 1.09 },
  upturned:   { width: 1.04, height: 0.94, tilt: 0.145, brow: 0.036, iris: 1 },
  downturned: { width: 0.98, height: 1.04, tilt: -0.18, brow: -0.018, iris: 1.05 },
  narrow:     { width: 1.05, height: 0.72, tilt: 0.035, brow: -0.032, iris: 0.93 },
} satisfies Record<WebtoonEyes, object>;

/**
 * 얼굴 피처 하나의 모양. 전부 **두개골 중심 기준 얼굴 평면 좌표**(m)이며,
 * 실제 정점은 이 평면 좌표를 두개골 타원체 위로 올려서 만든다.
 */
export type FacePatchParams = {
  readonly portrait?: boolean;
  readonly wing?: boolean;
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  /** 초타원 지수. 2 = 정타원, 크면 사각형에 가까워진다(애니메 눈매). */
  readonly exponent: number;
  /** 두개골 표면에서 띄우는 거리. 겹치는 피처의 앞뒤 순서를 정한다. */
  readonly outset: number;
  /** 라디안. 눈썹 안쪽 끝의 상하 기울기. */
  readonly tilt: number;
  /** 가운데를 위(+)/아래(−)로 휘게 하는 포물선 성분 — 눈썹 아치·입꼬리. */
  readonly bow: number;
  /** 미러링 **이후** 월드 X 이동. 두 눈동자가 같은 방향을 보게 하는 시선 모프용. */
  readonly worldOffsetX: number;
};

/** All features use head-local dimensions. The lash follows the white on the curved face. */
export function webtoonFacePatch(
  style: WebtoonStylePack,
  { fit: { radiusX: rx, radiusY: ry }, cheek, chin }: StudioVrmHeadSurface,
  id: StudioVrmFacePatchId,
): Partial<FacePatchParams> {
  const { face } = style;
  const small = style.id === "sd-chibi";
  const sharp = style.id === "kr-webtoon-action";
  const softness = Math.max(-1, Math.min(1, 2.8 * (cheek - 0.5) + 1 - chin));
  const shape = eyeShapes[style.eyes ?? "almond"];
  const width = face.eyeWidthToFace * (small ? 0.88 : 1.18 + 0.08 * softness) * shape.width;
  const height = width * face.eyeOpenRatio * (small ? 0.69 : 0.59 + 0.09 * softness) * shape.height;
  const centerX = (small ? 0.415 : 0.434 + 0.019 * softness) * rx;
  const centerY = -(0.065 + (face.eyeLine - 0.5) * 2) * ry;
  const eye = { portrait: true, centerX, centerY, tilt: (small ? 0 : (sharp ? 0.14 : 0.07) - 0.065 * softness) + shape.tilt };
  const iris = Math.min(width * face.irisToEye * 0.91 * shape.iris, height * ry / rx * 1.06);
  switch (id) {
    case "eye":
      return {
        ...eye, radiusX: width * rx, radiusY: height * ry,
        exponent: small ? 2.1 : 1.56, outset: 0.014 * rx, bow: 0.007 * ry,
      };
    case "iris":
      return {
        ...eye, centerX: centerX - 0.014 * rx, radiusX: iris * rx, radiusY: height * 0.97 * ry,
        exponent: 2.05, outset: 0.028 * rx,
      };
    case "glint":
      // The reflection is painted into the moving iris, with no extra geometry.
      return eye;
    case "eyeline":
      return {
        ...eye, wing: true, centerY: centerY + 0.008 * ry, radiusX: width * 1.12 * rx,
        radiusY: (small ? 0.028 : 0.022) * ry, exponent: 1.75,
        outset: 0.04 * rx, bow: height * 0.99 * ry,
      };
    case "brow":
      return {
        ...eye, centerY: centerY + (height + (small ? 0.17 : 0.14) + shape.brow) * ry,
        radiusX: (small ? 0.15 : 0.245) * rx, radiusY: (sharp ? 0.028 : 0.017) * ry,
        exponent: 1.56, outset: 0.02 * rx, tilt: (sharp ? 0.14 : -0.045) - 0.09 * softness + 0.68 * shape.tilt, bow: 0.033 * ry,
      };
    case "mouth":
      return {
        portrait: true, centerX: 0, centerY: -(small ? 0.63 : 0.545 * chin) * ry,
        radiusX: (small ? 0.12 : 0.157) * rx, radiusY: (small ? 0.029 : 0.018) * ry,
        exponent: 1.55, outset: 0.021 * rx, bow: -(sharp ? 0.005 : 0.024) * ry,
      };
  }
}

/** Remap the default tall eye's close distance to the current aperture, including partial blinks. */
export function webtoonFaceMorph(
  id: StudioVrmFacePatchId, base: FacePatchParams,
  op: StudioVrmFacePatchMorphOp, head: StudioVrmRigHeadFit,
): StudioVrmFacePatchMorphOp {
  const ry = head.radiusY;
  if ((id === "eye" || id === "iris") && op.collapse === "bottom" && op.scaleY !== undefined) {
    // A smiling crescent closes before the final few degrees of the lid.
    return { ...op, scaleY: Math.max(0.012, (op.scaleY - 0.3) / 0.7) };
  }
  if (id === "eyeline" && op.offsetHeadY !== undefined && op.offsetHeadY < 0) {
    const t = Math.min(1, -op.offsetHeadY / 0.26);
    return {
      ...op,
      offsetHeadY: -t * base.bow / ry,
      bow: (op.bow ?? 0) - t * base.bow,
    };
  }
  if (id === "iris" && op.scaleY && op.scaleY < 1 && op.offsetY) return op;
  if (id === "mouth" && (op.scaleY ?? 1) > 1) {
    return { ...op, scaleY: 1 + ((op.scaleY ?? 1) - 1) * 2.2 };
  }
  if (id === "iris" && op.offsetY && !op.collapse) {
    return { ...op, offsetY: op.offsetY * 0.52, scaleY: (op.scaleY ?? 1) * 0.81 };
  }
  return op;
}
