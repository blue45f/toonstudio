/**
 * Fresh Ideas v3 — 14렌즈(01~14) & 40/60 하이브리드 → 결정론 3컷·4컷 스토리보드 시드 패킷 변환기 (REQ-076 ~ REQ-080).
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/Konva/외부 네트워크/브라우저 KV 무의존).
 * 5대 핵심 렌즈(`역발상·현장 공감·실측 근거·실전 플레이북·히든 디테일`)와 9종 확장 렌즈(`06`~`14`) 및
 * `40/60` 하이브리드 렌즈 각각을 고유 카메라 샷·구도·조명·대사 아크를 갖춘 결정론 3컷 또는 4컷 콘티 시드로 변환하며,
 * 모바일 375px 가독성을 위해 말풍선 대사를 공백 제외 45자 이내로 자동 정제한다.
 * 빈 새 문서(0컷)에서는 `첫 1화 오프닝 3컷 설계 모드`로 안전 폴백하고 미측정 항목에 `[측정 필요]`를 유지한다.
 */

import type { AnyLensId, CoreLensId, ExtendedLensId, KoreanSpeechRegister } from "./fresh-ideas-contracts";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import { formatKoreanRegisterSentence } from "./fresh-ideas-story-seed-bridge";
import {
  EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG,
  FIRST_EPISODE_OPENING_3CUT_MODE_LABEL_KO,
  countEpisodeDialogueChars,
  extractEpisodeTelemetryForFreshIdeas,
  type EpisodeTelemetryMode,
  type EpisodeTelemetrySourceInput,
  type FreshIdeasEpisodeTelemetrySnapshot,
} from "./fresh-ideas-episode-telemetry-adapter";
import {
  parseWebtoonScript,
  seedPanelsFromScript,
  type ParsedScriptDocument,
  type ScriptDialogueKind,
  type SeededScriptCanvasResult,
} from "../lettering/studio-script-to-panels-seed";

export type StoryboardCameraShotCode = "EWS" | "WS" | "MS" | "MCU" | "CU" | "ECU" | "OTS" | "LOW" | "HIGH";
export type StoryboardCutCountOption = 3 | 4;

export const MAX_MOBILE_BALLOON_CHARS = 45;

export const V3_FIVE_LENS_ANGLE_LABELS_KO: Readonly<Record<CoreLensId, string>> = Object.freeze({
  "contrarian-take": "역발상",
  "personal-story-hook": "현장 공감",
  "data-evidence-angle": "실측 근거",
  "practical-playbook": "실전 플레이북",
  "what-they-missed": "히든 디테일",
});

export interface StoryboardSeedCutV3 {
  readonly cutNumber: 1 | 2 | 3 | 4;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly compositionKo: string;
  readonly speakerKo: string | null;
  readonly dialogueKind: ScriptDialogueKind;
  readonly dialogueDraftKo: string;
  readonly dialogueCharacterCount: number;
  readonly mobileBubbleLegible: boolean;
  readonly dialogueBudgetNoteKo: string;
  readonly lightingHintKo: string;
  readonly bg3dGuidanceKo: string;
  readonly actionDirectionKo: string;
}

export interface FreshIdeasThreeCutStoryboardPacket {
  readonly schemaVersion: 3;
  readonly packetId: string;
  readonly cutCountOption: StoryboardCutCountOption;
  readonly sourceTitleKo: string;
  readonly lensId: AnyLensId;
  readonly lensIndexTag: string;
  readonly lensLabelKo: string;
  readonly v3LensAngleKo: string;
  readonly register: KoreanSpeechRegister;
  readonly generationMode: EpisodeTelemetryMode;
  readonly generationModeLabelKo: string;
  readonly telemetry: FreshIdeasEpisodeTelemetrySnapshot;
  readonly telemetryBasisKo: string;
  readonly cuts: readonly StoryboardSeedCutV3[];
  readonly allCutsMobileLegible: boolean;
  readonly scriptText: string;
  readonly parsedScript: ParsedScriptDocument;
  readonly canvasSeed: SeededScriptCanvasResult;
  readonly preservedUrls: readonly string[];
  readonly clipboardMarkdownKo: string;
  readonly summaryKo: string;
}

export interface BuildThreeCutStoryboardSeedInput {
  readonly lens: FreshIdeaLensCardV2;
  readonly telemetry?: FreshIdeasEpisodeTelemetrySnapshot;
  readonly telemetrySource?: EpisodeTelemetrySourceInput | null;
  readonly sourceTitle?: string;
  readonly register?: KoreanSpeechRegister;
  readonly preservedUrls?: readonly string[];
  /** 3컷(기본 웹툰 오프닝·브리지) 또는 4컷(기·승·전·결 인스타툰·숏만화) 선택. 기본값 3. */
  readonly cutCountOption?: StoryboardCutCountOption;
}

interface CutBlueprintTemplate {
  readonly beatRoleKo: string;
  readonly openingBeatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly compositionKo: string;
  readonly lightingHintKo: string;
  readonly speakerKo: string | null;
  readonly dialogueKind: ScriptDialogueKind;
  readonly actionDirectionKo: string;
}

type ThreeCutBlueprint = readonly [CutBlueprintTemplate, CutBlueprintTemplate, CutBlueprintTemplate];

function tpl(
  beatRoleKo: string, openingBeatRoleKo: string, cameraShotCode: StoryboardCameraShotCode,
  compositionKo: string, lightingHintKo: string, speakerKo: string | null,
  dialogueKind: ScriptDialogueKind, actionDirectionKo: string,
): CutBlueprintTemplate {
  return Object.freeze({ beatRoleKo, openingBeatRoleKo, cameraShotCode, compositionKo, lightingHintKo, speakerKo, dialogueKind, actionDirectionKo });
}

