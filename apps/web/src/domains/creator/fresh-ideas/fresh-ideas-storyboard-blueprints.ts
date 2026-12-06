/**
 * 14-Lens (01~14) 3-Cut & 4-Cut Storyboard Camera/Lighting Blueprints & 375px Mobile Balloon Budget Helper.
 * Pure TypeScript helper module with zero React/DOM dependencies.
 */

import type { CoreLensId, ExtendedLensId, KoreanSpeechRegister } from "./fresh-ideas-contracts";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import { formatKoreanRegisterSentence } from "./fresh-ideas-story-seed-bridge";
import {
  EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG,
  countEpisodeDialogueChars,
  type FreshIdeasEpisodeTelemetrySnapshot,
} from "./fresh-ideas-episode-telemetry-adapter";
import type { ScriptDialogueKind } from "../lettering/studio-script-to-panels-seed";

export type StoryboardCameraShotCode = "EWS" | "WS" | "MS" | "MCU" | "CU" | "ECU" | "OTS" | "LOW" | "HIGH";

export const MOBILE_BALLOON_MAX_CHARS = 45;

export interface CutBlueprintTemplate {
  readonly beatRoleKo: string;
  readonly openingBeatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly compositionKo: string;
  readonly lightingHintKo: string;
  readonly speakerKo: string | null;
  readonly dialogueKind: ScriptDialogueKind;
  readonly actionDirectionKo: string;
}

export type FourCutBlueprint = readonly [
  CutBlueprintTemplate,
  CutBlueprintTemplate,
  CutBlueprintTemplate,
  CutBlueprintTemplate,
];

function bp(
  beatRoleKo: string,
  openingBeatRoleKo: string,
  cameraShotCode: StoryboardCameraShotCode,
  compositionKo: string,
  lightingHintKo: string,
  speakerKo: string | null,
  dialogueKind: ScriptDialogueKind,
  actionDirectionKo: string,
): CutBlueprintTemplate {
  return Object.freeze({
    beatRoleKo,
    openingBeatRoleKo,
    cameraShotCode,
    compositionKo,
    lightingHintKo,
    speakerKo,
    dialogueKind,
    actionDirectionKo,
  });
}

export const CORE_FOURTH_CUT_BLUEPRINTS: Readonly<Record<CoreLensId, CutBlueprintTemplate>> = Object.freeze({
  "contrarian-take": bp(
    "결 · 새 질서 확정",
    "1화 결말 · 새 규칙 각인",
    "MS",
    "전면 개방 미디엄 샷 · 뒤집힌 새 기준선 위에서 인물의 다음 행동을 안정 배치",
    "균형 잡힌 주광(5400K) + 선명한 림라이트로 전환 완료 확정",
    "주인공",
    "speech",
    "역전된 기준선으로 첫 성과를 확인하며 다음 회차 복선을 여는 마감 컷",
  ),
  "personal-story-hook": bp(
    "결 · 바뀐 행동 원칙",
    "1화 결말 · 변화된 일상 앵커",
    "WS",
    "여유 여백 와이드 샷 · 정리된 작업대와 인물의 안정된 호흡을 원경으로 포착",
    "아침 자연광(4900K) 소프트 필로 회복된 리듬 표현",
    null,
    "narration",
    "경험에서 얻은 행동 원칙 하나를 남기며 차분히 마무리하는 여운 컷",
  ),
  "data-evidence-angle": bp(
    "결 · 검증 수치 확정",
    "1화 결말 · 실측 기준선 봉인",
    "CU",
    "확정 기록 클로즈업 · 전후 변화가 적힌 보드와 인물 손끝을 교차 배치",
    "선명한 탑 키라이트(5200K)로 핵심 단서 가독성 고정",
    null,
    "narration",
    "검증된 수치를 다음 회차 의사결정 기준으로 잠그는 결말 컷",
  ),
  "practical-playbook": bp(
    "결 · 파일럿 통과 판정",
    "1화 결말 · 실행 완료 체크",
    "MCU",
    "3/4 미디엄 클로즈업 · 체크 완료 표시와 인물의 확신 있는 시선 정면 연결",
    "따뜻한 주광(4700K) + 깔끔한 배경 분리광으로 완결감 부여",
    "주인공",
    "speech",
    "30분 첫 실행을 마치고 다음 단계로 곧장 진입하는 결단 컷",
  ),
  "what-they-missed": bp(
    "결 · 사각지대 폭발 클리프행어",
    "1화 결말 · 사각지대 점화",
    "LOW",
    "로우앵글 롱 샷 · 숨겨진 균열이 공간 전체로 번지기 직전의 긴장 구도",
    "차가운 역광(6400K) + 하단 반사광으로 다음 화 서스펜스 끌어올림",
    "주인공",
    "speech",
    "방치된 사각지대가 본격 사건으로 전환되는 회차 엔딩 훅",
  ),
});

