/**
 * 보조 기기 5종 안내 카드 카탈로그 (쉬운 순 -> 고급 순).
 *
 * - 각 기기별 3단계 쉬운 한국어 연결 가이드, 3줄 '안 될 때' 문제 해결,
 *   원클릭 추천 프리셋, 라이브 테스트 패드 매핑 슬롯 메타데이터를 정의한다.
 */

import type { PeripheralDeviceCardId } from "./browser-hardware-capability-probe";
import type { PeripheralControlSlotId, PeripheralPresetId } from "./peripheral-bus-adapters";

export interface DeviceGuideSlotDescriptor {
  readonly slotId: PeripheralControlSlotId;
  readonly labelKo: string;
  readonly physicalCueKo: string;
}

export interface MultiDeviceGuideCardSpec {
  readonly id: PeripheralDeviceCardId;
  readonly order: 1 | 2 | 3 | 4 | 5;
  readonly difficultyBadgeKo: string;
  readonly titleKo: string;
  readonly subtitleKo: string;
  readonly experimental: boolean;
  readonly recommendedPresetId: PeripheralPresetId;
  readonly recommendedPresetLabelKo: string;
  readonly connectionStepsKo: readonly [string, string, string];
  readonly troubleshootingKo: readonly [string, string, string];
  readonly mappingSlots: readonly DeviceGuideSlotDescriptor[];
}

export const QR_PALETTE_OKLCH_SWATCHES: readonly {
  readonly id: string;
  readonly labelKo: string;
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly cssOklch: string;
}[] = Object.freeze([
  Object.freeze({ id: "ink-forest", labelKo: "먹색 선화", l: 0.28, c: 0.04, h: 162, cssOklch: "oklch(0.28 0.04 162)" }),
  Object.freeze({ id: "warm-skin", labelKo: "따뜻한 피부톤", l: 0.84, c: 0.06, h: 55, cssOklch: "oklch(0.84 0.06 55)" }),
  Object.freeze({ id: "sunset-coral", labelKo: "노을 강조색", l: 0.68, c: 0.14, h: 32, cssOklch: "oklch(0.68 0.14 32)" }),
  Object.freeze({ id: "dusk-blue", labelKo: "밤하늘 음영", l: 0.45, c: 0.09, h: 245, cssOklch: "oklch(0.45 0.09 245)" }),
]);

export type DeviceFocusGroup = "all" | "draw" | "mobile" | "vrm";

export function matchesDeviceFocusGroup(cardId: string, group: DeviceFocusGroup): boolean {
  if (group === "all") return true;
  if (group === "draw") return cardId === "foot-pedal-clutch" || cardId === "gamepad-webmidi-dial";
  if (group === "mobile") return cardId === "qr-phone-palette" || cardId === "eink-redline-board" || cardId === "smartwatch-ble-bridge";
  return cardId === "camera-vrm-lipsync-track";
}

