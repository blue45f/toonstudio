import type { LocalizedText } from "./engineering-story-content";

/**
 * `/about/technology/guides` 보조 디바이스 6대 연동 기술 매뉴얼 정본 데이터.
 * - `/devices` 멀티기기 연결 허브의 사실 모델(패시브 프로브, Safari/iPadOS 제약, QR 30초 TTL 세션,
 *   풋 페달 F13~F15 클러치, 16% 스틱 데드존, 온디바이스 VRM Face-Lock, E-Ink 15 KB/s)과 정합성을 맞춘다.
 * - 도메인 경계 준수를 위해 `creator` 내부 모듈을 직접 import하지 않고 독립 문서 모델로 유지한다.
 */

export const COMPANION_HUB_ROUTE = "/devices" as const;
export const INFRASTRUCTURE_ARCHITECTURE_ROUTE = "/about/technology/infrastructure" as const;

export type CompanionDeviceCategoryId = "all" | "input" | "companion" | "compute";

export type CompanionDeviceGuideId =
  | "one-hand-dial-keypad"
  | "pen-tablet-stylus"
  | "mobile-companion-palette"
  | "camera-vrm-pose-capture"
  | "dual-monitor-popup-workspace"
  | "home-gpu-remote-render-node";

export type BrowserSupportLevel = "full" | "partial" | "fallback";

export interface CompanionCategoryOption {
  readonly id: CompanionDeviceCategoryId;
  readonly label: LocalizedText;
}

export interface BrowserSupportEntry {
  readonly browser: LocalizedText;
  readonly level: BrowserSupportLevel;
  readonly note: LocalizedText;
}

export interface NodeModeComparisonRow {
  readonly criterion: LocalizedText;
  readonly browserTabMode: LocalizedText;
  readonly companionAppMode: LocalizedText;
}

export interface HomeNodePairingStage {
  readonly order: 1 | 2 | 3;
  readonly title: LocalizedText;
  readonly detail: LocalizedText;
}

export interface HomeNodeFallbackTier {
  readonly tier: 1 | 2 | 3;
  readonly label: LocalizedText;
  readonly condition: LocalizedText;
  readonly behavior: LocalizedText;
}

export interface CompanionDeviceManual {
  readonly id: CompanionDeviceGuideId;
  readonly number: string;
  readonly category: Exclude<CompanionDeviceCategoryId, "all">;
  readonly categoryBadge: LocalizedText;
  readonly title: LocalizedText;
  readonly subtitle: LocalizedText;
  readonly protocolSummary: LocalizedText;
  readonly capabilities: readonly LocalizedText[];
  readonly setupSteps: readonly LocalizedText[];
  readonly browserSupport: readonly BrowserSupportEntry[];
  readonly precautions: readonly LocalizedText[];
  readonly modeComparison?: readonly NodeModeComparisonRow[];
  readonly pairingStages?: readonly HomeNodePairingStage[];
  readonly fallbackTiers?: readonly HomeNodeFallbackTier[];
}

const t = (ko: string, en: string): LocalizedText => ({ ko, en });

const support = (
  browserKo: string,
  browserEn: string,
  level: BrowserSupportLevel,
  noteKo: string,
  noteEn: string,
): BrowserSupportEntry => ({
  browser: t(browserKo, browserEn),
  level,
  note: t(noteKo, noteEn),
});

export const COMPANION_DEVICE_CATEGORIES: readonly CompanionCategoryOption[] = [
  { id: "all", label: t("전체 6종", "All 6 guides") },
  { id: "input", label: t("입력 · 펜 · 다이얼", "Input, pen & dial") },
  { id: "companion", label: t("동반 화면 · 카메라", "Companion & camera") },
  { id: "compute", label: t("홈 GPU 원격 렌더", "Home GPU render") },
];

export const BROWSER_SUPPORT_LABELS: Readonly<Record<BrowserSupportLevel, LocalizedText>> = {
  full: t("완전 지원", "Full support"),
  partial: t("부분 지원", "Partial support"),
  fallback: t("대체 경로", "Fallback path"),
};