export const EXTENDED_LENS_BLUEPRINTS: Readonly<Record<ExtendedLensId, FourCutBlueprint>> = Object.freeze({
  "historical-parallel": [
    bp("기 · 과거 전환기 소환", "1화 오프닝 · 과거 표준화 장면", "WS",
      "수평 분할 와이드 샷 · 과거 산업 전환기의 풍경과 현재 작업실을 대칭 매치컷 배치",
      "세피아 웜 톤(4400K) 디퓨즈 광으로 역사적 맥락 환기",
      null, "narration", "과거 산업 전환기에서 반복됐던 혼선 장면을 현재 공간과 겹쳐 제시"),
    bp("승 · 동일 병목 재현", "1화 오프닝 · 현재의 평행 병목", "MS",
      "아이레벨 미디엄 투샷 · 도구만 바뀐 채 똑같은 수동 마찰을 겪는 인물 포착",
      "중립 실내광(5000K) · 과거와 현재의 구조적 동형성 부각",
      "주인공", "speech", "도구가 최신화됐는데도 동일한 재작업이 반복되는 현장 포착"),
    bp("전 · 표준 선점 분기점", "1화 오프닝 · 승패 가른 기준선", "CU",
      "규격 문서·도구 클로즈업 · 승패를 가른 표준 경계선을 화면 중앙에 고정",
      "집중 키라이트(5200K) + 배경 감광으로 전환 원리 강조",
      "주인공", "thought", "도구 자체가 아니라 검수 표준을 선점한 팀이 이겼음을 깨닫는 순간"),
    bp("결 · 현재 공정 이식", "1화 결말 · 새 표준 선언", "LOW",
      "로우앵글 미디엄 와이드 · 과거 교훈을 현재 기준선으로 잠그는 결단 구도",
      "청명한 림라이트(5400K)로 다음 회차 변화 예고",
      "주인공", "speech", "검증된 역사적 해법을 오늘 팀 규칙으로 확정하는 엔딩 컷"),
  ],
  "failure-autopsy": [
    bp("기 · 겉보기 정상 가동", "1화 오프닝 · 무리한 일괄 도입", "MS",
      "정면 미디엄 샷 · 기준선 없이 속도만 높인 초기 가동 장면 배치",
      "차가운 형광 주광(5800K)으로 긴장감 있는 작업실 공기 연출",
      null, "narration", "예외 검증 없이 조언만 그대로 따라 적용한 첫 주 풍경"),
    bp("승 · 첫 균열 징후", "1화 오프닝 · 예외 케이스 발생", "ECU",
      "익스트림 클로즈업 · 어긋난 선폭·수치 오류 지점을 적나라하게 확대",
      "강한 측면 경사광(6200K)으로 미세 결함과 그림자 대비 강조",
      "주인공", "thought", "작은 예외 케이스 하나가 전체 공정 오류로 번지는 순간 포착"),
    bp("전 · 연쇄 붕괴 부검", "1화 오프닝 · 마감 직전 병목", "HIGH",
      "하이앵글 부감 샷 · 쌓여 있는 반려 목록과 멈춰 선 동선을 한눈에 조망",
      "상단 단일 콜드 스포트(6400K) + 주변 암부로 실패 원인 해부",
      null, "narration", "기준선 미고정과 사후 검수 누락이 만든 연쇄 지연을 구조적으로 해부"),
    bp("결 · 재발 방지 가드", "1화 결말 · 안전장치 잠금", "OTS",
      "오버더숄더 클로즈업 · 실패 지점에 사전 차단 게이트를 꽂아 넣는 손동작",
      "안정적인 뉴트럴 키라이트(5100K)로 복구 전환 표현",
      "주인공", "speech", "부검에서 찾은 3가지 실패 트리거를 사전 체크리스트로 봉인"),
  ],
  "cross-domain-analogy": [
    bp("기 · 타 산업 정밀 현장", "1화 오프닝 · 이종 산업 기준점", "EWS",
      "익스트림 와이드 매치컷 · 조종석·주방 브리게이드의 정돈된 동선을 전경 배치",
      "선명한 웜-화이트 주광(4600K)으로 규율 있는 현장감 형성",
      null, "narration", "실수가 허용되지 않는 타 산업 현장의 사전 준비 규칙 제시"),
    bp("승 · 창작 현장 대입", "1화 오프닝 · 우리 공정과의 교차", "MCU",
      "미디엄 클로즈업 디졸브 · 타 산업 도구와 현재 작업 도구를 동일 각도로 연결",
      "좌우 색온도 브리지(4800K→5200K)로 두 도메인의 원리 결합",
      "주인공", "thought", "즉흥 변경을 막는 사전 세팅(Mise en place) 원리를 현장에 대입"),
    bp("전 · 준비·실행 분리", "1화 오프닝 · 병목 해체 작동", "MS",
      "2분할 액션 미디엄 샷 · 사전 기준선 세팅과 본 작업 실행을 명확히 구분",
      "명료한 전면 확산광(5000K)으로 동작 가독성 확보",
      "주인공", "speech", "피크 마감 시간에는 규칙을 바꾸지 않고 실행에만 몰입하는 전환"),
    bp("결 · 비유에서 규격으로", "1화 결말 · 현장 프로토콜 완성", "WS",
      "안정된 와이드 샷 · 새 동선 위에서 흔들림 없이 굴러가는 협업 전경",
      "부드러운 자연 주광(5200K)으로 지속 가능한 리듬 마감",
      null, "narration", "이종 산업의 검증된 규율을 팀 고유 워크플로로 정착시킨 결말"),
  ],
  "three-year-backcast": [
    bp("기 · 3년 뒤 표준 미래", "1화 오프닝 · 2029년 기준점", "LOW",
      "로우앵글 호라이즌 샷 · 이미 기본 인프라가 된 3년 뒤 현장을 선명하게 제시",
      "투명한 쿨 림라이트(6000K)로 미래 시점의 시간축 분리",
      null, "narration", "3년 뒤 당연해진 기준에서 오늘의 과도기 논쟁을 내려다보는 도입"),
    bp("승 · 과도기 소음 거르기", "1화 오프닝 · 사라질 단기 유행", "WS",
      "원경 대비 와이드 샷 · 일시적 툴 논쟁을 배경 흐림 처리하고 핵심 역량만 포커스",
      "전경 핀스포트(5600K) + 배경 저채도 감광으로 본질 부각",
      "주인공", "thought", "3년 뒤에는 무의미해질 소모적 논쟁과 끝까지 남을 자산 분리"),
    bp("전 · 역산 마일스톤", "1화 오프닝 · 올해 잠글 핵심 역량", "CU",
      "역산 타임라인 클로즈업 · 3년 뒤에서 오늘 오후로 이어지는 결정적 연결고리",
      "선명한 정면 키라이트(5800K)로 현재 선택의 무게 강조",
      "주인공", "speech", "미래 기준선에서 역산해 지금 당장 고정해야 할 품질 기준 도출"),
    bp("결 · 오늘 첫걸음 착수", "1화 결말 · 현재 시점 실행", "MS",
      "정면 아이레벨 미디엄 샷 · 미래 역산 기준표를 앞에 두고 첫 작업을 여는 인물",
      "따뜻한 실무 주광(5000K)으로 현실 착지감 완성",
      "주인공", "speech", "3년 뒤에도 살아남을 기준선 하나를 오늘 원고부터 바로 적용"),
  ],
  "unit-economics": [
    bp("기 · 표면 비용의 착시", "1화 오프닝 · 보이는 숫자 제시", "HIGH",
      "탑다운 장부 부감 샷 · 표면 구독료·단가 뒤에 가려진 전체 공정 시간표 노출",
      "차가운 정밀 작업광(5200K)으로 비용 구조의 객관성 확보",
      null, "narration", "겉으로 드러난 도입 비용만 보고 의사결정을 서두르는 초기 국면"),
    bp("승 · 숨은 재교육 손실", "1화 오프닝 · 전환 비용 누수", "ECU",
      "수정 타이머·반려 횟수 익스트림 클로즈업 · 실제 인건비 누수 지점 포착",
      "하드 콘트라스트 스포트(5400K)로 손익분기 이탈 경고",
      "주인공", "thought", "초기 4주 적응 기간의 산출량 저하가 표면 비용보다 4배 큰 현실 확인"),
    bp("전 · 손익분기 재설계", "1화 오프닝 · 단위경제 역전식", "MS",
      "좌우 손익 대조 미디엄 샷 · 재작업 감소 전후의 시간당 순산출량 비교",
      "좌측 쿨 톤(5800K)·우측 웜 톤(4600K) 분할 조명으로 전환점 명시",
      "주인공", "speech", "학습 곡선과 재검수 시간까지 포함한 진짜 손익분기 공식 도출"),
    bp("결 · 고효율 구간 집중", "1화 결말 · ROI 기준선 확정", "CU",
      "핵심 공정 1곳 집중 클로즈업 · 가장 회수율이 높은 구간부터 우선 적용",
      "안정적인 키라이트(5000K)로 재무·현장 합의 완결",
      null, "narration", "단위경제가 검증된 단일 병목부터 단계적으로 확장하는 결론"),
  ],
  "myth-vs-reality": [
    bp("기 · 입문자의 흔한 통념", "1화 오프닝 · 널리 퍼진 오해", "MS",
      "정면 대칭 미디엄 샷 · 초심자가 흔히 기대하는 이상적 결과 이미지를 전면에 배치",
      "부드러운 웜 글로우(4200K)로 낙관적 통념 분위기 연출",
      "주인공", "thought", "처음 시작할 때 누구나 믿기 쉬운 대표적인 통념 제시"),
    bp("승 · 현장 제약과의 충돌", "1화 오프닝 · 실무 현실 직면", "CU",
      "근접 클로즈업 · 마감 시계와 실제 품질 편차가 정면으로 부딪히는 표정",
      "차갑고 선명한 직사광(5600K)으로 현실 제약을 즉시 환기",
      "주인공", "speech", "실제 마감 환경에 들어서는 순간 초기 통념이 깨지는 마찰 장면"),
    bp("전 · 오해 대 현실 1:1 교정", "1화 오프닝 · 핵심 기준 교정", "MCU",
      "3/4 미디엄 클로즈업 · 불필요한 기대를 지우고 작동하는 실무 원칙만 남기는 손끝",
      "균일한 뉴트럴 광(5000K)으로 명쾌한 교정 대비 형성",
      null, "narration", "3개월 시행착오를 줄여 주는 통념과 실무 현실의 1:1 대조"),
    bp("결 · 검증된 입문 루틴", "1화 결말 · 첫 주 실전 루틴", "WS",
      "개방형 와이드 샷 · 교정된 기준선으로 흔들림 없이 첫 결과물을 완성하는 전경",
      "밝은 주광(5200K)으로 성장 전환점 마무리",
      "주인공", "speech", "오해를 걷어내고 내일 바로 지킬 수 있는 첫 주 원칙 확정"),
  ],
  "workflow-stack": [
    bp("기 · 복잡한 도구 난립", "1화 오프닝 · 분절된 작업대", "HIGH",
      "오버헤드 와이드 부감 · 여러 도구가 얽혀 핸드오프가 끊기는 작업 화면 조망",
      "평탄한 스튜디오 광(4900K)으로 도구 간 단절 지점 노출",
      null, "narration", "화려한 도구는 많지만 입력·검증·출고 경계가 끊겨 있는 초기 상태"),
    bp("승 · 핸드오프 병목 특정", "1화 오프닝 · 변환 누수 포착", "MCU",
      "화면·펜 교차 미디엄 클로즈업 · 파일 포맷과 규격이 어긋나는 경계 지점 확대",
      "측면 포커스 키라이트(5100K)로 병목 인터페이스 강조",
      "주인공", "thought", "전체 교체 대신 경계 게이트 하나만 꽂으면 풀릴 핵심 병목 식별"),
    bp("전 · 3단계 최소 스택 직결", "1화 오프닝 · 입력-검수-배포 연결", "CU",
      "다이어그램 인서트 클로즈업 · 입력→자동 검수→배포 3단 파이프라인 직결",
      "명료한 하이키 조명(5000K)으로 단순화된 흐름 시각화",
      "주인공", "speech", "올인원 교체 없이 기존 도구 사이에 가벼운 검수 게이트만 결합"),
    bp("결 · 무마찰 출고 가동", "1화 결말 · 내일 바로 가동", "MS",
      "어깨 너머 미디엄 샷 · 정리된 파이프라인으로 막힘없이 출고되는 원고 화면",
      "안정된 뉴트럴 필라이트(4900K)로 실무 정착 표현",
      null, "narration", "최소 도구 조합과 명확한 핸드오프 규칙으로 마감 리듬 안정화"),
  ],
  "uncomfortable-tradeoff": [
    bp("기 · 빨라진 산출의 이면", "1화 오프닝 · 속도 향상의 그늘", "OTS",
      "오버더숄더 미디엄 샷 · 빠르게 완성된 화면 너머로 멈춰 선 주니어의 시선 배치",
      "명암 대비가 깊은 키아로스쿠로 조명(3800K/6000K)으로 양면성 연출",
      null, "narration", "단기 산출 속도는 올랐지만 아무도 말하지 않던 역량 공백 제시"),
    bp("승 · 기본기 상실의 순간", "1화 오프닝 · 예외 상황 정지", "ECU",
      "떨리는 펜끝·눈동자 익스트림 클로즈업 · 자동화 바깥의 예외 앞에서 멈춘 순간",
      "차가운 단일 측면광(6200K) + 짙은 암부로 심리적 긴장 부각",
      "주인공", "thought", "기초 판단력을 훈련할 기회를 놓쳤을 때 위기 대응력이 무너지는 역설"),
    bp("전 · 속도와 역량의 균형선", "1화 오프닝 · 의도적 수동 구간", "MS",
      "마주 본 투샷 · 자동화 위임 구간과 직접 판단할 핵심 구간을 합의하는 장면",
      "따뜻한 키라이트(4200K)와 중립 필라이트로 균형 회복",
      "주인공", "speech", "반복 작업은 위임하되 핵심 연출 판단은 직접 쥐는 경계선 설정"),
    bp("결 · 지속 가능한 숙련", "1화 결말 · 팀 기본기 보존", "LOW",
      "로우앵글 미디엄 샷 · 속도뿐 아니라 판단 기준까지 함께 쌓아 가는 팀의 결단",
      "선명한 골든 림라이트(4400K)로 성찰적 여운 완성",
      null, "narration", "단기 효율과 장기 역량을 동시에 지키는 트레이드오프 원칙 확정"),
  ],
  "scale-10x-01x": [
    bp("기 · 0.1x 1인 제작실 극단", "1화 오프닝 · 1인 초경량 실험", "ECU",
      "밀착 클로즈업 · 1인 작업자가 승인 대기 없이 즉시 결정하고 실행하는 손동작",
      "집중 데스크 키라이트(4600K)로 초고속 의사결정 밀도 강조",
      null, "narration", "규모를 10분의 1로 줄였을 때 의사결정 속도가 모든 절차를 압도하는 국면"),
    bp("승 · 10x 50인 스튜디오 극단", "1화 오프닝 · 다인원 협업 증폭", "EWS",
      "초광각 익스트림 와이드 · 다수 파트와 검수 라인이 동시에 맞물리는 대형 현장",
      "시원한 광역 스튜디오 광(5600K)으로 조직 규모감과 복잡도 대비",
      "주인공", "thought", "규모가 10배 커지는 순간 개인 속도보다 커뮤니케이션 비용이 승부를 가름"),
    bp("전 · 규모별 법칙 역전점", "1화 오프닝 · 스케일 변곡점", "HIGH",
      "상하 비대칭 부감 샷 · 소팀 자율 영역과 대팀 표준 잠금 영역의 분기선 제시",
      "선명한 중립 주광(5400K)으로 규모별 경계 조건 명시",
      "주인공", "speech", "현재 팀 규모에 맞지 않는 타 규모 규칙을 걷어내는 역전 판단"),
    bp("결 · 내 규모 맞춤 설계", "1화 결말 · 적정 스케일 잠금", "WS",
      "안정된 아이레벨 와이드 샷 · 현재 인원 규모에 꼭 맞는 규칙으로 재정렬된 공간",
      "균일한 소프트 주광(5200K)으로 스케일 정합 마감",
      null, "narration", "0.1x와 10x 양극단 검증을 거쳐 현재 팀에 최적화된 기준선 완성"),
  ],
});

