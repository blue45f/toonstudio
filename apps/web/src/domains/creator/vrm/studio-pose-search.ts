/** 작업실과 고급 편집기의 검색어다. 원고에는 프리셋 ID만 남긴다. */
const POSE_ALIASES = new Map<string, readonly string[]>([
  ["xp_wave_greeting", ["손 인사", "손 흔들기", "안녕"]],
  ["xp_hands_on_hips", ["양손 허리 짚기", "두 손 허리 짚기"]],
  ["xp_one_hand_hip", ["한손 허리 짚기"]],
  ["xp_side_lean", ["옆 기대"]],
  ["xp_think_chin", ["턱 고개", "턱에 손 대기", "턱 짚기"]],
  ["xp_chin_rest", ["고민", "턱 받치기", "턱을 괴고 생각"]],
  ["xp_thumbs_up", ["따봉", "좋아요", "엄지 올리기", "엄지손가락"]],
  ["xp_finger_heart", ["손가락 하트", "핑거 하트"]],
  ["xp_double_v", ["브이 사인", "피스", "더블 브이"]],
  ["xp_victory", ["승리 V", "브이 사인", "피스"]],
  ["peace", ["브이 사인", "피스"]],
  ["xp_chair_sit", ["의자에 앉기", "의자에 앉은 자세"]],
  ["xp_sit_floor", ["바닥에 앉기", "무릎 세워 앉기"]],
  ["xp_sad_sit", ["무릎 안고 앉기"]],
  ["xp_meditate", ["양반다리 명상", "양반다리로 앉기", "바닥에 앉기", "좌식"]],
  ["xp_sprint", ["전력 달리기", "뛰기"]],
  ["xp_run", ["뛰기"]],
  // 화면을 내려다보거나 셀카를 찍을 때는 전화기를 귀에 대지 않는다.
  ["xp_phone_look", ["휴대전화 보기", "핸드폰 보기", "휴대폰 보기", "문자 확인"]],
  ["xp_phone_selfie", ["휴대전화 셀카", "핸드폰 셀카", "휴대폰 셀카"]],
  ["phone", ["전화 받기", "휴대전화 통화", "통화 중"]],
]);

/** 띄어쓰기를 생략한 입력도 찾되 서로 다른 필드의 끝과 시작은 이어 붙이지 않는다. */
export function studioPoseSearchTerms(pose: { readonly id: string; readonly label: string; readonly tone?: string }) {
  const fields = [pose.label, pose.tone ?? "", ...(POSE_ALIASES.get(pose.id) ?? [])];
  return fields.flatMap(field => {
    const compact = field.replace(/\s+/gu, "");
    return compact !== field && /[가-힣]/u.test(field) ? [field, compact] : [field];
  });
}