const CORE_LENS_BLUEPRINTS: Readonly<Record<CoreLensId, ThreeCutBlueprint>> = Object.freeze({
  "contrarian-take": [
    tpl("통념 제시 컷", "1화 오프닝 · 익숙한 질서 제시", "WS",
      "아이레벨 미디엄 와이드 샷 · 공간 질서와 기존 규칙을 정면 구도로 고정",
      "균일한 중립 주광(5200K) · 명암 대비를 낮춰 평온한 전제 상태 표현",
      null, "narration", "모두가 당연하게 따르는 기존 작업 흐름과 공간 전경 제시"),
    tpl("균열·반전 컷", "1화 오프닝 · 통념 균열 포착", "CU",
      "12도 더치 앵글 클로즈업 · 인물 눈선과 문제 대상을 대각선으로 충돌 배치",
      "측면 하드 키라이트(6200K) + 깊은 그림자 대비로 균열 순간 강조",
      "주인공", "speech", "기존 전제가 어긋나는 결정적 장면에서 인물 표정이 굳는 순간"),
    tpl("역전 선언 컷", "1화 오프닝 · 반전 훅 정지점", "LOW",
      "로우앵글 오버더숄더(OTS) · 전경 실루엣 너머 새 기준선을 향해 시선 확장",
      "강한 역광 림라이트(5600K) + 차가운 전경 섀도로 세로 스크롤 정지점 형성",
      "주인공", "speech", "우선순위를 뒤집는 선언과 함께 다음 장면으로 넘어가는 결정적 자세"),
  ],
  "personal-story-hook": [
    tpl("현장 마찰 도입", "1화 오프닝 · 주인공의 현장 마찰", "MCU",
      "어깨 너머 미디엄 클로즈업(MCU) · 손끝 동작과 작업 현장을 1인칭 시선으로 밀착",
      "창가 자연광(4300K) + 책상 보조등의 따뜻한 색온도 대비로 현장감 조성",
      "주인공", "thought", "마감 직전 반복 마찰에 멈춰 선 주인공의 손과 시선 포착"),
    tpl("감정 정지·전환", "1화 오프닝 · 시선이 멈춘 찰나", "ECU",
      "정면 익스트림 클로즈업(ECU) · 눈동자 반사와 소품 단서만 화면 중앙에 고립",
      "정면 반사광(5800K) 단일 광원 + 주변부 비네팅으로 내면 집중 유도",
      "주인공", "speech", "숨을 고르며 기존 방식의 허점을 처음으로 알아차리는 찰나"),
    tpl("현장 공감 여운", "1화 오프닝 · 첫 결단과 여운", "MS",
      "3/4 미디엄 샷 + 상단 여백 40% · 인물 뒤 공간 깊이를 열어 호흡 정리",
      "사선 노을빛 웜 키라이트(3400K) + 부드러운 쿨 필라이트로 전환감 표현",
      null, "narration", "불필요한 단계를 내려놓고 새 리듬으로 첫 발을 내딛는 뒷모습"),
  ],
  "data-evidence-angle": [
    tpl("실측 단면 설정", "1화 오프닝 · 현장 구조 조감", "HIGH",
      "하이앵글 부감 와이드 샷 · 공간 동선과 병목 지점을 한눈에 읽히게 배치",
      "명료한 스튜디오 디퓨즈 조명(5000K) · 형태와 동선 가독성 최우선",
      null, "narration", "감각적 추측 대신 실제 현장 상태와 수치 단서가 놓인 공간 전개"),
    tpl("결정적 증거 인서트", "1화 오프닝 · 핵심 단서 인서트", "CU",
      "인서트 클로즈업 · 기록지·계기·소품의 실제 흔적을 화면 삼분할 교점에 고정",
      "국부 스포트 키라이트(5400K) + 배경 30% 감광으로 단서 집중도 극대화",
      "주인공", "thought", "실제 기록과 현장 행동 패턴이 교차하는 구체적 단서 확대"),
    tpl("전후 대조 결론", "1화 오프닝 · 대조 훅 결론", "MS",
      "좌우 2분할 대비 미디엄 샷 · 이전 상태와 바뀐 선택의 경계를 수직선으로 분할",
      "좌측 쿨 섀도(6000K)와 우측 웜 키라이트(4000K)의 색온도 분리 조명",
      "주인공", "speech", "검증된 사실 위에서 다음 국면을 여는 단호한 대조 포즈"),
  ],
  "practical-playbook": [
    tpl("1단계 진단 구도", "1화 오프닝 · 첫 문제 지점 포착", "HIGH",
      "오버헤드 탑다운 미디엄 샷 · 작업대·지도·소품을 평면 전개해 시작점 명시",
      "그림자가 얕은 균일 작업등(4800K) · 체크 대상 경계를 또렷하게 확보",
      null, "narration", "가장 먼저 손대야 할 핵심 병목 1곳을 짚어내는 시작 장면"),
    tpl("2단계 기준선 실행", "1화 오프닝 · 규칙 잠금 액션", "CU",
      "손동작·도구 중심 클로즈업 · 대각선 액션 라인으로 실행 결단 속도감 부여",
      "45도 렘브란트 키라이트(4500K) · 소품 질감과 윤곽선 입체감 강조",
      "주인공", "speech", "기준선 파라미터를 잠그고 즉각 첫 동작을 실행하는 클로즈업"),
    tpl("3단계 검증 완료", "1화 오프닝 · 다음 화 실행 예고", "WS",
      "개방형 아이레벨 미디엄 와이드 샷 · 정리된 공간과 인물의 시선 전방 배치",
      "전면 소프트 필라이트(5200K) + 배경 약한 글로우로 실행 완료 리듬 마감",
      "주인공", "speech", "첫 검증 결과를 확인하고 다음 회차 선택지를 열어 두는 정지 컷"),
  ],
  "what-they-missed": [
    tpl("표면 질서 컷", "1화 오프닝 · 평온한 표면 위장", "EWS",
      "완전 대칭 프레이밍 익스트림 와이드 샷 · 정돈된 표면 뒤에 위화감 여백 확보",
      "평탄한 전면 확산광(5400K) · 겉보기에 문제없는 표면 분위기 조성",
      null, "narration", "누구나 지나치는 평범한 배경 구석에 숨은 단서를 미묘하게 배치"),
    tpl("히든 디테일 줌인", "1화 오프닝 · 사각지대 단서 점등", "ECU",
      "프레임 모서리 크롭 클로즈업 · 주 인물 뒤 사각지대 디테일을 강제 포커스",
      "좁은 슬릿 광원(3200K)으로 숨겨진 단서만 점등하고 외곽은 깊은 암부 처리",
      "주인공", "thought", "아무도 확인하지 않은 사각지대 흔적이 빛 속에 드러나는 순간"),
    tpl("2차 파급 예고 컷", "1화 오프닝 · 파급 클리프행어", "OTS",
      "딥 포커스 롱 샷 · 전경의 숨은 단서와 원경 인물을 동일 초점 축에 겹쳐 배치",
      "차가운 청회색 역광(6500K) + 전경 단서 미세 하이라이트로 긴장 유지",
      null, "narration", "지금 놓친 작은 디테일이 다음 회차 사건으로 번질 것을 암시하는 여운 컷"),
  ],
});

