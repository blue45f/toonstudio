// 포즈 시트를 다시 촬영할 때 각 보고서에서 stand-in으로 기록된 칸만 시트 이름별로 갱신한다.
// 루미의 예시는 해당 모델의 시트에 들어 있으므로 루미 시트를 따로 불러오지 않는다.
export const CHARACTER_POSE_STAND_INS: Readonly<Record<string, readonly string[]>> = {
  kage: ["pose:xp_sad_sit"],
  rubin: ["pose:xp_sit_floor", "pose:xp_sad_sit"],
  shino: ["pose:xp_meditate"],
  shion: ["pose:xp_meditate"],
  vivi: ["pose:xp_meditate", "pose:xp_sit_floor", "pose:xp_sad_sit"],
  "hero-academy-female-blazer": ["pose:xp_meditate"],
  "hero-romance-female": ["pose:xp_meditate"],
};
