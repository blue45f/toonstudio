/**
 * 1클릭 웹툰 자동완성 장르 프리셋·비트 블루프린트 데이터.
 * 모든 SFX ID는 studio-sfx-presets.ts의 실제 프리셋, 3D 배경 ID는 studio-bg3d-rich-scene-presets-catalog.ts의
 * 실제 배경 세트, GLB 슬러그는 public/models/kwebtoon-hero/manifest.json의 실제 에셋과 일치한다.
 */
import type { StudioWriterRoomSfx } from "../studio-writer-room";

export const ONE_CLICK_AUTOPILOT_CUT_COUNTS = [4, 6, 8] as const;
export type AutopilotCutCount = (typeof ONE_CLICK_AUTOPILOT_CUT_COUNTS)[number];

export type AutopilotGenreId =
  | "rofan"
  | "urban-thriller"
  | "academy-romance"
  | "hunter-action"
  | "modern-drama";

export type AutopilotCameraPreset =
  | "eye-level"
  | "high-angle"
  | "low-angle"
  | "dutch-angle"
  | "over-the-shoulder";

export type AutopilotLightingDna = "day" | "sunset" | "night" | "backlight";

export interface AutopilotStarterPreset {
  readonly id: string;
  readonly label: string;
  readonly genreId: Exclude<AutopilotGenreId, "modern-drama">;
  readonly premise: string;
  readonly heroBgPresetId: string;
  readonly heroBgPresetLabel: string;
  readonly heroGlbAssetSlug: string;
  readonly lightingDna: AutopilotLightingDna;
}

export interface AutopilotBeatTemplate {
  readonly beatLabel: string;
  readonly actionLead: string;
  readonly speakerRole: "lead" | "counter";
  readonly emotion: string;
  readonly line: string;
  readonly secondaryLine?: { readonly role: "lead" | "counter"; readonly emotion: string; readonly line: string };
  readonly sfxId: string;
  readonly sfxEmphasis: StudioWriterRoomSfx["style"]["emphasis"];
  readonly sfxScale: StudioWriterRoomSfx["style"]["scale"];
  readonly camera: AutopilotCameraPreset;
  readonly lightingOverride?: AutopilotLightingDna;
  readonly scrollGapPx: number;
  readonly tension: number;
}

export interface AutopilotGenreBlueprint {
  readonly genreLabel: string;
  readonly titlePrefix: string;
  readonly defaultSpeakers: readonly [string, string];
  readonly heroBgPresetId: string;
  readonly heroBgPresetLabel: string;
  readonly heroGlbAssetSlug: string;
  readonly lightingDna: AutopilotLightingDna;
  readonly beats: readonly AutopilotBeatTemplate[];
}

export const AUTOPILOT_CAMERA_LABELS: Record<AutopilotCameraPreset, string> = {
  "eye-level": "눈높이 샷",
  "high-angle": "하이 앵글",
  "low-angle": "로우 앵글",
  "dutch-angle": "더치 앵글",
  "over-the-shoulder": "어깨너머 샷",
};

export const AUTOPILOT_LIGHTING_LABELS: Record<AutopilotLightingDna, string> = {
  day: "주광 (Day)",
  sunset: "노을 (Sunset)",
  night: "야간 (Night)",
  backlight: "역광 (Backlight)",
};

export const ONE_CLICK_AUTOPILOT_STARTERS: readonly AutopilotStarterPreset[] = [
  {
    id: "rofan-first-meeting",
    label: "로판 첫 만남",
    genreId: "rofan",
    premise: "회귀한 공작 영애가 황궁 대연회장에서 자신을 처형했던 북부 대공과 처음 눈을 마주친다.",
    heroBgPresetId: "rofan-imperial-banquet",
    heroBgPresetLabel: "로판 황궁 대연회장",
    heroGlbAssetSlug: "rofan-imperial-arch-chandelier",
    lightingDna: "backlight",
  },
  {
    id: "seoul-alley-chase",
    label: "현대 서울 골목 추격",
    genreId: "urban-thriller",
    premise: "비 내리는 서울 네온 골목에서 기억을 잃은 형사가 정체불명의 추격자를 피해 막다른 계단으로 내달린다.",
    heroBgPresetId: "seoul-neon-alley",
    heroBgPresetLabel: "서울 야경 네온 골목",
    heroGlbAssetSlug: "seoul-alley-vending-corner",
    lightingDna: "night",
  },
  {
    id: "academy-rooftop-confession",
    label: "학원 옥상 고백",
    genreId: "academy-romance",
    premise: "졸업을 앞둔 노을 진 학교 옥상에서 3년 동안 숨겨둔 비밀 편지를 건네는 순간 종소리가 울린다.",
    heroBgPresetId: "academy-sunset-rooftop",
    heroBgPresetLabel: "학원 노을 옥상",
    heroGlbAssetSlug: "seoul-rooftop-cafe-terrace",
    lightingDna: "sunset",
  },
  {
    id: "hunter-awakening",
    label: "헌터 각성",
    genreId: "hunter-action",
    premise: "붕괴 직전의 지하철 던전 한복판에서 최하급 짐꾼이 고대 청옥검의 부름을 받아 S급으로 각성한다.",
    heroBgPresetId: "cyber-subway-platform",
    heroBgPresetLabel: "사이버 지하철 승강장",
    heroGlbAssetSlug: "murim-jade-sword-altar",
    lightingDna: "night",
  },
];