/** 확장 렌즈(06~14) 전용 3컷 비주얼·샷·조명 블루프린트 (01번 역발상 폴백 축소 완전 방지). */
const EXTENDED_LENS_BLUEPRINTS: Readonly<Record<ExtendedLensId, ThreeCutBlueprint>> = Object.freeze({
  "historical-parallel": [
    tpl("과거 전환기 장면", "1화 오프닝 · 과거 표준화 초기 장면", "WS",
      "클래식 수평 와이드 샷 · 과거 산업 전환기의 아날로그 작업대를 전면에 배치",
      "낮은 색온도 텅스텐 주광(3600K) + 부드러운 헤이즈로 시대적 질감 연출",
      null, "narration", "과거 전환기 현장에서 규격 부재로 혼선이 빚어지던 장면 제시"),
    tpl("시대 교차 매치컷", "1화 오프닝 · 과거와 현재 매치컷", "MS",
      "동일 구도 매치컷 미디엄 샷 · 과거 도구와 현재 디지털 화면을 동일 축에 중첩",
      "좌측 웜광(3800K)에서 우측 데이라이트(5400K)로 넘어가는 그라데이션 조명",
      "주인공", "thought", "시대가 바뀌어도 표준 포맷을 쥔 쪽이 이긴다는 공통 구조 포착"),
    tpl("표준 선점 결단", "1화 오프닝 · 차세대 기준선 선언", "LOW",
      "로우앵글 전진 미디엄 샷 · 흔들리는 주변 작업선 사이에서 고정 규격표를 세우는 구도",
      "선명한 키라이트(5600K) + 또렷한 림라이트로 표준 선점 결단 강조",
      "주인공", "speech", "도구 유행 대신 검수 규격부터 선점하는 주인공의 선언"),
  ],
  "failure-autopsy": [
    tpl("착시 순항 도입", "1화 오프닝 · 겉보기 순항 상태", "WS",
      "안정된 수평 와이드 샷 · 속도만 높인 초기 파이프라인의 분주한 전경",
      "밝은 오피스 확산광(5000K) · 이상 징후가 가려진 초기 상태 표현",
      null, "narration", "기준선 없이 속도만 올리며 순항하는 것처럼 보이는 초반 장면"),
    tpl("연쇄 붕괴 트리거", "1화 오프닝 · 균열 지점 부검 확대", "ECU",
      "기울어진 매크로 익스트림 클로즈업 · 어긋난 선굵기와 반려 표시를 화면 가득 확대",
      "차가운 경고성 상부 하이라이트(6400K) + 강한 콘트라스트 암부",
      "주인공", "speech", "예외 케이스 하나가 마감 직전 연쇄 재작업으로 폭발하는 순간"),
    tpl("재발 방지 잠금", "1화 오프닝 · 부검 체크포인트 봉인", "MCU",
      "정면 미디엄 클로즈업 · 실패 원인 3가지를 지우고 안전 게이트를 잠그는 손끝",
      "차분한 중성 키라이트(4700K)로 정돈된 통제감 회복",
      "주인공", "speech", "동일 실패를 막는 사전 검수 기준선을 확정하는 마무리"),
  ],
  "cross-domain-analogy": [
    tpl("이종 현장 병치", "1화 오프닝 · 항공·주방 현장 대조", "HIGH",
      "상하 분할 부감 샷 · 정밀 주방 브리게이드와 스튜디오 작업대를 나란히 병치",
      "따뜻한 브리게이드 스포트(4200K)와 스튜디오 주광(5200K) 대비",
      null, "narration", "피크 타임에 레시피를 바꾸지 않는 전문 현장의 질서를 비추는 도입"),
    tpl("작동 원리 치환", "1화 오프닝 · 사전 준비와 실행 분리", "CU",
      "도구 정렬 인서트 클로즈업 · 이륙 전 체크리스트와 브러시 기준선을 1:1 교차",
      "선명한 측면 키라이트(5100K)로 정돈된 도구 윤곽 강조",
      "주인공", "thought", "사전 세팅과 본 실행을 분리해야 속도와 품질이 함께 유지됨을 자각"),
    tpl("창작 공정 이식", "1화 오프닝 · 스튜디오 규율 가동", "MS",
      "개방형 3/4 미디엄 샷 · 정렬된 프리셋 위에서 막힘없이 컷을 이어가는 구도",
      "균형 잡힌 주광(5000K) + 은은한 역광으로 안정적 리듬 완성",
      "주인공", "speech", "검증된 타 산업 안전 절차를 오늘 스튜디오 규칙으로 이식"),
  ],
  "three-year-backcast": [
    tpl("3년 뒤 미래 시점", "1화 오프닝 · 3년 뒤 일상화된 미래", "EWS",
      "개방감 높은 파노라마 와이드 샷 · 자동화가 기본 인프라가 된 3년 뒤 제작 환경",
      "투명한 하이키 데이라이트(5800K)로 정돈된 미래 공간감 연출",
      null, "narration", "3년 뒤 시점에서 오늘의 소모적 툴 논쟁을 되돌아보는 오프닝"),
    tpl("과도기 소음 역조명", "1화 오프닝 · 현재 과도기 병목 역산", "OTS",
      "어깨 너머 역조명 샷 · 수많은 단기 유행 알림 너머 변하지 않는 본질 지표에 초점",
      "배경 모니터 쿨광(6300K) 대비 인물 측면 웜 필라이트(4400K)",
      "주인공", "thought", "도구 숙련도 경쟁이 3년 뒤에는 변별력을 잃는다는 역산 통찰"),
    tpl("오늘의 핵심 자산화", "1화 오프닝 · 변치 않을 기준선 축적", "MCU",
      "정면 아이레벨 미디엄 클로즈업 · 팀 고유의 연출·검수 기준서를 펼치는 구도",
      "집중도 높은 렘브란트 주광(4600K)으로 인물의 확신 강조",
      "주인공", "speech", "3년 뒤에도 남을 품질 기준선 자산을 오늘부터 쌓는 결단"),
  ],
  "unit-economics": [
    tpl("표면 비용의 착시", "1화 오프닝 · 빙산 일각 비용 제시", "MS",
      "정면 미디엄 샷 · 가벼워 보이는 월 구독료 영수증과 그 뒤 거대한 재작업 더미",
      "중립 화이트 주광(5200K) + 후경 어두운 실루엣으로 숨은 비용 암시",
      null, "narration", "겉으로 드러난 도입 단가만 보고 의사결정을 서두르는 도입 장면"),
    tpl("전환·재교육 단가 해부", "1화 오프닝 · 초기 4주 손실 인서트", "CU",
      "손익 계산표 클로즈업 · 학습 곡선과 산출량 저하 구간을 명암으로 강조",
      "집중 스포트라이트(5500K)로 손익분기점 교차 구간 포커스",
      "주인공", "thought", "초기 4주 재교육 시간까지 넣어야 진짜 단위경제가 보인다는 계산"),
    tpl("손익분기 기준선 확정", "1화 오프닝 · ROI 통과 조건 선언", "HIGH",
      "깔끔한 탑다운 정돈 샷 · 투입 시간 대비 순절감 지표가 검증된 공정표 배치",
      "균일한 스튜디오 디퓨즈 광(5000K)으로 명쾌한 결론 전달",
      "주인공", "speech", "전환 비용까지 회수되는 최소 적용 조건을 확정하는 컷"),
  ],
  "myth-vs-reality": [
    tpl("입문자 흔한 오해", "1화 오프닝 · 첫 달의 장밋빛 착각", "MCU",
      "밝은 정면 미디엄 클로즈업 · 버튼 하나로 끝날 것이라 기대하는 초심자의 시선",
      "다소 과장된 소프트 하이키 광(5500K)으로 이상적 기대감 표현",
      "주인공", "speech", "입문 초기 누구나 한 번쯤 믿는 대표적인 통념 제시"),
    tpl("3개월 뒤 현실 마찰", "1화 오프닝 · 현장 제약과의 정면 충돌", "CU",
      "타이트 클로즈업 · 예외 수정 요청 앞에서 멈춰 선 펜 끝과 겹친 레이어 창",
      "측면 차가운 키라이트(6100K)로 이상과 현실의 간극 부각",
      "주인공", "thought", "실제 마감 현장에서는 예외 처리 규칙이 성패를 가른다는 깨달음"),
    tpl("검증된 실무 정석", "1화 오프닝 · 오해 교정 후 정석 진입", "WS",
      "안정된 3분할 와이드 샷 · 오해를 걷어내고 검증된 기본 루틴으로 작업하는 전경",
      "자연스러운 주광(4900K)으로 시행착오를 줄인 안정감 연출",
      null, "narration", "시행착오 3개월을 아끼는 실무 정석 기준을 제시하며 마감"),
  ],
  "workflow-stack": [
    tpl("분절된 수동 핸드오프", "1화 오프닝 · 파일 왕복 병목 포착", "HIGH",
      "복잡한 동선 부감 샷 · 단계마다 포맷이 끊기며 수동 확인이 쌓이는 작업대",
      "채도 낮은 작업실 확산광(5000K)으로 반복 피로감 묘사",
      null, "narration", "입력·검증·출고가 따로 놀며 인계 시간이 새는 기존 파이프라인"),
    tpl("3단계 자동 게이트 직결", "1화 오프닝 · 최소 도구 파이프라인 결합", "CU",
      "연결 포트·검수 게이트 클로즈업 · 세 단계 경계가 단일 패스로 맞물리는 구도",
      "선명한 엣지 림라이트(5400K)로 결합 정확도 시각화",
      "주인공", "speech", "올인원 교체 대신 경계마다 가벼운 자동 검수 게이트만 꽂는 실행"),
    tpl("무마찰 출고 완료", "1화 오프닝 · 원패스 출고 확인", "MS",
      "여유 있는 측면 미디엄 샷 · 한 번의 검증으로 출고 준비가 끝난 대시보드와 인물",
      "따뜻한 완료 필라이트(4700K)로 정돈된 마감 호흡 연출",
      "주인공", "speech", "내일 당장 팀에 꽂아 쓰는 최소 스택 규칙 완성"),
  ],
  "uncomfortable-tradeoff": [
    tpl("단기 속도의 달콤함", "1화 오프닝 · 자동화 가속의 명암", "WS",
      "전경 가속 모션 와이드 샷 · 결과물은 빠르게 쌓이지만 후경 인물은 비어 있는 구도",
      "전경 고휘도 키라이트(5600K)와 후경 깊은 암부의 대비",
      null, "narration", "자동화로 단기 산출 속도를 끌어올린 스튜디오의 표면 풍경"),
    tpl("조용히 비어 가는 기본기", "1화 오프닝 · 판단력 공백 포착", "ECU",
      "정적 익스트림 클로즈업 · 예외 수정 지시 앞에서 직접 선을 긋지 못해 망설이는 손",
      "낮은 조도의 로우키 측면광(3500K)으로 불편한 진실 응시",
      "주인공", "thought", "속도를 얻는 대신 주니어의 기초 판단 훈련 기회를 잃고 있음을 직시"),
    tpl("의도적 수동 훈련 경계", "1화 오프닝 · 역량 보존선 설정", "OTS",
      "균형 잡힌 오버더숄더 샷 · 자동화 구간과 직접 판단할 핵심 컷을 분리한 보드",
      "따뜻한 주광(4800K) + 차분한 배경 필라이트로 균형감 회복",
      "주인공", "speech", "효율과 팀 기본기를 함께 지키는 트레이드오프 경계선 확정"),
  ],
  "scale-10x-01x": [
    tpl("0.1x 1인 초고속 결단", "1화 오프닝 · 1인 스튜디오 즉각 실행", "MCU",
      "밀착 미디엄 클로즈업 · 한 자리에서 기획과 작화를 즉시 결정하는 1인 제작 동선",
      "따뜻한 집중 데스크광(4400K)으로 기민한 속도감 강조",
      "주인공", "speech", "규모가 10분의 1일 때는 규칙보다 의사결정 속도가 승부를 가른다"),
    tpl("10x 50인 조율 병목", "1화 오프닝 · 50인 다중 분업 충돌", "EWS",
      "다층 그리드 익스트림 와이드 샷 · 수십 명의 작업 창이 엇갈리며 대기열이 생기는 전경",
      "차가운 다중 스크린 광원(6200K)으로 조율 복잡도 시각화",
      null, "narration", "규모가 10배 커지는 순간 동일한 자율 방식이 곧바로 소통 비용으로 역전"),
    tpl("규모별 이원화 프로토콜", "1화 오프닝 · 0.1x·10x 맞춤 분기", "MS",
      "좌우 대칭 밸런스 미디엄 샷 · 소팀 자율 트랙과 대팀 기준선 트랙을 명확히 분기",
      "균일한 중성 키라이트(5200K)로 정교한 스케일 설계 완결",
      "주인공", "speech", "팀 규모에 맞춰 규칙 밀도를 전환하는 스케일 분기표 확정"),
  ],
});