export const MULTI_DEVICE_GUIDE_CARDS: readonly MultiDeviceGuideCardSpec[] = Object.freeze([
  Object.freeze({
    id: "qr-phone-palette",
    order: 1,
    difficultyBadgeKo: "1단계 · 가장 쉬움",
    titleKo: "구형 스마트폰 QR 팔레트 · 3D 조명 리모컨",
    subtitleKo: "안 쓰는 스마트폰 카메라로 QR만 비추면 30초 안에 보조 팔레트와 3D 조명 각도 리모컨으로 변신합니다.",
    experimental: false,
    recommendedPresetId: "coloring-background",
    recommendedPresetLabelKo: "채색·배경 집중 프리셋",
    connectionStepsKo: Object.freeze([
      "PC 화면에 뜬 QR 코드를 구형 스마트폰 기본 카메라로 비춥니다.",
      "앱 설치 없이 열린 리모컨 화면에서 색 스와치나 3D 조명 각도를 터치합니다.",
      "30초 페어링 세션이 만료되면 새로고침 버튼으로 즉시 새 QR을 발급합니다.",
    ] as const),
    troubleshootingKo: Object.freeze([
      "QR 연결이 끊기면 PC와 스마트폰이 같은 Wi-Fi인지 먼저 확인해 주세요.",
      "30초가 지나 만료 안내가 뜨면 'QR 새로 발급'을 눌러 새 세션으로 연결하세요.",
      "카메라가 QR을 못 읽으면 화면 밝기를 한 단계 높이고 20cm 거리에서 비춰 주세요.",
    ] as const),
    mappingSlots: Object.freeze([
      Object.freeze({ slotId: "pad-a", labelKo: "리모컨 보조 버튼 A", physicalCueKo: "화면 좌하단" }),
      Object.freeze({ slotId: "pad-b", labelKo: "리모컨 보조 버튼 B", physicalCueKo: "화면 우하단" }),
    ]),
  }),
  Object.freeze({
    id: "foot-pedal-clutch",
    order: 2,
    difficultyBadgeKo: "2단계 · 모든 브라우저 지원",
    titleKo: "3스위치 USB · 블루투스 풋 페달 클러치",
    subtitleKo: "펜을 쥔 손을 떼지 않고 발로 밟는 동안만 지우개·스포이드를 켜고, 떼면 원래 펜으로 안전하게 돌아옵니다.",
    experimental: false,
    recommendedPresetId: "webtoon-inking",
    recommendedPresetLabelKo: "웹툰 선화 기본 프리셋",
    connectionStepsKo: Object.freeze([
      "3스위치 풋 페달을 USB로 꽂거나 OS 블루투스 설정에서 키보드로 먼저 연결합니다.",
      "페달 전용 설정 앱에서 왼발·가운데·오른발 키를 F13·F14·F15로 맞춥니다.",
      "아래 테스트 패드에서 페달을 밟아 불이 들어오는지와 지연 시간(ms)을 확인합니다.",
    ] as const),
    troubleshootingKo: Object.freeze([
      "페달을 밟아도 반응이 없으면 브라우저 창을 한 번 클릭해 입력 포커스를 맞춰 주세요.",
      "지우개가 계속 켜져 보이면 창 밖을 클릭하거나 '안전 복귀'를 눌러 클러치를 초기화하세요.",
      "일부 페달이 영문 키를 보낸다면 페달 제조사 유틸리티에서 F13~F15로 바꿔 주세요.",
    ] as const),
    mappingSlots: Object.freeze([
      Object.freeze({ slotId: "pedal-left", labelKo: "왼발 페달 (누른 동안 클러치)", physicalCueKo: "F13" }),
      Object.freeze({ slotId: "pedal-middle", labelKo: "가운데 페달", physicalCueKo: "F14" }),
      Object.freeze({ slotId: "pedal-right", labelKo: "오른발 페달", physicalCueKo: "F15" }),
    ]),
  }),
  Object.freeze({
    id: "gamepad-webmidi-dial",
    order: 3,
    difficultyBadgeKo: "3단계 · 아날로그 정밀 조절",
    titleKo: "게임패드(Joy-Con · DualSense) & WebMIDI 다이얼",
    subtitleKo: "한 손 게임패드 스틱으로 캔버스를 360° 돌리고, MIDI 노브(0~127)로 브러시 크기와 불투명도를 부드럽게 조절합니다.",
    experimental: false,
    recommendedPresetId: "one-hand-accessibility",
    recommendedPresetLabelKo: "한 손 접근성 프리셋",
    connectionStepsKo: Object.freeze([
      "Joy-Con, DualSense 또는 USB MIDI 컨트롤러를 PC에 연결합니다.",
      "게임패드 버튼을 한 번 누르면 브라우저가 컨트롤러를 자동 인식합니다(MIDI는 Chrome·Edge 권장).",
      "아래 가상 다이얼과 스틱 테스트로 데드존 필터링과 단축키 배치를 바로 확인합니다.",
    ] as const),
    troubleshootingKo: Object.freeze([
      "스틱을 놓았는데도 캔버스가 미세하게 돌아가면 데드존(16%) 내 중립 보정이 자동 차단합니다.",
      "MIDI 노브가 보이지 않으면 Safari 대신 데스크톱 Chrome 또는 Edge로 열어 주세요.",
      "DualSense 트리거 저항감은 브라우저 정책상 유선 USB 연결에서 가장 안정적으로 동작합니다.",
    ] as const),
    mappingSlots: Object.freeze([
      Object.freeze({ slotId: "dial-cw", labelKo: "다이얼 시계 방향", physicalCueKo: "CC +" }),
      Object.freeze({ slotId: "dial-ccw", labelKo: "다이얼 반시계 방향", physicalCueKo: "CC -" }),
      Object.freeze({ slotId: "pad-rb", labelKo: "어깨 버튼 (RB / R1)", physicalCueKo: "R1" }),
    ]),
  }),
  Object.freeze({
    id: "smartwatch-ble-bridge",
    order: 4,
    difficultyBadgeKo: "4단계 · 실험적",
    titleKo: "스마트워치 BLE 브리지",
    subtitleKo: "손목 크라운으로 브러시 굵기를 미세 조절하고, 마감 일정에 맞춘 가벼운 비의료 타이머 진동을 받습니다.",
    experimental: true,
    recommendedPresetId: "webtoon-inking",
    recommendedPresetLabelKo: "웹툰 선화 기본 프리셋",
    connectionStepsKo: Object.freeze([
      "데스크톱 Chrome 또는 Edge에서 HTTPS 주소로 툰스튜디오를 엽니다.",
      "워치 컴패니언 모드에서 블루투스 페어링을 켜고 연결 버튼을 누릅니다.",
      "크라운 회전 시 브러시 굵기 변화와 마감 타이머 진동 패턴을 테스트합니다.",
    ] as const),
    troubleshootingKo: Object.freeze([
      "Safari와 iPadOS는 웹 블루투스를 지원하지 않으므로 데스크톱 Chrome·Edge를 이용해 주세요.",
      "워치가 검색 목록에 안 뜨면 기존 폰과의 동시 BLE 점유를 잠시 해제한 뒤 다시 시도하세요.",
      "이 기능은 실험적이며 마감 타이머 진동 전용으로 심박·건강 등 생체·의료 측정은 하지 않습니다.",
    ] as const),
    mappingSlots: Object.freeze([
      Object.freeze({ slotId: "dial-cw", labelKo: "워치 크라운 올리기", physicalCueKo: "크라운 +" }),
      Object.freeze({ slotId: "dial-ccw", labelKo: "워치 크라운 내리기", physicalCueKo: "크라운 -" }),
    ]),
  }),
  Object.freeze({
    id: "eink-redline-board",
    order: 5,
    difficultyBadgeKo: "5단계 · 초저대역 교정",
    titleKo: "E-Ink 15 KB/s 이하 초저대역 교정 보드",
    subtitleKo: "애니메이션을 완전히 끈 흑백 고대비 전용 주소로 E-Ink 태블릿에서 눈 피로 없이 콘티·레드라인을 검수합니다.",
    experimental: false,
    recommendedPresetId: "coloring-background",
    recommendedPresetLabelKo: "채색·배경 집중 프리셋",
    connectionStepsKo: Object.freeze([
      "아래에서 회차와 페이지를 골라 무애니메이션 흑백 교정 전용 주소를 확인합니다.",
      "Boox·reMarkable·Kindle 등 E-Ink 기기 브라우저에서 해당 주소를 엽니다.",
      "교정선을 그으면 정수 차분으로 압축되어 15 KB/s 이하 대역폭만 사용해 즉시 반영됩니다.",
    ] as const),
    troubleshootingKo: Object.freeze([
      "E-Ink 화면 잔상이 남으면 기기 기본 리프레시 모드를 '일반(Regal)'으로 바꿔 주세요.",
      "긴 메모선을 한 번에 많이 그어도 자동 간소화가 작동해 15 KB/s 상한을 넘지 않습니다.",
      "공용 와이파이가 느린 환경에서도 흑백 전용 주소는 이미지 애니메이션을 불러오지 않습니다.",
    ] as const),
    mappingSlots: Object.freeze([
      Object.freeze({ slotId: "pad-rb", labelKo: "페이지 넘기기 버튼", physicalCueKo: "다음 페이지" }),
    ]),
  }),
]);