export const AUTOPILOT_GENRE_BLUEPRINTS: Record<AutopilotGenreId, AutopilotGenreBlueprint> = {
  rofan: {
    genreLabel: "로판 · 회귀",
    titlePrefix: "1화 · 황궁의 첫 시선",
    defaultSpeakers: ["세라", "카엘"],
    heroBgPresetId: "rofan-imperial-banquet",
    heroBgPresetLabel: "로판 황궁 대연회장",
    heroGlbAssetSlug: "rofan-imperial-arch-chandelier",
    lightingDna: "backlight",
    beats: [
      { beatLabel: "공간 전경", actionLead: "샹들리에 빛이 쏟아지는 대연회장 입구에 주인공이 멈춰 선다", speakerRole: "lead", emotion: "긴장", line: "이번 생에서는 절대 같은 끝을 맞지 않아.", sfxId: "sfx-sarak", sfxEmphasis: "quiet", sfxScale: "small", camera: "high-angle", scrollGapPx: 72, tension: 36 },
      { beatLabel: "시선 교차", actionLead: "인파 너머로 북부 대공의 차가운 시선이 단번에 꽂힌다", speakerRole: "counter", emotion: "경계", line: "처음 뵙는 분인데, 날 아는 눈빛이군요.", sfxId: "sfx-dugun", sfxEmphasis: "normal", sfxScale: "medium", camera: "over-the-shoulder", scrollGapPx: 96, tension: 48 },
      { beatLabel: "거리 좁힘", actionLead: "대공이 술잔을 내려놓고 대리석 바닥을 가로질러 다가온다", speakerRole: "lead", emotion: "결심", line: "기억하실 필요 없어요. 오늘 계약만 성사되면 충분하니까.", sfxId: "sfx-banjjak", sfxEmphasis: "quiet", sfxScale: "small", camera: "eye-level", scrollGapPx: 88, tension: 56 },
      { beatLabel: "감정 압박", actionLead: "대공의 손이 주인공의 손목 직전에서 멈추며 낮은 숨결이 스친다", speakerRole: "counter", emotion: "흥미", line: "공작가의 영애가 왜 내 목숨을 구할 조건을 내거는 거지?", sfxId: "sfx-heumchit", sfxEmphasis: "normal", sfxScale: "medium", camera: "dutch-angle", scrollGapPx: 120, tension: 68 },
      { beatLabel: "단서 투하", actionLead: "주인공이 품에서 미래의 암살 날짜가 적힌 밀봉 서신을 꺼낸다", speakerRole: "lead", emotion: "단호", line: "사흘 뒤 자정, 황궁 서쪽 정원에서 각하를 노릴 자들의 명단이에요.", sfxId: "sfx-cheolleong", sfxEmphasis: "normal", sfxScale: "medium", camera: "eye-level", lightingOverride: "night", scrollGapPx: 140, tension: 76 },
      { beatLabel: "권력 역전", actionLead: "연회장 음악이 멎은 듯 정적이 내려앉고 대공의 눈동자가 흔들린다", speakerRole: "counter", emotion: "동요", line: "그 이름을… 대체 어디서 알아냈지?", sfxId: "sfx-goyo", sfxEmphasis: "quiet", sfxScale: "medium", camera: "over-the-shoulder", scrollGapPx: 180, tension: 84 },
      { beatLabel: "숨 고르기", actionLead: "역광 속 두 사람의 실루엣이 길게 겹치며 한 박자 침묵이 흐른다", speakerRole: "lead", emotion: "냉정", line: "믿지 않으셔도 좋아요. 단, 내일 아침엔 늦을 겁니다.", sfxId: "sfx-jeongmak", sfxEmphasis: "quiet", sfxScale: "small", camera: "high-angle", lightingOverride: "backlight", scrollGapPx: 220, tension: 90 },
      { beatLabel: "클리프행어", actionLead: "대공이 무릎을 꿇듯 시선을 맞추며 주인공의 손등에 입을 맞춘다", speakerRole: "counter", emotion: "선언", line: "좋아. 그 거래, 내 이름 전부를 걸고 받지.", secondaryLine: { role: "lead", emotion: "충격", line: "…예상보다 훨씬 위험한 선택을 해버렸어." }, sfxId: "sfx-dudung", sfxEmphasis: "strong", sfxScale: "large", camera: "low-angle", lightingOverride: "backlight", scrollGapPx: 260, tension: 95 },
    ],
  },
  "urban-thriller": {
    genreLabel: "현대 · 느와르 추격",
    titlePrefix: "1화 · 빗속의 네온 골목",
    defaultSpeakers: ["도윤", "추격자"],
    heroBgPresetId: "seoul-neon-alley",
    heroBgPresetLabel: "서울 야경 네온 골목",
    heroGlbAssetSlug: "seoul-alley-vending-corner",
    lightingDna: "night",
    beats: [
      { beatLabel: "도입 훅", actionLead: "네온 반사가 일렁이는 젖은 골목 바닥을 주인공의 구두가 박차고 지나간다", speakerRole: "lead", emotion: "다급", line: "골목 끝까지 50미터… 숨을 돌릴 틈이 없어.", sfxId: "sfx-hududuk", sfxEmphasis: "normal", sfxScale: "medium", camera: "high-angle", scrollGapPx: 80, tension: 42 },
      { beatLabel: "추격 포착", actionLead: "자판기 불빛 뒤로 검은 우비를 쓴 그림자가 골목 모퉁이를 돈다", speakerRole: "counter", emotion: "냉혈", line: "그 메모리 칩만 넘기면 여기서 끝내 주지.", sfxId: "sfx-tadak", sfxEmphasis: "normal", sfxScale: "medium", camera: "over-the-shoulder", scrollGapPx: 96, tension: 54 },
      { beatLabel: "기억의 파편", actionLead: "주인공이 젖은 벽을 짚고 멈칫하며 지갑 속 찢긴 경찰 배지를 내려다본다", speakerRole: "lead", emotion: "혼란", line: "왜 이 골목 구조가 머릿속에 그대로 남아 있는 거지?", sfxId: "sfx-cheolleong", sfxEmphasis: "normal", sfxScale: "medium", camera: "eye-level", scrollGapPx: 112, tension: 62 },
      { beatLabel: "막다른 위기", actionLead: "기울어진 카메라 구도로 좁아지는 철제 계단과 빗줄기가 주인공을 압박한다", speakerRole: "lead", emotion: "긴박", line: "젠장, 옥상 문이 잠겨 있잖아!", sfxId: "sfx-hwik", sfxEmphasis: "strong", sfxScale: "medium", camera: "dutch-angle", scrollGapPx: 132, tension: 74 },
      { beatLabel: "접근 압박", actionLead: "계단 아래에서 금속 배트가 난간을 긁으며 천천히 올라온다", speakerRole: "counter", emotion: "압박", line: "형사님, 스스로 지운 기억을 왜 다시 들추십니까.", sfxId: "sfx-ossak", sfxEmphasis: "normal", sfxScale: "medium", camera: "low-angle", scrollGapPx: 164, tension: 82 },
      { beatLabel: "반격 준비", actionLead: "주인공이 난간 너머 비상 사다리를 확인하고 숨을 길게 들이쉰다", speakerRole: "lead", emotion: "각오", line: "내가 지웠다면, 돌려받을 이유도 내 손에 있겠지.", sfxId: "sfx-jirit", sfxEmphasis: "normal", sfxScale: "medium", camera: "eye-level", scrollGapPx: 184, tension: 86 },
      { beatLabel: "정적 전환", actionLead: "가로등이 한 번 깜빡이며 추격자의 얼굴이 네온빛에 드러난다", speakerRole: "lead", emotion: "경악", line: "잠깐… 너, 내 파트너였잖아.", sfxId: "sfx-goyo", sfxEmphasis: "quiet", sfxScale: "small", camera: "over-the-shoulder", lightingOverride: "backlight", scrollGapPx: 230, tension: 91 },
      { beatLabel: "클리프행어", actionLead: "주인공이 비상 사다리로 몸을 던지며 빗속 공중으로 도약한다", speakerRole: "counter", emotion: "경고", line: "진실을 여는 순간, 넌 두 번 죽게 돼!", secondaryLine: { role: "lead", emotion: "결의", line: "그렇다면 오늘 밤 끝까지 확인해 주지." }, sfxId: "sfx-kwang", sfxEmphasis: "strong", sfxScale: "large", camera: "low-angle", scrollGapPx: 270, tension: 96 },
    ],
  },
  "academy-romance": {
    genreLabel: "학원 · 청춘 로맨스",
    titlePrefix: "1화 · 노을 진 옥상의 편지",
    defaultSpeakers: ["하늘", "서준"],
    heroBgPresetId: "academy-sunset-rooftop",
    heroBgPresetLabel: "학원 노을 옥상",
    heroGlbAssetSlug: "seoul-rooftop-cafe-terrace",
    lightingDna: "sunset",
    beats: [
      { beatLabel: "노을 도입", actionLead: "주황빛 노을이 깔린 옥상 철망 너머로 바람에 교복 자락이 흩날린다", speakerRole: "lead", emotion: "설렘", line: "오늘이 지나면 정말 말할 기회가 사라질 것 같았어.", sfxId: "sfx-hwing", sfxEmphasis: "quiet", sfxScale: "medium", camera: "high-angle", scrollGapPx: 84, tension: 34 },
      { beatLabel: "시선 마주침", actionLead: "난간에 기대 있던 상대가 고개를 돌려 주인공을 바라본다", speakerRole: "counter", emotion: "의아", line: "하교 시간 지났는데 왜 옥상으로 불렀어?", sfxId: "sfx-dugun", sfxEmphasis: "normal", sfxScale: "medium", camera: "over-the-shoulder", scrollGapPx: 96, tension: 46 },
      { beatLabel: "소품 클로즈업", actionLead: "주인공이 꾹 쥐고 있던 구겨진 편지 봉투를 두 손으로 내민다", speakerRole: "lead", emotion: "떨림", line: "3년 전 입학식 때부터… 계속 네게 주고 싶었던 거야.", sfxId: "sfx-sarak", sfxEmphasis: "quiet", sfxScale: "small", camera: "eye-level", scrollGapPx: 112, tension: 58 },
      { beatLabel: "돌발 변수", actionLead: "갑자기 교내 하교 종소리가 울려 퍼지며 편지가 바람에 살짝 뜬다", speakerRole: "counter", emotion: "당황", line: "어, 잠깐! 바람에 날아간다!", sfxId: "sfx-hwik", sfxEmphasis: "normal", sfxScale: "medium", camera: "dutch-angle", scrollGapPx: 128, tension: 68 },
      { beatLabel: "손끝 접촉", actionLead: "편지를 동시에 잡으려던 두 사람의 손등이 노을빛 아래 포개진다", speakerRole: "lead", emotion: "부끄러움", line: "미안… 지금 안 읽어도 괜찮아.", sfxId: "sfx-dugun", sfxEmphasis: "strong", sfxScale: "medium", camera: "eye-level", lightingOverride: "backlight", scrollGapPx: 160, tension: 78 },
      { beatLabel: "침묵의 여운", actionLead: "상대가 편지 봉투를 소중히 쥔 채 잠시 말없이 하늘을 바라본다", speakerRole: "counter", emotion: "진심", line: "사실 나도 3년 내내 기다리고 있었거든.", sfxId: "sfx-goyo", sfxEmphasis: "quiet", sfxScale: "small", camera: "over-the-shoulder", scrollGapPx: 200, tension: 84 },
      { beatLabel: "반전 단서", actionLead: "상대가 주머니에서 똑같은 색의 낡은 봉투 하나를 꺼내 보여준다", speakerRole: "lead", emotion: "놀람", line: "설마… 그건 내가 잃어버린 줄 알았던—", sfxId: "sfx-banjjak", sfxEmphasis: "normal", sfxScale: "medium", camera: "high-angle", scrollGapPx: 224, tension: 89 },
      { beatLabel: "클리프행어", actionLead: "노을 역광 속에서 상대가 환하게 웃으며 한 걸음 다가선다", speakerRole: "counter", emotion: "고백", line: "답장은 편지 말고, 지금 직접 들어줄래?", secondaryLine: { role: "lead", emotion: "설렘", line: "…응, 들을게." }, sfxId: "sfx-dudung", sfxEmphasis: "strong", sfxScale: "large", camera: "low-angle", lightingOverride: "backlight", scrollGapPx: 260, tension: 94 },
    ],
  },
  "hunter-action": {
    genreLabel: "헌터 · 각성 액션",
    titlePrefix: "1화 · 승강장 던전의 각성",
    defaultSpeakers: ["진우", "시스템"],
    heroBgPresetId: "cyber-subway-platform",
    heroBgPresetLabel: "사이버 지하철 승강장",
    heroGlbAssetSlug: "murim-jade-sword-altar",
    lightingDna: "night",
    beats: [
      { beatLabel: "붕괴 전경", actionLead: "금 간 지하철 승강장 스크린도어 너머로 붉은 마력 균열이 번쩍인다", speakerRole: "lead", emotion: "절박", line: "퇴로가 완전히 막혔어… 파티원들은 벌써 철수했는데!", sfxId: "sfx-kkwajik", sfxEmphasis: "strong", sfxScale: "medium", camera: "high-angle", scrollGapPx: 80, tension: 46 },
      { beatLabel: "위협 접근", actionLead: "어둠 속에서 거대한 그림자가 플랫폼 기둥을 부수며 다가온다", speakerRole: "counter", emotion: "경고", line: "[경고] 생존 확률 0.4%. 개체 붕괴까지 10초.", sfxId: "sfx-kwang", sfxEmphasis: "strong", sfxScale: "large", camera: "low-angle", scrollGapPx: 104, tension: 58 },
      { beatLabel: "유물 발견", actionLead: "바닥 균열 한복판에 꽂힌 청옥검이 푸른 공명음을 낸다", speakerRole: "lead", emotion: "놀람", line: "저 검… 방금 내 이름을 부른 건가?", sfxId: "sfx-jirit", sfxEmphasis: "normal", sfxScale: "medium", camera: "over-the-shoulder", scrollGapPx: 112, tension: 66 },
      { beatLabel: "절체절명", actionLead: "기울어진 앵글 속 무너지는 천장 파편을 뚫고 주인공이 제단으로 몸을 날린다", speakerRole: "lead", emotion: "악착", line: "여기서 끝날 순 없어! 잡는다!", sfxId: "sfx-hwik", sfxEmphasis: "strong", sfxScale: "medium", camera: "dutch-angle", scrollGapPx: 136, tension: 76 },
      { beatLabel: "각성 점화", actionLead: "손잡이를 쥔 순간 청옥빛 룬 문양이 플랫폼 바닥 전체로 폭발하듯 퍼진다", speakerRole: "counter", emotion: "각성", line: "[알림] 숨겨진 계승자 확인. 등급 재측정을 시작합니다.", sfxId: "sfx-banjjak", sfxEmphasis: "strong", sfxScale: "large", camera: "eye-level", lightingOverride: "backlight", scrollGapPx: 168, tension: 84 },
      { beatLabel: "파동 폭발", actionLead: "압도적인 마력 충격파가 승강장 유리 파편을 공중에 정지시킨다", speakerRole: "lead", emotion: "각성", line: "몸 안의 모든 감각이… 완전히 달라졌어.", sfxId: "sfx-kwakwang", sfxEmphasis: "strong", sfxScale: "large", camera: "low-angle", scrollGapPx: 204, tension: 90 },
      { beatLabel: "정적 응시", actionLead: "멈춘 파편 사이로 주인공의 눈동자에 푸른 검기가 서린다", speakerRole: "counter", emotion: "확정", line: "[최종 판정] S급 고유 스킬 〈청옥 절단〉 해방 완료.", sfxId: "sfx-goyo", sfxEmphasis: "quiet", sfxScale: "medium", camera: "over-the-shoulder", lightingOverride: "backlight", scrollGapPx: 240, tension: 93 },
      { beatLabel: "클리프행어", actionLead: "청옥검을 치켜든 주인공이 괴수를 향해 첫 검격을 그어 내린다", speakerRole: "lead", emotion: "선언", line: "이제부터 사냥은 내가 시작한다.", secondaryLine: { role: "counter", emotion: "경보", line: "[긴급] 던전 최심부 보스가 각성 파동에 응답했습니다." }, sfxId: "sfx-dudung", sfxEmphasis: "strong", sfxScale: "large", camera: "low-angle", scrollGapPx: 280, tension: 97 },
    ],
  },
  "modern-drama": {
    genreLabel: "현대 · 드라마",
    titlePrefix: "1화 · 균열이 시작된 오후",
    defaultSpeakers: ["지안", "현우"],
    heroBgPresetId: "sunlit-atelier-cafe",
    heroBgPresetLabel: "햇살 아틀리에 카페",
    heroGlbAssetSlug: "seoul-rooftop-cafe-terrace",
    lightingDna: "day",
    beats: [
      { beatLabel: "공간 도입", actionLead: "오후 햇살이 비치는 창가 자리에서 주인공이 메모를 바라본다", speakerRole: "lead", emotion: "집중", line: "모든 건 오늘 이 자리에서 다시 시작돼.", sfxId: "sfx-knock", sfxEmphasis: "quiet", sfxScale: "small", camera: "high-angle", scrollGapPx: 76, tension: 35 },
      { beatLabel: "인물 등장", actionLead: "출입문 종소리와 함께 예상치 못한 인물이 마주 앉는다", speakerRole: "counter", emotion: "차분", line: "오랜만이네. 연락 없이 부른 이유가 있을 텐데.", sfxId: "sfx-heumchit", sfxEmphasis: "normal", sfxScale: "medium", camera: "over-the-shoulder", scrollGapPx: 96, tension: 48 },
      { beatLabel: "핵심 제시", actionLead: "주인공이 테이블 위로 결정적인 기록을 천천히 밀어 놓는다", speakerRole: "lead", emotion: "단호", line: "이 날짜에 무슨 일이 있었는지, 이제는 말해 줘야겠어.", sfxId: "sfx-sarak", sfxEmphasis: "quiet", sfxScale: "small", camera: "eye-level", scrollGapPx: 112, tension: 60 },
      { beatLabel: "갈등 점화", actionLead: "상대의 표정이 굳으며 찻잔을 잡은 손끝이 미세하게 떨린다", speakerRole: "counter", emotion: "압박", line: "그건 덮어 두기로 약속한 일 아니었나.", sfxId: "sfx-cheolleong", sfxEmphasis: "normal", sfxScale: "medium", camera: "dutch-angle", scrollGapPx: 132, tension: 72 },
      { beatLabel: "감정 충돌", actionLead: "주인공이 시선을 피하지 않고 상대의 눈을 정면으로 응시한다", speakerRole: "lead", emotion: "결연", line: "숨길수록 더 많은 사람이 다친다는 걸 알고 있잖아.", sfxId: "sfx-jirit", sfxEmphasis: "normal", sfxScale: "medium", camera: "eye-level", lightingOverride: "sunset", scrollGapPx: 164, tension: 80 },
      { beatLabel: "숨 고르기", actionLead: "창밖 노을빛이 길게 들어오며 두 사람 사이에 팽팽한 정적이 흐른다", speakerRole: "counter", emotion: "망설임", line: "정말 끝까지 감당할 수 있겠어?", sfxId: "sfx-goyo", sfxEmphasis: "quiet", sfxScale: "small", camera: "over-the-shoulder", lightingOverride: "sunset", scrollGapPx: 204, tension: 86 },
      { beatLabel: "결정적 한마디", actionLead: "상대가 휴대폰 화면 속 숨겨진 사진 한 장을 돌려 보여준다", speakerRole: "lead", emotion: "충격", line: "이건… 어젯밤 찍힌 거잖아.", sfxId: "sfx-ossak", sfxEmphasis: "normal", sfxScale: "medium", camera: "high-angle", scrollGapPx: 232, tension: 91 },
      { beatLabel: "클리프행어", actionLead: "두 사람이 동시에 자리에서 일어나며 다음 사건을 예고한다", speakerRole: "lead", emotion: "결단", line: "지금 당장 그곳으로 가야 해.", secondaryLine: { role: "counter", emotion: "경고", line: "늦으면 아무것도 남지 않을 거야." }, sfxId: "sfx-dudung", sfxEmphasis: "strong", sfxScale: "large", camera: "low-angle", lightingOverride: "backlight", scrollGapPx: 260, tension: 95 },
    ],
  },
};