export const COMPANION_DEVICE_MANUALS: readonly CompanionDeviceManual[] = [
  {
    id: "one-hand-dial-keypad",
    number: "01",
    category: "input",
    categoryBadge: t("입력 · 왼손 제어", "Input · One-hand"),
    title: t("한손 다이얼 · 왼손 단축키패드", "One-hand dial & left-hand shortcut keypad"),
    subtitle: t(
      "WebHID · Gamepad API · 키맵핑으로 브러시 크기, 캔버스 회전, 실행 취소, 타임라인 스크럽을 펜에서 손을 떼지 않고 조작합니다.",
      "Control brush size, canvas rotation, undo, and timeline scrubbing via WebHID, Gamepad API, and key mapping without lifting your pen.",
    ),
    protocolSummary: t(
      "WebHID · Gamepad API · WebMIDI CC(0~127) · 키보드 F13~F15 풋 페달 클러치",
      "WebHID · Gamepad API · WebMIDI CC(0–127) · F13–F15 keyboard clutch",
    ),
    capabilities: [
      t("브러시 크기 · 불투명도 연속 조절", "Continuous brush size & opacity dial"),
      t("360° 캔버스 회전(16% 스틱 데드존 보정)", "360° canvas rotation with 16% stick deadzone"),
      t("실행 취소 · 다시 실행 · 타임라인 스크럽", "Undo, redo & timeline scrub"),
      t("누른 동안 지우개 · 스포이드 클러치", "Hold-to-activate eraser & eyedropper clutch"),
    ],
    setupSteps: [
      t("HTTPS 주소로 ToonStudio를 연 뒤 다이얼·왼손 키패드·게임패드를 USB 또는 블루투스로 PC에 연결합니다.", "Open ToonStudio over HTTPS and connect your dial, left-hand keypad, or gamepad via USB or Bluetooth."),
      t("게임패드는 버튼 1회 입력으로 브라우저 감지를 깨우고, 풋 페달·매크로 패드는 F13~F15 등 충돌 없는 키로 지정합니다.", "Press any gamepad button once to wake browser detection, and assign conflict-free keys such as F13–F15 on macro pads or pedals."),
      t("멀티기기 연결 허브(/devices)에서 추천 프리셋(웹툰 선화·채색·한 손 접근성)을 적용하거나 브러시 크기·회전·실행 취소·타임라인 스크럽을 슬롯별로 매핑합니다.", "Apply a preset or bind brush size, rotation, undo, and timeline scrub per slot in the multi-device hub (/devices)."),
      t("라이브 테스트 패드에서 입력 점등과 지연 시간(ms), 창 전환 시 클러치 안전 복귀를 점검합니다.", "Verify key lighting, latency (ms), and safe clutch release on window blur in the live test pad."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱)", "Chrome & Edge (Desktop)", "full", "WebHID · WebMIDI · Gamepad API · 키맵핑 모두 지원", "Supports WebHID, WebMIDI, Gamepad API & keymaps"),
      support("Safari (macOS)", "Safari (macOS)", "partial", "Gamepad API · 키맵핑 지원, WebHID · WebMIDI 미지원", "Gamepad & keymaps work; no WebHID or WebMIDI"),
      support("iPadOS · 모바일", "iPadOS & Mobile", "fallback", "블루투스 키보드 단축키 및 게임패드 경로로 대체", "Use Bluetooth keyboard shortcuts or gamepad"),
      support("Firefox (데스크톱)", "Firefox (Desktop)", "partial", "Gamepad API · WebMIDI · 키맵핑 지원, WebHID 미지원", "Gamepad, WebMIDI & keymaps work; no WebHID"),
    ],
    precautions: [
      t("WebHID·WebMIDI·Gamepad 연결은 HTTPS 보안 컨텍스트에서만 활성화되며, 페이지 진입 시 강제 권한 팝업을 띄우지 않습니다.", "WebHID, WebMIDI, and Gamepad require an HTTPS secure context and never trigger unsolicited permission popups on entry."),
      t("브라우저 창 포커스가 벗어나면(window blur / visibilitychange) 눌린 클러치 상태를 자동 해제해 지우개 고착을 막습니다.", "Active hold-clutches automatically release on window blur or tab switch to prevent stuck eraser states."),
      t("Safari·iPadOS에서는 WebHID·WebMIDI가 제한되므로 다이얼 직접 연결은 Chrome·Edge를 권장하고, 키보드 매핑은 전 브라우저에서 쓸 수 있습니다.", "Safari and iPadOS do not expose WebHID/WebMIDI; use Chrome or Edge for direct dials, or universal keyboard mapping everywhere."),
    ],
  },
  {
    id: "pen-tablet-stylus",
    number: "02",
    category: "input",
    categoryBadge: t("입력 · 필압 · 기울기", "Input · Pen & tilt"),
    title: t("펜 태블릿 · 액정 타블렛 · 스타일러스", "Pen tablet, pen display & stylus"),
    subtitle: t(
      "PointerEvents 기반으로 필압, tiltX/tiltY 기울기, 배럴 회전(twist), 호버 지연 최소화, 손바닥 거부를 캔버스에 전달합니다.",
      "Deliver pen pressure, tiltX/tiltY, barrel twist, low-latency hover, and palm rejection through PointerEvents.",
    ),
    protocolSummary: t(
      "PointerEvents (pressure · tiltX/Y · twist) · Coalesced/Predicted Events · touch-action: none",
      "PointerEvents (pressure, tiltX/Y, twist) · Coalesced/Predicted Events · touch-action: none",
    ),
    capabilities: [
      t("필압(0.0~1.0) · 속도 연동 굵기 곡선", "Pressure (0.0–1.0) & velocity taper curve"),
      t("tiltX / tiltY 기울기 음영 및 브러시 각도", "tiltX/tiltY shading & brush angle"),
      t("배럴 회전(twist) 지원 펜 자동 반영", "Automatic barrel twist for supported pens"),
      t("펜 호버 지연 최소화 · 손바닥 거부", "Low-latency hover & palm rejection"),
    ],
    setupSteps: [
      t("OS 타블렛 드라이버에서 Windows Ink(Windows) 또는 표준 펜 입력(macOS)을 켜서 브라우저에 필압·기울기 값이 전달되도록 맞춥니다.", "Enable Windows Ink on Windows or standard pen input on macOS in your tablet driver so pressure and tilt reach the browser."),
      t("브라우저 화면 확대율을 100%로 맞추고, 액정 타블렛은 기본 모니터 배율과 좌표 보정을 1회 확인합니다.", "Set browser zoom to 100% and verify display scaling and pen calibration once on pen displays."),
      t("스튜디오 브러시 환경에서 '펜 전용 입력(손바닥 거부)'과 필압 곡선, 호버 커서 미리보기를 작업 습관에 맞게 선택합니다.", "Enable pen-only palm rejection, choose your pressure curve, and toggle hover preview in studio brush settings."),
      t("캔버스에서 필압 강약, 45° 기울기 음영, 펜 축 회전 시 브러시 팁 방향이 정상 반영되는지 확인합니다.", "Test light-to-firm strokes, 45° tilt shading, and barrel rotation directly on the canvas."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱)", "Chrome & Edge (Desktop)", "full", "필압 · tiltX/Y · twist · Coalesced/Predicted 이벤트 지원", "Full pressure, tiltX/Y, twist, coalesced & predicted events"),
      support("Safari (macOS)", "Safari (macOS)", "partial", "기본 펜 입력은 동작하나 macOS 드라이버 조합에 따라 필압·기울기·twist 전달이 제한될 수 있음(Chrome·Edge 권장)", "Basic pen input works, but pressure, tilt, and twist vary by macOS tablet driver (Chrome/Edge recommended)"),
      support("iPadOS Safari · 스타일러스", "iPadOS Safari & Stylus", "full", "필압 · 기울기 · 호버(지원 기기) · 터치 분리 손바닥 거부", "Pressure, tilt, hover (supported models) & palm rejection"),
      support("Firefox (데스크톱)", "Firefox (Desktop)", "partial", "필압 · 기울기 지원, 일부 드라이버에서 예측 포인트 간격 차이", "Pressure & tilt work; predicted-point cadence varies by driver"),
    ],
    precautions: [
      t("Windows에서 타블렛 드라이버의 Windows Ink가 꺼져 있으면 필압이 0.5 고정값으로 들어올 수 있습니다.", "Disabling Windows Ink in tablet drivers on Windows can lock browser pen pressure to a flat 0.5."),
      t("캔버스 영역은 touch-action: none과 주 펜 포인터 잠금으로 손바닥·보조 손가락 오입력을 줄입니다.", "The canvas enforces touch-action: none and primary-pointer locking to reject palm and accidental finger touches."),
      t("마우스 제스처 브라우저 확장 프로그램이 우클릭·호버 이벤트를 가로채면 펜 사이드 버튼 지연이 생길 수 있어 예외 등록을 권장합니다.", "Exclude ToonStudio from mouse-gesture browser extensions that intercept hover or side-button events."),
    ],
  },
  {
    id: "mobile-companion-palette",
    number: "03",
    category: "companion",
    categoryBadge: t("동반 기기 · QR 리모컨", "Companion · QR remote"),
    title: t("스마트폰 · 보조 태블릿 동반 팔레트 & 리모컨", "Smartphone & tablet companion palette & remote"),
    subtitle: t(
      "별도 앱 설치 없이 단기 QR 스캔(30초 TTL)으로 빠르게 연결해 캔버스 밖 색상환, 레이어, 레퍼런스, 마감 타이머, 음성 메모를 손안에 띄웁니다.",
      "Pair a phone or spare tablet quickly via a short-lived QR code (30s TTL) with no app install for off-canvas color wheel, layers, references, deadline timer, and voice memos.",
    ),
    protocolSummary: t(
      "단기 QR 세션(30초 TTL) · 단조 시퀀스 재전송 차단 · WebRTC 데이터 채널 / 로컬 채널",
      "Short-lived QR session (30s TTL) · monotonic sequence guard · WebRTC data channel / local fallback",
    ),
    capabilities: [
      t("캔버스 밖 OKLCH 색상환 · 스와치 팔레트", "Off-canvas OKLCH color wheel & swatches"),
      t("레이어 전환 · 3D 조명 각도 리모컨", "Layer switcher & 3D light angle remote"),
      t("레퍼런스 보드 · 마감 타이머 확인", "Reference board & deadline timer"),
      t("음성 메모(Push-to-Talk) 컷 주석 기록", "Push-to-talk voice memo panel notes"),
    ],
    setupSteps: [
      t("메인 작업 PC의 스튜디오 상단 메뉴 또는 멀티기기 연결 허브(/devices)에서 동반 리모컨 QR 코드를 띄웁니다.", "Open the companion remote QR code from the desktop studio bar or the multi-device hub (/devices)."),
      t("스마트폰이나 보조 태블릿 기본 카메라로 QR을 비춰 30초 세션 유효 시간 안에 모바일 웹 리모컨을 엽니다(동일 Wi-Fi 기준 약 10초 안팎 연결).", "Scan the QR code with your phone or tablet camera within the 30-second token TTL to open the zero-install mobile web remote (typically around 10 seconds on the same Wi-Fi)."),
      t("색상환·레이어·레퍼런스·마감 타이머·음성 메모 중 작업 단계에 맞는 패널을 선택해 메인 캔버스 밖으로 도구를 분리합니다.", "Switch between color wheel, layers, references, deadline timer, and voice memo to keep your main canvas uncluttered."),
      t("30초 세션 토큰이 만료되면 'QR 새로 발급' 버튼으로 새 토큰을 발급해 다시 연결합니다.", "If the 30-second pairing token expires, issue a fresh QR token with one click to reconnect."),
    ],
    browserSupport: [
      support("Chrome · Edge (PC + Android)", "Chrome & Edge (Desktop + Android)", "full", "QR 스캔 직결 · 저지연 색상·레이어·음성 메모 동기화", "Direct QR pairing with low-latency palette, layer & voice sync"),
      support("Safari (macOS)", "Safari (macOS)", "full", "설치 없이 호스트 QR 발급 및 동반 제어 지원", "Host QR issuance and companion control without installs"),
      support("iOS · iPadOS Safari", "iOS & iPadOS Safari", "full", "카메라 QR 연결 지원(기울기 조명 연동은 탭 권한 1회 필요)", "Camera QR pairing; tilt-lighting requests 1-tap permission"),
      support("Firefox (PC + Android)", "Firefox (Desktop + Android)", "full", "표준 WebRTC 및 로컬 채널 리모컨 동작", "Works over standard WebRTC or local channel"),
    ],
    precautions: [
      t("가장 빠른 응답을 위해 PC와 모바일 기기를 같은 Wi-Fi에 두고, 화면 밝기가 너무 낮으면 QR 인식이 지연될 수 있습니다.", "Keep desktop and mobile on the same Wi-Fi for lowest latency and raise screen brightness if QR scanning slows down."),
      t("모든 리모컨 명령은 세션 토큰과 단조 증가 시퀀스 번호를 검증해 지연된 중복 패킷이 최신 색상을 덮어쓰지 않도록 보호합니다.", "Every remote command checks session binding and monotonic sequence numbers so delayed duplicates do not overwrite newer edits."),
      t("iOS 기기에서 3D 조명 기울기 연동을 켤 때는 사용자 탭 직후에만 센서 권한을 요청합니다.", "On iOS, motion sensor permission for 3D light tilt is requested strictly after an explicit user tap."),
    ],
  },
  {
    id: "camera-vrm-pose-capture",
    number: "04",
    category: "companion",
    categoryBadge: t("카메라 · 온디바이스 VRM", "Camera · On-device VRM"),
    title: t("웹캠 · 모바일 카메라 실시간 VRM 표정·포즈 트래킹", "Webcam & mobile camera live VRM face & pose tracking"),
    subtitle: t(
      "온디바이스 MediaPipe 추론으로 카메라 영상을 브라우저 로컬에서 처리하며 VRM 표정·포즈와 Face-Lock 비율 앵커를 실시간 연동합니다.",
      "Run on-device MediaPipe inference locally in the browser to drive VRM expressions, poses, and Face-Lock proportion anchors without uploading camera video.",
    ),
    protocolSummary: t(
      "온디바이스 MediaPipe · ARKit 52-블렌드셰이프 8종 감정 스냅 · Face-Lock 비율 앵커",
      "On-device MediaPipe · ARKit 52-blendshape emotion snap · Face-Lock ratio anchor",
    ),
    capabilities: [
      t("카메라 영상 원격 업로드 비사용(브라우저 로컬 추론 후 폐기)", "No remote video upload; frames stay in local memory"),
      t("ARKit 52-블렌드셰이프 → 웹툰 8종 감정 스냅", "ARKit 52 blendshapes snapped to 8 comic emotions"),
      t("감쇠 시선 벡터 보정으로 자연스러운 눈맞춤", "Damped gaze target for natural eye contact"),
      t("Face-Lock 앵커로 컷 간 눈높이·턱폭 비율 편차 점검", "Face-Lock anchor tracking eye-line & jaw proportion drift"),
    ],
    setupSteps: [
      t("HTTPS 환경에서 PC 웹캠 또는 연속성·모바일 카메라가 OS에 정상 인식되었는지 확인합니다.", "Verify your webcam or mobile camera is recognized by the OS in an HTTPS session."),
      t("스튜디오 VRM 캐릭터 패널에서 '온디바이스 트래킹 시작'을 누르고 브라우저 카메라 접근을 1회 허용합니다.", "Start on-device tracking in the studio VRM panel and grant camera access once."),
      t("정면 중립 표정으로 기준 자세를 잡은 뒤, 캐릭터별 Face-Lock 기준 비율(눈높이·콧대·턱폭)을 잠급니다.", "Calibrate with a neutral front pose and lock the character's Face-Lock reference ratios."),
      t("표정 스냅과 포즈 반영을 실시간 확인하고, 작업이 끝나면 정지 버튼으로 카메라 스트림을 해제합니다.", "Preview live expressions and poses, then stop tracking to release the camera stream."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱)", "Chrome & Edge (Desktop)", "full", "WebGL/WebGPU 가속 온디바이스 MediaPipe 추론(정면 조명·권장 데스크톱 기준 약 30~60fps, 기기·조명에 따라 변동)", "GPU-accelerated on-device MediaPipe (roughly 30–60 fps on recommended desktops under even lighting; varies by hardware)"),
      support("Safari (macOS)", "Safari (macOS)", "full", "getUserMedia + 온디바이스 WASM/WebGL 표정·포즈 추론", "Supports getUserMedia with on-device WASM/WebGL inference"),
      support("iPadOS · 모바일 브라우저", "iPadOS & Mobile", "partial", "전면 카메라 지원, 발열 방지를 위해 장시간 사용 시 프레임 간격 완화", "Front camera works; throttles frame cadence to limit heat"),
      support("Firefox (데스크톱)", "Firefox (Desktop)", "full", "getUserMedia + 온디바이스 WASM 추론 동작", "Supports getUserMedia and on-device WASM inference"),
    ],
    precautions: [
      t("원본 카메라 프레임은 원격 서버로 전송하지 않으며, 브라우저 로컬 메모리에서 랜드마크 좌표만 계산한 뒤 프레임 참조를 해제합니다.", "Raw camera frames are not sent to remote servers; only landmark coordinates are computed locally before releasing frame buffers."),
      t("강한 역광이나 어두운 방에서는 눈·입 랜드마크 떨림이 커지므로 정면 확산 조명에서 중립 보정하는 편이 안정적입니다.", "Avoid harsh backlighting and calibrate under even front light to minimize eye and mouth landmark jitter."),
      t("트래킹 종료나 탭 이탈 시 모든 MediaStreamTrack.stop()을 호출해 카메라 점유를 해제하도록 처리합니다(표시등 소등 시점은 OS·브라우저에 따라 다를 수 있음).", "Stopping tracking or leaving the tab invokes MediaStreamTrack.stop() on active tracks to release capture (indicator LED timing depends on OS and browser)."),
    ],
  },
  {
    id: "dual-monitor-popup-workspace",
    number: "05",
    category: "companion",
    categoryBadge: t("멀티스크린 · 82% 이상 캔버스", "Multi-screen · ≥ 82% canvas"),
    title: t("보조 모니터 · 듀얼 팝업 워크스페이스", "Secondary monitor & dual popup workspace"),
    subtitle: t(
      "메인 화면에 82% 이상 순수 캔버스 영역을 확보하고, 네비게이터·레퍼런스·검수 콘솔을 보조 모니터 독립 창으로 분리합니다.",
      "Keep at least 82% of your primary screen for pure canvas while popping navigator, references, and review console onto a secondary monitor.",
    ),
    protocolSummary: t(
      "독립 팝업 창(window.open) · BroadcastChannel 동기화 · Window Management API · E-Ink 15 KB/s 교정 뷰",
      "Detached popups (window.open) · BroadcastChannel sync · Window Management API · E-Ink 15 KB/s view",
    ),
    capabilities: [
      t("메인 액정 타블렛 82% 이상 캔버스 + 44px 단일 바 유지", "Preserve ≥ 82% primary canvas & single 44px context bar"),
      t("네비게이터 · 전체 스크롤 미리보기 독립 창", "Detached navigator & vertical scroll preview window"),
      t("레퍼런스 · 대본 · 검수 레드라인 콘솔 분리", "Detached reference, script & redline review console"),
      t("E-Ink 보조 기기용 15 KB/s 이하 흑백 교정 주소 지원", "Sub-15 KB/s monochrome review URL for E-Ink displays"),
    ],
    setupSteps: [
      t("OS 디스플레이 설정에서 보조 모니터(또는 액정 타블렛)를 복제가 아닌 '확장' 모드로 배치합니다.", "Set your secondary monitor or pen display to Extended mode rather than Mirror mode in OS settings."),
      t("스튜디오 보조 패널 헤더에서 '독립 창으로 분리'를 눌러 네비게이터·레퍼런스·검수 콘솔 중 원하는 패널을 엽니다.", "Click 'Pop out window' in the studio panel header to detach navigator, reference board, or review console."),
      t("브라우저가 팝업을 차단하면 주소창 알림에서 ToonStudio 팝업 허용을 1회 선택합니다.", "If the browser blocks the popup on first use, allow popups for ToonStudio once in the address bar."),
      t("열린 독립 창을 보조 모니터로 옮기면 메인 캔버스와 실시간 BroadcastChannel로 줌·컷 위치·검수 핀이 동기화됩니다.", "Move the detached window onto your secondary display; zoom, panel focus, and review pins sync live via BroadcastChannel."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱)", "Chrome & Edge (Desktop)", "full", "독립 팝업 동기화 + Window Management API 화면 배치 복원", "Detached sync plus Window Management API placement restore"),
      support("Safari (macOS)", "Safari (macOS)", "partial", "표준 팝업 창 동기화 지원, 보조 모니터 위치는 수동 이동", "Standard popup sync works; drag window to second display manually"),
      support("iPadOS (Stage Manager · 외장 화면)", "iPadOS (Stage Manager & External)", "partial", "외장 모니터에 브라우저 창을 나란히 열어 동일 세션 동기화", "Open a second browser window on the external display to sync"),
      support("Firefox (데스크톱)", "Firefox (Desktop)", "partial", "표준 팝업 창 및 BroadcastChannel 동기화 지원", "Standard detached popups and BroadcastChannel sync supported"),
    ],
    precautions: [
      t("팝업 창은 반드시 사용자 클릭 이벤트 직후 열어야 브라우저 팝업 차단을 피할 수 있습니다.", "Always open detached windows directly from a user click to avoid automatic browser popup blocking."),
      t("메인 스튜디오 탭을 닫거나 새로고침하면 분리된 보조 창이 연결 대기 상태를 안내하고 재접속 시 복구됩니다.", "When the primary studio tab reloads or closes, detached windows show a reconnect notice and reattach automatically."),
      t("E-Ink 보조 모니터·태블릿에서 콘티나 레드라인을 검수할 때는 애니메이션이 꺼진 흑백 교정 전용 주소를 사용하면 잔상과 대역폭을 크게 줄입니다.", "For E-Ink secondary displays, use the animation-free monochrome review URL to avoid ghosting and stay under 15 KB/s."),
    ],
  },
  {
    id: "home-gpu-remote-render-node",
    number: "06",
    category: "compute",
    categoryBadge: t("홈 GPU · WebRTC P2P", "Home GPU · WebRTC P2P"),
    title: t("내 집 데스크톱 PC · 맥 홈 GPU 원격 렌더 노드 (WebRTC P2P)", "Home desktop PC & Mac GPU remote render node (WebRTC P2P)"),
    subtitle: t(
      "외출 중 태블릿·노트북에서도 집 데스크톱 GPU에 종단간 암호화 연결해 3D 배경과 4K 컷을 렌더링하며, 직결 P2P 연결 시 중앙 서버를 거치지 않습니다.",
      "Connect your tablet or laptop to your home desktop GPU over end-to-end encrypted WebRTC P2P for 3D and 4K rendering; direct P2P links bypass central servers.",
    ),
    protocolSummary: t(
      "WebRTC P2P (DTLS 종단간 암호화) · Screen Wake Lock / 경량 동반 앱 · 3단계 페어링 · 로컬 WebGPU 안전핀",
      "WebRTC P2P (DTLS E2E encryption) · Screen Wake Lock / companion app · 3-stage pairing · Local WebGPU fallback",
    ),
    capabilities: [
      t("직결 P2P 중앙 서버 미경유 · 릴레이 경유 시에도 종단간 암호화", "Direct P2P bypasses central servers; relay stays E2E encrypted"),
      t("무설치 브라우저 탭(Screen Wake Lock) vs 선택형 1클릭 동반 앱", "Zero-install browser tab (Wake Lock) vs optional 1-click companion app"),
      t("3단계 무마찰 페어링(계정 원클릭 · 약 10초 QR+6자리 SAS · LAN 직결)", "3-stage pairing: 1-click account, ~10s QR+6-digit SAS, LAN direct"),
      t("오프라인 시 로컬 WebGPU → 예외 시 월 기본 크레딧 안전핀 전환", "Automatic fallback to local WebGPU, then opt-in monthly base credits"),
    ],
    modeComparison: [
      {
        criterion: t("설치 · 시작 속도", "Setup & startup"),
        browserTabMode: t("별도 설치 없음 — 집 PC 브라우저 탭 하나만 열어 바로 시작", "Zero install — open one browser tab on your home PC"),
        companionAppMode: t("선택형 1클릭 설치 — OS 로그인 시 트레이 자동 대기", "Optional 1-click install — sits quietly in the OS tray"),
      },
      {
        criterion: t("화면 잠금 · 절전 유지", "Sleep & background resilience"),
        browserTabMode: t("Screen Wake Lock으로 활성 탭 유지(화면 잠금·최소화 시 중단 가능)", "Uses Screen Wake Lock while active (OS sleep/minimize may pause)"),
        companionAppMode: t("화면 잠금·백그라운드 상태에서도 렌더 대기 안정 유지", "Stays ready across screen lock and background operation"),
      },
      {
        criterion: t("권장 작업 시나리오", "Recommended workflow"),
        browserTabMode: t("짧은 카페 작업, 빠른 시험, 임시 데스크톱", "Short cafe sessions, quick trials, or temporary desktops"),
        companionAppMode: t("장시간 외출, 야간 4K 배치 렌더링, 상시 홈 렌더 팜", "All-day mobile work, overnight 4K batches, always-on home node"),
      },
      {
        criterion: t("원고 보안 경계", "Manuscript security"),
        browserTabMode: t("직결 P2P 중앙 서버 미경유 · 릴레이 경유 시에도 종단간 암호화", "Direct P2P with no central storage · relay stays E2E encrypted"),
        companionAppMode: t("동일한 종단간 암호화 P2P · 로컬 키 서명 검증", "Identical E2E encrypted P2P · local key signature verification"),
      },
    ],
    pairingStages: [
      {
        order: 1,
        title: t("동일 계정 원클릭 연결", "Same-account 1-click pairing"),
        detail: t("집 PC와 외출 기기가 같은 ToonStudio 계정에 로그인되어 있으면 등록된 내 홈 노드를 눌러 1클릭으로 암호화 세션을 엽니다.", "When both devices share your ToonStudio account, select your registered home node to open an encrypted session in one click."),
      },
      {
        order: 2,
        title: t("약 10초 QR + 6자리 SAS 검증", "~10-second QR + 6-digit SAS verification"),
        detail: t("새 기기나 임시 태블릿에서는 30초 TTL QR을 스캔한 뒤 양쪽 화면의 6자리 검증 코드(SAS)가 일치하는지 확인해 중간자 위조를 차단합니다.", "On a new tablet, scan the 30s-TTL host QR and confirm the matching 6-digit SAS code on both screens to block MITM tampering."),
      },
      {
        order: 3,
        title: t("동일 Wi-Fi 저지연 LAN 직결", "Same Wi-Fi low-latency LAN direct link"),
        detail: t("집이나 작업실 같은 공유기 안에서는 로컬 네트워크 직결 경로(ICE host)를 우선 선택해 외부 경유 없이 대용량 3D 씬을 전송합니다.", "On the same home or studio Wi-Fi, ICE host candidates route directly over LAN with minimal latency."),
      },
    ],
    fallbackTiers: [
      {
        tier: 1,
        label: t("내 집 홈 GPU 노드", "Home GPU node"),
        condition: t("홈 PC 온라인 · P2P 암호화 연결 정상", "Home PC online & P2P healthy"),
        behavior: t("집 데스크톱 GPU가 3D·4K 렌더링을 전담하고 결과만 외출 기기로 반환합니다.", "Your desktop GPU renders 3D/4K frames and returns results directly."),
      },
      {
        tier: 2,
        label: t("로컬 WebGPU 자동 전환", "Automatic local WebGPU"),
        condition: t("집 PC 절전·오프라인 또는 P2P 지연 초과", "Home PC offline, asleep, or timed out"),
        behavior: t("작업 중인 태블릿·노트북의 로컬 WebGPU 엔진으로 전환해 편집 흐름을 이어갑니다.", "Your current tablet or laptop WebGPU engine takes over to continue editing."),
      },
      {
        tier: 3,
        label: t("월 기본 크레딧 안전핀", "Monthly base credit safety pin"),
        condition: t("로컬 GPU 메모리 한계 등 예외적 고부하 상황", "Exceptional workloads exceeding local GPU limits"),
        behavior: t("사용자 명시 확인 후에만 월 기본 크레딧 보조 경로를 열어 예기치 않은 초과 과금을 막습니다.", "Only opens cloud assist after explicit confirmation within monthly base credits."),
      },
    ],
    setupSteps: [
      t("집 데스크톱 PC나 맥에서 홈 GPU 노드 화면을 열어 무설치 탭(Screen Wake Lock 켜기) 또는 선택형 1클릭 경량 동반 앱 중 하나를 실행합니다.", "Start the home GPU node on your desktop PC or Mac via either a zero-install Wake Lock tab or the optional 1-click companion app."),
      t("외출용 태블릿·노트북에서 동일 계정 원클릭, 약 10초 QR + 6자리 SAS 검증, 동일 Wi-Fi 저지연 LAN 직결 중 환경에 맞는 방식으로 페어링합니다.", "Pair your mobile device via 1-click same-account link, ~10-second QR + 6-digit SAS verification, or same-Wi-Fi LAN direct mode."),
      t("샘플 3D 컷 렌더링을 1회 실행해 암호화 연결 상태, 응답 시간(ms), 출력 해상도를 확인합니다.", "Run one sample 3D render to confirm encrypted connection status, round-trip latency (ms), and output resolution."),
      t("홈 PC가 오프라인일 때 로컬 WebGPU 자동 전환과 예외 시 월 기본 크레딧 확인 안전핀 설정을 점검합니다.", "Verify automatic local WebGPU fallback and the opt-in monthly base credit safety pin for offline edge cases."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱 · Android)", "Chrome & Edge (Desktop & Android)", "full", "WebRTC P2P · Screen Wake Lock · WebGPU 로컬 폴백 지원", "WebRTC P2P, Screen Wake Lock & local WebGPU fallback"),
      support("Safari (macOS 16.4+ · iPadOS 16.4+)", "Safari (macOS 16.4+ & iPadOS 16.4+)", "full", "WebRTC P2P · Screen Wake Lock 지원(구형 기기는 WebGL2 폴백)", "WebRTC P2P & Screen Wake Lock supported; WebGL2 fallback on older GPUs"),
      support("iOS · Android 모바일 클라이언트", "iOS & Android mobile clients", "full", "외출 클라이언트 연결 및 QR+6자리 SAS 검증 지원", "Supports mobile client pairing and QR + 6-digit SAS checks"),
      support("Firefox (데스크톱)", "Firefox (Desktop)", "full", "WebRTC P2P · Screen Wake Lock 지원(WebGPU 미활성 시 WebGL2 폴백)", "WebRTC P2P & Wake Lock supported with WebGL2 local fallback"),
    ],
    precautions: [
      t("무설치 브라우저 탭 모드는 OS가 절전으로 들어가거나 탭을 최소화하면 Screen Wake Lock이 풀릴 수 있어 장시간 외출에는 선택형 동반 앱이 안정적입니다.", "Browser Screen Wake Lock can release when the OS sleeps or minimizes the tab; use the optional companion app for all-day remote sessions."),
      t("공용 Wi-Fi의 엄격한 방화벽 환경에서는 릴레이(TURN)가 암호화 패킷 전달을 보조할 수 있으며, 6자리 SAS 코드 일치 확인 후 연결을 승인하고 시그널링·릴레이에는 평문이 남지 않습니다.", "On restrictive public Wi-Fi, a relay (TURN) may forward encrypted packets; approve only after matching the 6-digit SAS code, with zero plaintext stored on signaling or relay servers."),
      t("원격 노드 연결이 끊겨도 로컬 저장본은 유지되며 로컬 WebGPU로 안전하게 이어서 작업할 수 있습니다.", "If the remote node disconnects, your local save remains intact and work continues safely on local WebGPU."),
    ],
  },
];