export function isExtendedLensId(id: string): id is ExtendedLensId {
  return id in EXTENDED_LENS_BLUEPRINTS;
}

function stripBracketPrefix(text: string): string {
  return text.replace(/^\[[^\]]+\]\s*/u, "").trim();
}

export function buildExtendedLensCutDialogues(
  lens: FreshIdeaLensCardV2,
  sourceTitleKo: string,
  telemetry: FreshIdeasEpisodeTelemetrySnapshot,
): readonly [string, string, string, string] {
  const headline = stripBracketPrefix(lens.headlineKo) || `${sourceTitleKo}의 전환 기준을 세운다`;
  const angle = stripBracketPrefix(lens.angleKo) || `${sourceTitleKo}의 핵심 제약을 점검한다`;
  const firstLead = telemetry.isEmptyDocument ? `1화 오프닝에서 ${headline}` : headline;
  const telemetryLine = telemetry.isEmptyDocument
    ? `초기 원고 수치는 ${EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG} 상태라 첫 3컷 기준선부터 기록한다.`
    : `현재 원고 ${telemetry.cutCount}컷 실측 호흡에 맞춰 ${lens.labelKo} 기준을 적용한다.`;

  return [
    firstLead,
    angle,
    telemetryLine,
    `${sourceTitleKo}에 ${lens.labelKo} 원칙을 잠가 다음 회차 재작업을 차단한다.`,
  ];
}

