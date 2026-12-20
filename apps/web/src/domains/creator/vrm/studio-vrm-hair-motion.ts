/** 불러온 모델의 관절별 값을 기준으로 한 배율이다. 100%는 문서에 쓰지 않는다. */
export const HAIR_MOTION_KEYS = ["motionStiffness", "motionGravity", "motionDrag"] as const;
export type AvatarForgeHairMotion = Partial<Record<typeof HAIR_MOTION_KEYS[number], number>>;

export function sanitizeHairMotion(raw: Readonly<Record<string, unknown>>): AvatarForgeHairMotion {
  const motion: AvatarForgeHairMotion = {};
  for (const key of HAIR_MOTION_KEYS) {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value) && value !== 1) {
      motion[key] = Math.max(0, Math.min(2, value));
    }
  }
  return motion;
}