function isCoreLensId(id: AnyLensId): id is CoreLensId {
  return id in V3_FIVE_LENS_ANGLE_LABELS_KO;
}

export function resolveV3LensAngleLabelKo(lens: Pick<FreshIdeaLensCardV2, "id" | "labelKo">): string {
  return isCoreLensId(lens.id) ? V3_FIVE_LENS_ANGLE_LABELS_KO[lens.id] : lens.labelKo;
}

function resolveLensBlueprint(lensId: AnyLensId): ThreeCutBlueprint {
  if (isCoreLensId(lensId)) return CORE_LENS_BLUEPRINTS[lensId];
  return EXTENDED_LENS_BLUEPRINTS[lensId];
}

function fnv1aHex32(seed: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function stripLeadingTag(text: string): string {
  return text.replace(/^\[[^\]]+\]\s*/u, "").trim();
}

const TERMINAL_ENDING_BY_REGISTER: Readonly<Record<KoreanSpeechRegister, string>> = Object.freeze({
  haera: "한다.",
  haeyo: "해요.",
  hapsyo: "합니다.",
});

/**
 * 모바일 375px 말풍선 가독성을 위해 공백 제외 글자 수가 `maxChars`(기본 45자)를 넘지 않도록
 * 한국어 절 단위로 안전 압축하며 `[측정 필요]` 태그와 종결어미를 100% 보존한다.
 */