/**
 * 375px 모바일 말풍선 가독성 예산(공백 제외 <= 45자)에 맞춰 대사를 자연스러운 한국어 절 경계로 분할·정제한다.
 */
export function enforceMobileBalloonBudget(
  rawDialogueKo: string,
  register: KoreanSpeechRegister,
): {
  readonly primaryBalloonKo: string;
  readonly balloonsKo: readonly string[];
  readonly mobileBalloonPassed: boolean;
} {
  const formatted = formatKoreanRegisterSentence(rawDialogueKo, register);
  if (countEpisodeDialogueChars(formatted) <= MOBILE_BALLOON_MAX_CHARS) {
    return Object.freeze({
      primaryBalloonKo: formatted,
      balloonsKo: Object.freeze([formatted]),
      mobileBalloonPassed: true,
    });
  }

  const hasMeasurementTag = formatted.includes(EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG);
  const clauses = formatted
    .split(/(?<=[.?!,])\s+|\s*·\s*|\s*—\s*|\s+(?=하지만|그러나|따라서|그래서|특히|반면)/u)
    .map((part) => part.trim())
    .filter(Boolean);

  const rawChunks: string[] = [];
  for (const clause of clauses.length > 0 ? clauses : [formatted]) {
    if (countEpisodeDialogueChars(clause) <= MOBILE_BALLOON_MAX_CHARS) {
      rawChunks.push(clause);
      continue;
    }
    const words = clause.split(/\s+/u).filter(Boolean);
    let buf = "";
    for (const word of words) {
      const candidate = buf ? `${buf} ${word}` : word;
      if (countEpisodeDialogueChars(candidate) <= 40) {
        buf = candidate;
      } else {
        if (buf) rawChunks.push(buf);
        buf = word.slice(0, MOBILE_BALLOON_MAX_CHARS);
      }
    }
    if (buf) rawChunks.push(buf);
  }

  const normalizedBalloons = rawChunks.slice(0, 3).map((chunk, idx, arr) =>
    idx === arr.length - 1 ? formatKoreanRegisterSentence(chunk, register) : chunk.replace(/!+/gu, ""),
  );

  if (
    hasMeasurementTag &&
    normalizedBalloons.length > 0 &&
    !normalizedBalloons[0]!.includes(EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG)
  ) {
    const taggedIdx = normalizedBalloons.findIndex((b) =>
      b.includes(EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG),
    );
    if (taggedIdx > 0) {
      const picked = normalizedBalloons[taggedIdx]!;
      normalizedBalloons.splice(taggedIdx, 1);
      normalizedBalloons.unshift(picked);
    }
  }

  const safeBalloons =
    normalizedBalloons.length > 0 ? normalizedBalloons : [formatted.slice(0, MOBILE_BALLOON_MAX_CHARS)];
  const allWithinLimit = safeBalloons.every(
    (b) => countEpisodeDialogueChars(b) <= MOBILE_BALLOON_MAX_CHARS,
  );

  return Object.freeze({
    primaryBalloonKo: safeBalloons[0]!,
    balloonsKo: Object.freeze(safeBalloons),
    mobileBalloonPassed: allWithinLimit,
  });
}
