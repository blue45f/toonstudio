import { EXPRESSION_PRESETS, EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../../studio-pose-presets";
import { studioPoseSearchTerms } from "../../vrm/studio-pose-search";
import type { StudioExpressionPreset, StudioPosePreset } from "../../studio-pose-presets";
import type {
  CharacterCapabilityRequirement, CharacterGenreTag, CharacterHandPoseType, CharacterSlotEntry,
} from "./character-sculpt-contract";
import { entry, HUMANOID, MODEL_LOADED } from "./character-sculpt-catalog-entry";

/* -------------------------------------------------------------------------- */
/* expression                                                                  */
/* -------------------------------------------------------------------------- */

const EXPRESSION_FLAVOR: Readonly<Record<string, { readonly tags: readonly CharacterGenreTag[]; readonly keywords: readonly string[]; readonly featured?: boolean }>> = {
  xf_joy: { tags: ["romance", "daily"], keywords: ["joy", "happy", "smile"], featured: true },
  xf_grin: { tags: ["comedy", "school"], keywords: ["grin", "laugh"] },
  xf_sad: { tags: ["romance"], keywords: ["sad"], featured: true },
  xf_tears: { tags: ["romance"], keywords: ["tears", "cry"] },
  xf_angry: { tags: ["action"], keywords: ["angry", "mad"], featured: true },
  xf_grudge: { tags: ["comedy"], keywords: ["grudge", "annoyed"] },
  xf_surprised: { tags: ["comedy", "daily"], keywords: ["surprised", "shock"], featured: true },
  xf_blank: { tags: ["comedy"], keywords: ["blank", "dazed"] },
  xf_shy: { tags: ["romance", "school"], keywords: ["shy", "blush"], featured: true },
  xf_wink: { tags: ["romance", "comedy"], keywords: ["wink"], featured: true },
  xf_sleepy: { tags: ["daily"], keywords: ["sleepy", "tired"] },
  xf_neutral: { tags: ["daily"], keywords: ["neutral", "reset", "default", "기본"] },
  xf_determined: { tags: ["action"], keywords: ["determined", "resolve"] },
  xf_pout: { tags: ["romance", "comedy"], keywords: ["pout", "sulky"] },
  xf_smirk: { tags: ["noir"], keywords: ["smirk", "confident"] },
  xf_awe: { tags: ["fantasy"], keywords: ["awe", "wow"] },
  xf_evil: { tags: ["noir", "fantasy"], keywords: ["evil", "villain"] },
  xf_cry_laugh: { tags: ["comedy"], keywords: ["lol", "cry laugh"] },
  xf_confused: { tags: ["comedy"], keywords: ["confused"] },
  xf_love: { tags: ["romance"], keywords: ["love", "heart eyes"] },
  xf_scream: { tags: ["action", "noir"], keywords: ["scream", "fear"] },
  xf_cool: { tags: ["modern"], keywords: ["cool", "chill"] },
  xf_focus: { tags: ["modern", "school"], keywords: ["focus", "concentrate"] },
  xf_yawn: { tags: ["daily"], keywords: ["yawn"] },
  xf_sassy: { tags: ["modern"], keywords: ["sassy", "proud"] },
  xf_innocent: { tags: ["romance"], keywords: ["innocent", "puppy eyes"] },
  xf_serious: { tags: ["noir"], keywords: ["serious"] },
  xf_excited: { tags: ["comedy", "school"], keywords: ["excited", "starry eyes"] },
};

function expressionRequirement(preset: StudioExpressionPreset): readonly CharacterCapabilityRequirement[] {
  const names = Object.keys(preset.weights).filter((name) => (preset.weights[name] ?? 0) > 0);
  return names.length > 0 ? [{ kind: "expression", names }] : MODEL_LOADED;
}

export function buildExpressionEntries(): CharacterSlotEntry[] {
  return EXPRESSION_PRESETS.map((preset, index) => {
    const flavor = EXPRESSION_FLAVOR[preset.id] ?? { tags: ["daily"] as const, keywords: [preset.id] };
    return entry("expression", index, {
      name: preset.id,
      label: preset.label,
      labelEn: preset.id.replace(/^xf_/u, "").replace(/_/gu, " "),
      hint: preset.tone.slice(0, 40),
      tags: flavor.tags,
      keywords: [preset.label, preset.tone, ...Object.keys(preset.weights), ...flavor.keywords],
      preview: { kind: "expression", emoji: preset.emoji, weights: Object.freeze({ ...preset.weights }) },
      apply: { kind: "expression", presetId: preset.id },
      requires: expressionRequirement(preset),
      exportLayer: "face",
      featured: flavor.featured,
    });
  });
}

/* -------------------------------------------------------------------------- */
/* pose                                                                        */
/* -------------------------------------------------------------------------- */

export type CharacterPoseGroupId = "daily" | "emotion" | "action" | "sitting" | "reaction";

/** Shelf sections for the pose slot; `order` bands keep each group contiguous. */
export const CHARACTER_POSE_GROUPS: readonly { readonly id: CharacterPoseGroupId; readonly label: string; readonly orderBase: number }[] = Object.freeze([
  { id: "daily", label: "일상", orderBase: 100 },
  { id: "emotion", label: "감정", orderBase: 200 },
  { id: "action", label: "액션", orderBase: 300 },
  { id: "sitting", label: "앉기/눕기", orderBase: 400 },
  { id: "reaction", label: "리액션", orderBase: 500 },
]);

const POSE_GROUP_TAGS: Readonly<Record<CharacterPoseGroupId, readonly CharacterGenreTag[]>> = {
  daily: ["daily"],
  emotion: ["romance"],
  action: ["action"],
  sitting: ["daily"],
  reaction: ["comedy"],
};

const POSE_GROUP_KEYWORDS: Readonly<Record<CharacterPoseGroupId, readonly string[]>> = {
  daily: ["일상", "daily", "idle", "stand"],
  emotion: ["감정", "emotion"],
  action: ["액션", "action"],
  sitting: ["앉기", "눕기", "sit", "lie"],
  reaction: ["리액션", "reaction"],
};

const POSE_FLAVOR: Readonly<Record<string, { readonly group: CharacterPoseGroupId; readonly tags?: readonly CharacterGenreTag[]; readonly keywords: readonly string[]; readonly featured?: boolean }>> = {
  ni_weight_left: { group: "daily", keywords: ["natural", "idle"], featured: true },
  ni_weight_right: { group: "daily", keywords: ["natural", "idle"] },
  ni_calm_front: { group: "daily", keywords: ["natural", "idle", "front"] },
  ni_open_easy: { group: "daily", keywords: ["natural", "idle", "relaxed"] },
  xp_wave_greeting: { group: "daily", tags: ["daily", "school"], keywords: ["wave", "hello", "greeting"], featured: true },
  xp_idle_relax: { group: "daily", keywords: ["relax", "idle"] },
  xp_hands_on_hips: { group: "daily", tags: ["daily", "action"], keywords: ["hands on hips", "confident"], featured: true },
  xp_one_hand_hip: { group: "daily", keywords: ["hand on hip"] },
  xp_hands_behind: { group: "daily", keywords: ["hands behind", "walk"] },
  xp_look_back: { group: "daily", tags: ["daily", "romance"], keywords: ["look back", "glance"] },
  xp_phone_look: { group: "daily", tags: ["daily", "modern"], keywords: ["phone", "smartphone"] },
  xp_phone_selfie: { group: "daily", tags: ["daily", "modern"], keywords: ["selfie", "phone"] },
  xp_typing: { group: "daily", tags: ["daily", "modern"], keywords: ["typing", "laptop", "work"] },
  xp_cooking: { group: "daily", keywords: ["cooking", "pan"] },
  xp_reading: { group: "daily", tags: ["daily", "school"], keywords: ["reading", "book"] },
  xp_wait_line: { group: "daily", keywords: ["waiting", "queue"] },
  xp_stretch: { group: "daily", keywords: ["stretch", "morning"] },
  xp_lean_wall: { group: "daily", tags: ["daily", "modern"], keywords: ["lean", "wall", "casual"] },
  xp_side_lean: { group: "daily", keywords: ["lean", "relaxed"] },
  xp_cool_lean: { group: "daily", tags: ["daily", "noir"], keywords: ["cool", "lean"] },
  xp_polite_bow: { group: "daily", tags: ["daily", "school"], keywords: ["bow", "polite"] },
  xp_bow_deep: { group: "daily", tags: ["daily", "school"], keywords: ["deep bow", "apology"] },
  xp_salutation: { group: "daily", tags: ["daily", "action"], keywords: ["salute", "military"] },
  xp_present: { group: "daily", tags: ["daily", "modern"], keywords: ["present", "introduce", "show"] },
  xp_sleep_stand: { group: "daily", tags: ["daily", "comedy"], keywords: ["sleepy", "doze"] },
  xp_finger_heart: { group: "emotion", tags: ["romance", "school"], keywords: ["finger heart", "fan service"], featured: true },
  xp_teary: { group: "emotion", keywords: ["teary", "sad"] },
  xp_cry: { group: "emotion", keywords: ["cry", "tears"] },
  xp_blush_cover: { group: "emotion", tags: ["romance", "school"], keywords: ["blush", "shy", "cover"] },
  xp_think_chin: { group: "emotion", tags: ["romance", "modern"], keywords: ["think", "chin", "ponder"] },
  xp_chin_rest: { group: "emotion", tags: ["romance", "daily"], keywords: ["chin rest", "thinking"] },
  xp_hold_heart: { group: "emotion", keywords: ["hand on heart", "sincere"] },
  xp_hug_self: { group: "emotion", tags: ["romance", "noir"], keywords: ["hug self", "cold", "anxious"] },
  xp_propose_kneel: { group: "emotion", keywords: ["propose", "kneel", "confession"] },
  xp_laugh: { group: "emotion", tags: ["romance", "comedy"], keywords: ["laugh", "lol"] },
  xp_meditate: { group: "emotion", tags: ["romance", "fantasy"], keywords: ["meditate", "calm"] },
  xp_sprint: { group: "action", keywords: ["sprint", "dash", "run"], featured: true },
  xp_run: { group: "action", keywords: ["run", "running"] },
  xp_guard_up: { group: "action", keywords: ["guard", "fight", "fists"] },
  xp_guard: { group: "action", keywords: ["guard", "defend"] },
  xp_kick: { group: "action", keywords: ["kick"] },
  xp_punch: { group: "action", keywords: ["punch"] },
  xp_fist_up: { group: "action", tags: ["action", "school"], keywords: ["fist up", "resolve"] },
  xp_sword_ready: { group: "action", tags: ["action", "fantasy"], keywords: ["sword", "stance", "battle"], featured: true },
  xp_archer: { group: "action", tags: ["action", "fantasy"], keywords: ["archer", "bow"] },
  xp_superhero: { group: "action", tags: ["action", "fantasy"], keywords: ["superhero", "hero"] },
  xp_jump_pose: { group: "action", keywords: ["jump", "air"] },
  xp_fly_pose: { group: "action", tags: ["action", "fantasy"], keywords: ["fly", "flight"] },
  xp_spin: { group: "action", tags: ["action", "romance"], keywords: ["spin", "turn"] },
  xp_dance: { group: "action", tags: ["action", "modern"], keywords: ["dance"] },
  xp_sneak: { group: "action", tags: ["action", "noir"], keywords: ["sneak", "stealth"] },
  xp_balance: { group: "action", keywords: ["balance", "one leg"] },
  xp_angel_wing: { group: "action", tags: ["action", "fantasy"], keywords: ["angel", "wings"] },
  xp_chair_sit: { group: "sitting", keywords: ["sit", "chair"], featured: true },
  xp_sit_floor: { group: "sitting", keywords: ["sit", "floor"] },
  xp_kneel: { group: "sitting", tags: ["daily", "school"], keywords: ["kneel"] },
  xp_kneel_pray: { group: "sitting", tags: ["daily", "fantasy"], keywords: ["kneel", "pray"] },
  xp_lying_down: { group: "sitting", keywords: ["lie down", "lying"] },
  xp_sad_sit: { group: "sitting", tags: ["daily", "romance"], keywords: ["sad", "sit"] },
  xp_crouch: { group: "sitting", tags: ["daily", "action"], keywords: ["crouch", "hide"] },
  xp_shock_hands: { group: "reaction", keywords: ["shock", "gasp"] },
  xp_shock: { group: "reaction", keywords: ["shock", "surprise"] },
  xp_shrug: { group: "reaction", keywords: ["shrug", "dunno"] },
  xp_banzai: { group: "reaction", tags: ["comedy", "school"], keywords: ["banzai", "cheer", "arms up"] },
  xp_double_v: { group: "reaction", tags: ["comedy", "school"], keywords: ["double v", "peace", "selfie"] },
  xp_victory: { group: "reaction", tags: ["comedy", "action"], keywords: ["victory", "win"] },
  xp_cheer_both: { group: "reaction", tags: ["comedy", "school"], keywords: ["cheer", "support"] },
  xp_thumbs_up: { group: "reaction", keywords: ["thumbs up", "good"] },
  xp_point_you: { group: "reaction", tags: ["comedy", "action"], keywords: ["point", "you"] },
  xp_point_forward: { group: "reaction", keywords: ["point", "forward", "direct"] },
  xp_jump_joy: { group: "reaction", tags: ["comedy", "school"], keywords: ["jump", "joy"], featured: true },
  xp_fall_back: { group: "reaction", keywords: ["fall", "back", "shock"] },
};

function poseGroupOf(id: string): CharacterPoseGroupId {
  return POSE_FLAVOR[id]?.group ?? "daily";
}

export function buildPoseEntries(): CharacterSlotEntry[] {
  const presets: readonly StudioPosePreset[] = [...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS];
  const counters = new Map<CharacterPoseGroupId, number>();
  return presets.map((preset) => {
    const flavor = POSE_FLAVOR[preset.id];
    const group = poseGroupOf(preset.id);
    const groupMeta = CHARACTER_POSE_GROUPS.find((candidate) => candidate.id === group) ?? CHARACTER_POSE_GROUPS[0]!;
    const index = counters.get(group) ?? 0;
    counters.set(group, index + 1);
    return entry("pose", groupMeta.orderBase + index, {
      name: preset.id,
      label: preset.label,
      labelEn: preset.id.replace(/^(xp|ni)_/u, "").replace(/_/gu, " "),
      hint: preset.tone.slice(0, 40),
      tags: flavor?.tags ?? POSE_GROUP_TAGS[group],
      keywords: [...studioPoseSearchTerms(preset), groupMeta.label, ...POSE_GROUP_KEYWORDS[group], ...(flavor?.keywords ?? [])],
      preview: { kind: "pose", presetId: preset.id, tone: preset.tone },
      apply: { kind: "pose", presetId: preset.id },
      requires: HUMANOID,
      exportLayer: "pose",
      featured: flavor?.featured,
    });
  }).sort((a, b) => a.order - b.order);
}

/* -------------------------------------------------------------------------- */
/* hand-pose                                                                   */
/* -------------------------------------------------------------------------- */

const HAND_POSES: readonly {
  readonly id: CharacterHandPoseType; readonly label: string; readonly labelEn: string; readonly hint: string;
  readonly tags: readonly CharacterGenreTag[]; readonly keywords: readonly string[]; readonly featured?: boolean;
}[] = [
  { id: "relaxed", label: "기본", labelEn: "Relaxed", hint: "힘을 뺀 자연스러운 손", tags: ["daily"], keywords: ["기본", "편안", "relaxed", "default"], featured: true },
  { id: "open", label: "보", labelEn: "Open", hint: "손가락을 다 편 손", tags: ["daily", "comedy"], keywords: ["펴기", "보자기", "open", "paper"], featured: true },
  { id: "fist", label: "주먹", labelEn: "Fist", hint: "꽉 쥔 주먹", tags: ["action"], keywords: ["주먹", "바위", "fist", "rock"], featured: true },
  { id: "point", label: "가리키기", labelEn: "Point", hint: "검지로 가리키기", tags: ["daily", "comedy"], keywords: ["검지", "지목", "point", "index"], featured: true },
  { id: "peace", label: "브이", labelEn: "Peace", hint: "브이 사인", tags: ["school", "comedy"], keywords: ["브이", "피스", "peace", "v sign"], featured: true },
  { id: "thumbsUp", label: "따봉", labelEn: "Thumbs up", hint: "엄지 척", tags: ["daily", "comedy"], keywords: ["엄지", "좋아요", "thumbs up", "like"] },
  { id: "holding", label: "손잡이 쥐기", labelEn: "Grip", hint: "우산처럼 둥근 손잡이를 감싸 쥐어요", tags: ["action", "fantasy"], keywords: ["쥐기", "손잡이", "우산", "grip", "hold", "umbrella"] },
  { id: "phoneGrip", label: "스마트폰", labelEn: "Phone grip", hint: "스마트폰을 쥔 손", tags: ["modern", "daily"], keywords: ["폰", "스마트폰", "phone"] },
  { id: "penGrip", label: "펜 쥐기", labelEn: "Pen grip", hint: "펜·연필을 쥔 손", tags: ["school", "modern"], keywords: ["펜", "연필", "필기", "pen", "pencil"] },
  { id: "fingerHeart", label: "손가락 하트", labelEn: "Finger heart", hint: "엄지와 검지로 만든 하트", tags: ["romance", "school"], keywords: ["하트", "손하트", "finger heart"] },
  { id: "cupGrip", label: "찻잔 잡기", labelEn: "Cup grip", hint: "컵·찻잔을 든 손", tags: ["daily", "romance"], keywords: ["컵", "찻잔", "cup", "mug"] },
  { id: "rockRoll", label: "락/파이팅", labelEn: "Rock on", hint: "검지·새끼손가락을 편 락 사인", tags: ["modern", "action"], keywords: ["락", "파이팅", "rock", "horns"] },
  { id: "okSign", label: "OK 수신호", labelEn: "OK sign", hint: "엄지와 검지로 만든 OK", tags: ["daily", "comedy"], keywords: ["오케이", "ok", "okay"] },
  { id: "claw", label: "할퀴기", labelEn: "Claw", hint: "손톱을 세운 할퀴는 손", tags: ["action", "fantasy"], keywords: ["할퀴기", "발톱", "claw", "scratch"] },
  { id: "callMe", label: "샤카", labelEn: "Shaka", hint: "엄지와 새끼손가락을 편 샤카 사인", tags: ["daily", "comedy"], keywords: ["샤카", "전화", "shaka", "call me", "hang loose"] },
  { id: "pinch", label: "꼬집기", labelEn: "Pinch", hint: "엄지와 검지로 집는 손", tags: ["daily", "school"], keywords: ["꼬집기", "집기", "pinch", "pick"] },
];

export function buildHandPoseEntries(): CharacterSlotEntry[] {
  return HAND_POSES.map((seed, index) => entry("hand-pose", index, {
    name: seed.id,
    label: seed.label,
    labelEn: seed.labelEn,
    hint: seed.hint,
    tags: seed.tags,
    keywords: [seed.label, ...seed.keywords],
    preview: { kind: "hand-pose", poseType: seed.id },
    apply: { kind: "hand-pose", poseType: seed.id },
    requires: HUMANOID,
    exportLayer: "pose",
    featured: seed.featured,
  }));
}