export function compressBalloonDialogueKo(
  formattedText: string,
  register: KoreanSpeechRegister,
  maxChars: number = MAX_MOBILE_BALLOON_CHARS,
): string {
  const normalized = formattedText.replace(/\s+/gu, " ").trim();
  if (countEpisodeDialogueChars(normalized) <= maxChars) {
    return normalized;
  }

  const mustKeepMeasurementTag = normalized.includes(EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG);
  const firstSentence = normalized.split(/(?<=[.?])\s+/u)[0]?.trim() ?? normalized;
  if (
    countEpisodeDialogueChars(firstSentence) <= maxChars &&
    (!mustKeepMeasurementTag || firstSentence.includes(EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG))
  ) {
    return firstSentence;
  }

  const ending = TERMINAL_ENDING_BY_REGISTER[register];
  const tagPrefix = mustKeepMeasurementTag ? `${EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG} ` : "";
  const sourceWithoutTag = mustKeepMeasurementTag
    ? normalized.replace(EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG, "").replace(/\s+/gu, " ").trim()
    : normalized;

  const reservedChars = countEpisodeDialogueChars(tagPrefix) + countEpisodeDialogueChars(ending);
  const budget = Math.max(8, maxChars - reservedChars);

  const words = sourceWithoutTag.replace(/[.?!]+$/u, "").split(" ").filter(Boolean);
  const pickedWords: string[] = [];
  let usedChars = 0;
  for (const word of words) {
    const wordLen = countEpisodeDialogueChars(word);
    if (usedChars + wordLen > budget) break;
    pickedWords.push(word);
    usedChars += wordLen;
  }

  const body =
    pickedWords.length >= 2
      ? pickedWords.join(" ").replace(/(?:하며|하고|에서|으로|지만|는데|하여)$/u, "")
      : sourceWithoutTag.slice(0, budget);
  const candidate = formatKoreanRegisterSentence(`${tagPrefix}${body} ${ending}`, register);
  if (countEpisodeDialogueChars(candidate) <= maxChars) {
    return candidate;
  }

  let acc = "";
  let nonSpace = 0;
  const hardLimit = Math.max(6, maxChars - countEpisodeDialogueChars(ending));
  for (const ch of `${tagPrefix}${sourceWithoutTag}`) {
    if (!/\s/u.test(ch)) {
      if (nonSpace >= hardLimit) break;
      nonSpace += 1;
    }
    acc += ch;
  }
  return `${acc.trim().replace(/[.?!]+$/u, "")} ${ending}`.replace(/\s+/gu, " ").trim();
}

