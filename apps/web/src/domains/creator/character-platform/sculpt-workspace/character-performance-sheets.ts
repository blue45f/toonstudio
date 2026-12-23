// 촬영 순서를 보존해 작업실에서 항목의 정렬·추천 순서를 바꿔도 같은 칸을 가리킨다.
// 원본 검증과 다시 촬영하는 절차는 scripts/generate-character-performance-gallery.mts를 따른다.
const HAND_SHEET = { columns: 4, rows: 4, ids: [
  "hand-pose:relaxed", "hand-pose:open", "hand-pose:fist", "hand-pose:point",
  "hand-pose:peace", "hand-pose:thumbsUp", "hand-pose:holding", "hand-pose:phoneGrip",
  "hand-pose:penGrip", "hand-pose:fingerHeart", "hand-pose:cupGrip", "hand-pose:rockRoll",
  "hand-pose:okSign", "hand-pose:claw", "hand-pose:callMe", "hand-pose:pinch",
] } as const;

export const CHARACTER_PERFORMANCE_SHEETS = {
  "hand-left": HAND_SHEET,
  "hand-right": HAND_SHEET,
  pose: { columns: 8, rows: 9, ids: [
    "pose:ni_weight_left", "pose:ni_weight_right", "pose:ni_calm_front", "pose:ni_open_easy",
    "pose:xp_wave_greeting", "pose:xp_idle_relax", "pose:xp_hands_on_hips", "pose:xp_one_hand_hip",
    "pose:xp_phone_look", "pose:xp_polite_bow", "pose:xp_look_back", "pose:xp_hands_behind",
    "pose:xp_bow_deep", "pose:xp_lean_wall", "pose:xp_side_lean", "pose:xp_sleep_stand",
    "pose:xp_cool_lean", "pose:xp_phone_selfie", "pose:xp_typing", "pose:xp_cooking",
    "pose:xp_reading", "pose:xp_salutation", "pose:xp_present", "pose:xp_wait_line",
    "pose:xp_stretch", "pose:xp_finger_heart", "pose:xp_teary", "pose:xp_chin_rest",
    "pose:xp_propose_kneel", "pose:xp_hold_heart", "pose:xp_blush_cover", "pose:xp_think_chin",
    "pose:xp_laugh", "pose:xp_meditate", "pose:xp_cry", "pose:xp_hug_self",
    "pose:xp_sprint", "pose:xp_guard_up", "pose:xp_kick", "pose:xp_punch",
    "pose:xp_dance", "pose:xp_run", "pose:xp_fist_up", "pose:xp_spin",
    "pose:xp_jump_pose", "pose:xp_sword_ready", "pose:xp_superhero", "pose:xp_angel_wing",
    "pose:xp_fly_pose", "pose:xp_guard", "pose:xp_archer", "pose:xp_sneak",
    "pose:xp_balance", "pose:xp_chair_sit", "pose:xp_kneel", "pose:xp_lying_down",
    "pose:xp_sit_floor", "pose:xp_crouch", "pose:xp_kneel_pray", "pose:xp_sad_sit",
    "pose:xp_double_v", "pose:xp_point_you", "pose:xp_shock_hands", "pose:xp_banzai",
    "pose:xp_shrug", "pose:xp_jump_joy", "pose:xp_point_forward", "pose:xp_thumbs_up",
    "pose:xp_shock", "pose:xp_victory", "pose:xp_fall_back", "pose:xp_cheer_both",
  ] },
  expression: { columns: 7, rows: 4, ids: [
    "expression:xf_joy", "expression:xf_grin", "expression:xf_sad", "expression:xf_tears",
    "expression:xf_angry", "expression:xf_grudge", "expression:xf_surprised", "expression:xf_blank",
    "expression:xf_shy", "expression:xf_wink", "expression:xf_sleepy", "expression:xf_neutral",
    "expression:xf_determined", "expression:xf_pout", "expression:xf_smirk", "expression:xf_awe",
    "expression:xf_evil", "expression:xf_cry_laugh", "expression:xf_confused", "expression:xf_love",
    "expression:xf_scream", "expression:xf_cool", "expression:xf_focus", "expression:xf_yawn",
    "expression:xf_sassy", "expression:xf_innocent", "expression:xf_serious", "expression:xf_excited",
  ] },
} as const;

/**
 * 격자 그림의 판. 주소가 그대로면 브라우저가 전에 받아 둔 그림을 다시 쓰므로, 그림을 바꾸면 주소에 붙는 이 값도 바꾼다.
 * 바꾼 그림을 `git add`하고 `vrm-rights-derived-assets.test.ts`를 돌리면 새 값을 알려 준다.
 */
export const PERFORMANCE_SHEETS_REVISION = "ef12dc118743";

export const PERFORMANCE_GALLERY_MODELS = [
  "sample-vrm", "shion",
  "shino", "fumi",
  "kage", "vivi",
  "vita", "rubin",
  "ts-vrm-hero-v1-academy-female-blazer", "ts-vrm-hero-v1-academy-male",
  "ts-vrm-hero-v1-action-hunter", "ts-vrm-hero-v1-chibi-mascot",
  "ts-vrm-hero-v1-rofan-duke", "ts-vrm-hero-v1-rofan-empress",
  "ts-vrm-hero-v1-romance-female", "ts-vrm-hero-v1-romance-male",
] as const;

const approved = new Set<string>(PERFORMANCE_GALLERY_MODELS);
export function characterPerformanceStem(id: string) {
  return approved.has(id) ? id.replace(/^ts-vrm-hero-v1-/u, "hero-") : null;
}