function resolveDialogueBudgetNoteKo(telemetry: FreshIdeasEpisodeTelemetrySnapshot, cutNumber: 1 | 2 | 3 | 4): string {
  if (telemetry.isEmptyDocument || telemetry.averageDialogueCharsPerCut === null) {
    return `원고 평균 대사 ${EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG} · 첫 1화 오프닝 기준 컷 ${cutNumber} 대사 20자 안팎(상한 45자) 권장`;
  }
  const avg = telemetry.averageDialogueCharsPerCut;
  if (avg >= 28) return `실측 평균 ${avg}자/컷(고밀도) · 컷 ${cutNumber}은 말풍선 호흡을 22자 이내(상한 45자)로 압축 권장`;
  if (avg <= 10) return `실측 평균 ${avg}자/컷(간결형) · 현재 짧은 호흡을 유지해 시각 리듬 보존`;
  return `실측 평균 ${avg}자/컷 리듬 유지 · 컷 ${cutNumber} 대사 밀도 균형`;
}

function resolveBg3dGuidanceKo(telemetry: FreshIdeasEpisodeTelemetrySnapshot, cutNumber: 1 | 2 | 3 | 4): string {
  if (telemetry.isEmptyDocument || telemetry.bg3dCutPercent === null) {
    return cutNumber === 1
      ? `3D 배경 컷 비율 ${EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG} · 오프닝 1컷 설정 샷에 기준 공간 톤 먼저 고정`
      : `3D 배경 컷 비율 ${EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG} · 첫 컷 배치 후 실측 비율 자동 집계`;
  }
  const pct = telemetry.bg3dCutPercent;
  if (pct >= 50) return `실측 3D 배경 ${pct}% (${telemetry.bg3dCutCount}/${telemetry.cutCount}컷) · 배경 LT 외곽선과 인물 선굵기 정합 유지`;
  if (pct === 0) return `실측 3D 배경 0% (2D 중심) · 원경 설정 컷에만 선택적 3D 가이드 투시 활용`;
  return `실측 3D 배경 ${pct}% (${telemetry.bg3dCutCount}/${telemetry.cutCount}컷) · 설정 컷은 3D 투시, 감정 컷은 2D 집중선 배합`;
}

function buildCutDialogueRawTexts(
  lens: FreshIdeaLensCardV2,
  sourceTitleKo: string,
  telemetry: FreshIdeasEpisodeTelemetrySnapshot,
): readonly [string, string, string] {
  const headline = stripLeadingTag(lens.headlineKo) || `${sourceTitleKo}의 핵심 국면을 여는 첫 장면`;
  const angle = stripLeadingTag(lens.angleKo) || `${sourceTitleKo}의 전제를 다시 짚는다`;
  const openingLead = telemetry.isEmptyDocument ? `1화 첫 장면에서 ${headline}` : headline;

  if (lens.id === "personal-story-hook" && lens.fourBeatArcKo) {
    return [
      stripLeadingTag(lens.fourBeatArcKo[0]),
      stripLeadingTag(lens.fourBeatArcKo[1]),
      `${stripLeadingTag(lens.fourBeatArcKo[2])} ${stripLeadingTag(lens.fourBeatArcKo[3])}`.trim(),
    ];
  }
  if (lens.id === "practical-playbook" && lens.playbookStepsKo && lens.playbookStepsKo.length >= 3) {
    return [
      stripLeadingTag(lens.playbookStepsKo[0]!.actionKo),
      stripLeadingTag(lens.playbookStepsKo[1]!.actionKo),
      stripLeadingTag(lens.playbookStepsKo[2]!.actionKo),
    ];
  }
  if (lens.id === "data-evidence-angle") {
    const evidenceLine = telemetry.isEmptyDocument
      ? `${sourceTitleKo}의 첫 3컷 지표는 아직 ${EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG} 상태이므로 현장 관찰 기준부터 세운다.`
      : `현재 열린 원고 ${telemetry.cutCount}컷(평균 대사 ${telemetry.averageDialogueCharsPerCut}자, 3D 배경 ${telemetry.bg3dCutPercent}%)의 실측 리듬을 먼저 대조한다.`;
    return [openingLead, evidenceLine, angle];
  }
  if (lens.id === "what-they-missed") {
    return [
      openingLead,
      lens.falsifiableBoundaryKo ? stripLeadingTag(lens.falsifiableBoundaryKo) : `표면 뒤 사각지대에서 ${angle}`,
      `${sourceTitleKo}에서 놓친 작은 디테일이 다음 회차 갈등의 방아쇠로 이어진다.`,
    ];
  }
  if (!isCoreLensId(lens.id)) {
    return [
      openingLead,
      angle,
      `${lens.labelKo} 시선으로 ${sourceTitleKo}의 핵심 실행 기준을 확정한다.`,
    ];
  }
  return [
    openingLead,
    lens.falsifiableBoundaryKo ? stripLeadingTag(lens.falsifiableBoundaryKo) : angle,
    `${sourceTitleKo}의 기존 순서를 뒤집어 다음 컷에서 새 기준선을 확정한다.`,
  ];
}

function buildFourthClosingCutBlueprint(): CutBlueprintTemplate {
  return tpl(
    "결말·클리프행어 컷",
    "1화 오프닝 · 4컷 완결 클리프행어",
    "OTS",
    "수직 스크롤 여운 오버더숄더 샷 · 확정된 새 기준선 너머 다음 사건 실루엣 배치",
    "대비감 있는 석양 림라이트(4100K) + 하단 여백 그라데이션으로 다음 화 전환 유도",
    null,
    "narration",
    "기·승·전 3박자 전환을 매듭짓고 다음 회차의 선택지를 여는 4컷째 결말 연출",
  );
}

function formatCutForScript(cut: StoryboardSeedCutV3): string {
  const header = `[컷 ${cut.cutNumber} - ${cut.beatRoleKo} · ${cut.cameraShotCode} · ${cut.compositionKo}]`;
  const action = `${cut.actionDirectionKo} / 조명 · ${cut.lightingHintKo}`.replace(/[:：]/gu, " · ");
  const speaker = cut.speakerKo ?? "주인공";
  const dialogue =
    cut.dialogueKind === "narration" ? `나레이션: ${cut.dialogueDraftKo}`
      : cut.dialogueKind === "thought" ? `${speaker}(생각): ${cut.dialogueDraftKo}`
        : cut.dialogueKind === "shout" ? `${speaker}(외침): ${cut.dialogueDraftKo}`
          : `${speaker}: ${cut.dialogueDraftKo}`;
  return [header, action, dialogue].join("\n");
}

export function buildThreeCutStoryboardSeedPacket(
  input: BuildThreeCutStoryboardSeedInput,
): FreshIdeasThreeCutStoryboardPacket {
  const cutCountOption: StoryboardCutCountOption = input.cutCountOption === 4 ? 4 : 3;
  const telemetry =
    input.telemetry ??
    extractEpisodeTelemetryForFreshIdeas(input.telemetrySource ?? { episodeTitleKo: input.sourceTitle });
  const sourceTitleKo = input.sourceTitle?.trim() || telemetry.episodeTitleKo || "현재 열린 원고";
  const register: KoreanSpeechRegister = input.register ?? "haeyo";
  const v3LensAngleKo = resolveV3LensAngleLabelKo(input.lens);
  const baseBlueprint = resolveLensBlueprint(input.lens.id);
  const rawDialogues = buildCutDialogueRawTexts(input.lens, sourceTitleKo, telemetry);

  const blueprintList: readonly CutBlueprintTemplate[] =
    cutCountOption === 4 ? [...baseBlueprint, buildFourthClosingCutBlueprint()] : baseBlueprint;
  const rawDialogueList: readonly string[] =
    cutCountOption === 4
      ? [
          ...rawDialogues,
          input.lens.fourBeatArcKo?.[3]
            ? stripLeadingTag(input.lens.fourBeatArcKo[3])
            : `${sourceTitleKo}의 첫 검증을 마치고 다음 국면으로 넘어간다.`,
        ]
      : rawDialogues;

  const builtCuts = blueprintList.map((item, idx): StoryboardSeedCutV3 => {
    const cutNumber = (idx + 1) as 1 | 2 | 3 | 4;
    const formatted = formatKoreanRegisterSentence(rawDialogueList[idx] ?? rawDialogues[2], register);
    const dialogueDraftKo = compressBalloonDialogueKo(formatted, register, MAX_MOBILE_BALLOON_CHARS);
    const dialogueCharacterCount = countEpisodeDialogueChars(dialogueDraftKo);
    const compositionKo = telemetry.isEmptyDocument
      ? cutNumber === 1 ? `${item.compositionKo} (오프닝 1컷 공간 앵커)` : item.compositionKo
      : cutNumber === 2 && telemetry.silentActionCutPercent !== null && telemetry.silentActionCutPercent >= 45
        ? `${item.compositionKo} · 실측 무대사 비중(${telemetry.silentActionCutPercent}%) 반영 액션 여백 확보`
        : item.compositionKo;
    return Object.freeze({
      cutNumber,
      beatRoleKo: telemetry.isEmptyDocument ? item.openingBeatRoleKo : item.beatRoleKo,
      cameraShotCode: item.cameraShotCode,
      compositionKo,
      speakerKo: item.speakerKo,
      dialogueKind: item.dialogueKind,
      dialogueDraftKo,
      dialogueCharacterCount,
      mobileBubbleLegible: dialogueCharacterCount <= MAX_MOBILE_BALLOON_CHARS,
      dialogueBudgetNoteKo: resolveDialogueBudgetNoteKo(telemetry, cutNumber),
      lightingHintKo: item.lightingHintKo,
      bg3dGuidanceKo: resolveBg3dGuidanceKo(telemetry, cutNumber),
      actionDirectionKo: item.actionDirectionKo,
    });
  });

  const cuts: readonly StoryboardSeedCutV3[] = Object.freeze(builtCuts);
  const allCutsMobileLegible = cuts.every((cut) => cut.mobileBubbleLegible);
  const scriptText = cuts.map(formatCutForScript).join("\n\n");
  const parsedScript = parseWebtoonScript(scriptText);
  const canvasSeed = seedPanelsFromScript(scriptText, {
    pageIdPrefix: `fresh-ideas-v3-ep${telemetry.episodeNumber}-${input.lens.indexTag}-${cutCountOption}c`,
  });

  const urlSet = new Set<string>();
  for (const candidate of [...input.lens.preservedUrls, ...(input.preservedUrls ?? [])]) {
    const cleaned = candidate.trim().replace(/[.,;)]+$/u, "");
    if (/^https?:\/\//iu.test(cleaned)) urlSet.add(cleaned);
  }
  const preservedUrls = Object.freeze([...urlSet]);
  const generationMode = telemetry.mode;
  const generationModeLabelKo = telemetry.isEmptyDocument
    ? cutCountOption === 4
      ? "첫 1화 오프닝 4컷 설계 모드"
      : FIRST_EPISODE_OPENING_3CUT_MODE_LABEL_KO
    : `열린 원고 실측 기반 ${cutCountOption}컷 보강`;
  const need = EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG;
  const telemetryBasisKo = telemetry.isEmptyDocument
    ? `0컷 빈 문서 폴백 · 평균 대사 ${need} · 3D 배경 비율 ${need} · 무대사 액션 비율 ${need}`
    : telemetry.badgeSummaryKo;

  const hashPrefix = cutCountOption === 4 ? "sb4" : "sb3";
  const packetId = `${hashPrefix}-${input.lens.indexTag}-${fnv1aHex32(
    [
      sourceTitleKo, input.lens.id, input.lens.indexTag, input.lens.headlineKo, register,
      generationMode, String(cutCountOption), String(telemetry.cutCount),
      String(telemetry.totalDialogueChars), String(telemetry.bg3dCutCount),
      String(telemetry.silentActionCutCount),
    ].join("|"),
  )}`;

  const markdownLines = [
    `# ${sourceTitleKo} — ${cutCountOption}컷 콘티 초안 패킷 (${input.lens.indexTag} · ${v3LensAngleKo})`,
    `- 패킷 ID: ${packetId}`,
    `- 생성 모드: ${generationModeLabelKo}`,
    `- 원고 실측 근거: ${telemetryBasisKo}`,
    "",
    ...cuts.flatMap((cut) => [
      `## 컷 ${cut.cutNumber} · ${cut.beatRoleKo} (${cut.cameraShotCode})`,
      `- 구도: ${cut.compositionKo}`,
      `- 대사 초안 (${cut.dialogueCharacterCount}자): ${cut.dialogueDraftKo}`,
      `- 조명 힌트: ${cut.lightingHintKo}`,
      `- 3D 배경·선화 가이드: ${cut.bg3dGuidanceKo}`,
      "",
    ]),
    ...(preservedUrls.length > 0 ? ["## 출처 링크", ...preservedUrls.map((url, idx) => `- [출처 ${idx + 1}](${url})`)] : []),
  ];

  return Object.freeze({
    schemaVersion: 3,
    packetId,
    cutCountOption,
    sourceTitleKo,
    lensId: input.lens.id,
    lensIndexTag: input.lens.indexTag,
    lensLabelKo: input.lens.labelKo,
    v3LensAngleKo,
    register,
    generationMode,
    generationModeLabelKo,
    telemetry,
    telemetryBasisKo,
    cuts,
    allCutsMobileLegible,
    scriptText,
    parsedScript,
    canvasSeed,
    preservedUrls,
    clipboardMarkdownKo: markdownLines.join("\n").trim(),
    summaryKo: `${cutCountOption}컷 콘티 초안 패킷 생성 완료 (${input.lens.indexTag} · ${v3LensAngleKo} · ${generationModeLabelKo})`,
  });
}
