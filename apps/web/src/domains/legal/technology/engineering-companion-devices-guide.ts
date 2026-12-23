import type { LocalizedText } from "./engineering-story-content";

/**
 * `/about/technology/guides` 보조 기기 안내.
 * - 지금 제품에서 되는 것만 싣는다. 메뉴와 단추 이름은 화면에 있는 그대로 적는다.
 * - 휴대폰·스마트워치·전자잉크 태블릿으로 다른 기기의 편집기를 조작하는 기능과 집 PC로 렌더링을 보내는 기능은 아직 없다.
 * - 도메인 경계 준수를 위해 `creator` 내부 모듈을 직접 import하지 않고 독립 문서 모델로 유지한다.
 */

export const COMPANION_HUB_ROUTE = "/devices" as const;

export type CompanionDeviceCategoryId = "all" | "input" | "companion";

export type CompanionDeviceGuideId =
  | "pedal-gamepad-midi"
  | "pen-tablet-stylus"
  | "webcam-vrm-tracking"
  | "second-screen-windows";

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
  { id: "all", label: t("전체 4종", "All 4 guides") },
  { id: "input", label: t("입력 기기", "Input devices") },
  { id: "companion", label: t("보조 화면 · 카메라", "Second screen & camera") },
];

export const BROWSER_SUPPORT_LABELS: Readonly<Record<BrowserSupportLevel, LocalizedText>> = {
  full: t("완전 지원", "Full support"),
  partial: t("부분 지원", "Partial support"),
  fallback: t("대체 경로", "Fallback path"),
};

export const COMPANION_DEVICE_MANUALS: readonly CompanionDeviceManual[] = [
  {
    id: "pedal-gamepad-midi",
    number: "01",
    category: "input",
    categoryBadge: t("입력 · 단추와 노브", "Input · Buttons and knobs"),
    title: t("발판 페달 · 게임패드 · MIDI 기기", "Foot pedals, gamepads & MIDI devices"),
    subtitle: t(
      "기기의 단추와 노브에 편집기 동작을 이어, 펜을 쥔 채로 지우개로 바꾸거나 되돌리고 확대합니다.",
      "Map device buttons and knobs to editor actions, so you can erase, undo or zoom without putting the pen down.",
    ),
    protocolSummary: t(
      "키보드 이벤트(F13~F24) · Gamepad API · Web MIDI API",
      "Keyboard events (F13–F24) · Gamepad API · Web MIDI API",
    ),
    capabilities: [
      t("누르는 동안만 지우개 · 스포이드 · 화면 이동", "Eraser, eyedropper or pan while held"),
      t("되돌리기 · 다시 실행 · 도구 전환", "Undo, redo & tool switching"),
      t("스틱과 노브로 화면 이동 · 브러시 크기 · 불투명도 · 확대", "Pan, brush size, opacity & zoom with sticks and knobs"),
      t("바꾼 설정은 열려 있는 편집기에 바로 적용", "Changes apply to open editors at once"),
    ],
    setupSteps: [
      t("기기를 USB나 블루투스로 연결하고 보조 기기 페이지(/devices)를 엽니다.", "Connect the device over USB or Bluetooth and open the devices page (/devices)."),
      t("발판 페달과 매크로 패드는 제조사 앱에서 단추마다 F13, F14, F15처럼 보통 키보드에 없는 키를 보내게 정합니다.", "For pedals and macro pads, use the maker's app to send keys most keyboards lack, such as F13, F14 or F15."),
      t("게임패드는 단추를 한 번 눌러 브라우저에 알립니다. MIDI 기기는 'MIDI 기기 허용'을 누르고 브라우저가 물으면 허용합니다.", "Press any gamepad button once so the browser sees it. For MIDI, press 'Allow MIDI devices' and accept the browser's prompt."),
      t("기기의 단추를 누르면 화면에 신호가 나타납니다. 그 단추로 할 일을 고릅니다.", "Press a button on the device; its signal appears on the page. Then choose what it does."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱)", "Chrome & Edge (Desktop)", "full", "페달 · 게임패드 · MIDI", "Pedals, gamepads and MIDI"),
      support("Firefox (데스크톱)", "Firefox (Desktop)", "partial", "페달 · 게임패드. MIDI는 브라우저의 허용 절차가 더 필요할 수 있음", "Pedals and gamepads; MIDI may need extra browser approval"),
      support("Safari (macOS · iPadOS)", "Safari (macOS & iPadOS)", "partial", "페달 · 게임패드. MIDI는 브라우저가 지원하지 않음", "Pedals and gamepads; the browser has no MIDI"),
    ],
    precautions: [
      t("획을 긋는 도중에 누른 단추는 펜을 뗀 뒤에 실행됩니다.", "Buttons pressed mid-stroke run after you lift the pen."),
      t("편집기 창을 쓰는 동안에만 신호를 읽습니다. 다른 창으로 옮기면 누르고 있던 지우개도 풀립니다.", "Signals are read only while the editor window is in use. Switching windows releases a held eraser."),
      t("다이얼 컨트롤러는 제조사 앱에서 편집기 단축키나 F13~F24를 보내게 정하면 같은 방법으로 쓸 수 있습니다.", "Dial controllers work the same way when their app sends editor shortcuts or F13–F24."),
    ],
  },
  {
    id: "pen-tablet-stylus",
    number: "02",
    category: "input",
    categoryBadge: t("입력 · 필압과 기울기", "Input · Pressure and tilt"),
    title: t("펜 태블릿 · 액정 타블렛 · 스타일러스", "Pen tablet, pen display & stylus"),
    subtitle: t(
      "펜이 보내는 필압과 기울기, 펜 축 회전을 읽어 선의 굵기와 브러시 각도에 반영합니다.",
      "Reads pen pressure, tilt and barrel rotation and applies them to line width and brush angle.",
    ),
    protocolSummary: t(
      "Pointer Events(pressure · tiltX/Y · twist) · 합쳐진 이벤트와 예측 이벤트 · touch-action: none",
      "Pointer Events (pressure, tiltX/Y, twist) · coalesced and predicted events · touch-action: none",
    ),
    capabilities: [
      t("필압에 따라 달라지는 굵기와 농도", "Pressure-driven width and opacity"),
      t("기울기로 바뀌는 브러시 각도", "Brush angle from tilt"),
      t("펜 축 회전을 지원하는 펜은 회전도 반영", "Barrel rotation on pens that support it"),
      t("펜으로 그리는 동안 손바닥 터치 무시", "Ignores palm touches while drawing with a pen"),
    ],
    setupSteps: [
      t("Windows에서는 타블렛 드라이버의 Windows Ink를 켭니다. 꺼져 있으면 필압이 브라우저에 오지 않을 수 있습니다.", "On Windows, turn on Windows Ink in the tablet driver. Without it, pressure may never reach the browser."),
      t("액정 타블렛은 드라이버에서 좌표를 한 번 보정합니다.", "On a pen display, calibrate the pen position once in the driver."),
      t("편집기 설정에서 '손바닥 입력 무시'가 켜져 있는지 확인합니다.", "In the editor settings, check that 'Palm rejection' is on."),
      t("약하게, 세게, 비스듬히 한 번씩 그어 선이 달라지는지 봅니다.", "Draw one light, one firm and one tilted stroke and see that the lines differ."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱)", "Chrome & Edge (Desktop)", "full", "필압 · 기울기 · 펜 축 회전", "Pressure, tilt and barrel rotation"),
      support("Safari (macOS)", "Safari (macOS)", "partial", "타블렛 드라이버에 따라 필압과 기울기가 오지 않을 수 있음(Chrome·Edge 권장)", "Pressure and tilt depend on the tablet driver (Chrome or Edge recommended)"),
      support("Safari (iPadOS)", "Safari (iPadOS)", "full", "필압 · 기울기. 호버는 지원하는 기기에서만", "Pressure and tilt; hover on supported models only"),
      support("Firefox (데스크톱)", "Firefox (Desktop)", "partial", "필압 · 기울기. 예측 이벤트는 드라이버에 따라 다름", "Pressure and tilt; predicted events vary by driver"),
    ],
    precautions: [
      t("필압이 늘 같게 나오면 Windows Ink 설정부터 확인합니다.", "If pressure never changes, check the Windows Ink setting first."),
      t("마우스 제스처 확장 프로그램은 펜의 옆 단추를 가로챌 수 있습니다. ToonStudio를 예외로 등록합니다.", "Mouse-gesture extensions can intercept the pen's side button. Exclude ToonStudio from them."),
    ],
  },
  {
    id: "webcam-vrm-tracking",
    number: "03",
    category: "companion",
    categoryBadge: t("카메라 · 3D 캐릭터", "Camera · 3D character"),
    title: t("웹캠으로 3D 캐릭터 표정·포즈 잡기", "Posing a 3D character with your webcam"),
    subtitle: t(
      "웹캠에 비친 얼굴과 몸을 브라우저 안에서 분석해 VRM 캐릭터의 고개, 눈, 입, 팔을 움직이고, 마음에 드는 순간을 포즈로 고정합니다.",
      "The browser analyses your face and body on this device, moves the VRM character's head, eyes, mouth and arms, and lets you freeze the pose you like.",
    ),
    protocolSummary: t(
      "getUserMedia · MediaPipe 얼굴·몸·손 인식(기기 안에서 실행)",
      "getUserMedia · MediaPipe face, body and hand landmarks (runs on this device)",
    ),
    capabilities: [
      t("영상은 기기 밖으로 보내지 않음", "Video never leaves the device"),
      t("고개 방향 · 눈 깜빡임 · 입 모양 · 시선", "Head direction, blinks, mouth and gaze"),
      t("몸과 손이 보이면 포즈도 함께", "Body and hand poses when visible"),
      t("원하는 순간을 포즈로 고정", "Freeze the moment you want as a pose"),
    ],
    setupSteps: [
      t("편집기에서 3D 캐릭터 화면을 열고 캐릭터를 고릅니다.", "Open the 3D character screen in the editor and pick a character."),
      t("웹캠 구역에서 '트래킹 시작'을 누르고 '동의하고 카메라 켜기'를 고릅니다.", "In the webcam section, start tracking and agree to turn on the camera."),
      t("얼굴 전체가 밝게 보이도록 앉아 고개와 입을 움직여 봅니다.", "Sit so your whole face is evenly lit, then move your head and mouth."),
      t("마음에 드는 모습에서 고정 단추를 누르고, 끝나면 '트래킹 중지'를 누릅니다.", "Press the freeze button when it looks right, and stop tracking when you are done."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱)", "Chrome & Edge (Desktop)", "full", "그래픽 가속으로 실행", "Runs with graphics acceleration"),
      support("Safari (macOS) · Firefox (데스크톱)", "Safari (macOS) & Firefox (Desktop)", "partial", "카메라와 인식은 되지만 속도는 기기에 따라 다름", "Camera and tracking work; speed depends on the device"),
      support("휴대폰 · 태블릿 브라우저", "Phone & tablet browsers", "partial", "카메라를 허용하면 동작하지만 느릴 수 있음", "Works once the camera is allowed, but can be slow"),
    ],
    precautions: [
      t("등 뒤가 밝거나 방이 어두우면 눈과 입이 떨립니다. 얼굴 앞쪽에서 비추는 조명이 좋습니다.", "Backlight or a dark room makes the eyes and mouth jitter. Light your face from the front."),
      t("다른 앱이 카메라를 쓰고 있으면 켜지지 않습니다. 화상 회의 앱을 먼저 닫습니다.", "The camera will not start while another app is using it. Close video call apps first."),
    ],
  },
  {
    id: "second-screen-windows",
    number: "04",
    category: "companion",
    categoryBadge: t("보조 모니터 · 별도 창", "Second monitor · Separate windows"),
    title: t("보조 모니터에 도구 창 띄우기", "Tool windows on a second monitor"),
    subtitle: t(
      "같은 브라우저에서 도구, 내비게이터, 레퍼런스, 검수 창을 따로 열어 보조 모니터로 옮기고, 메인 화면은 캔버스로 넓게 씁니다.",
      "Open tools, navigator, reference and review windows from the same browser, move them to a second monitor, and keep the main screen for the canvas.",
    ),
    protocolSummary: t(
      "window.open · BroadcastChannel(같은 브라우저 안에서만) · Window Management API",
      "window.open · BroadcastChannel (same browser only) · Window Management API",
    ),
    capabilities: [
      t("도구 창에서 붓 · 색 · 되돌리기 조작", "Brush, colour and undo from the tools window"),
      t("내비게이터에서 보고 싶은 곳으로 이동", "Jump around the page from the navigator"),
      t("레퍼런스 그림을 따로 띄우고 색 따기", "Keep references in their own window and pick colours"),
      t("검수 콘솔에서 페이지와 댓글 확인", "Check pages and comments in the review console"),
    ],
    setupSteps: [
      t("운영체제의 디스플레이 설정에서 보조 모니터를 '복제'가 아닌 '확장'으로 둡니다.", "Set the second monitor to Extend, not Mirror, in the system display settings."),
      t("편집기의 '메뉴'를 열고 '보기/도움말'에서 '멀티 디스플레이 작업공간'을 고릅니다.", "Open the editor menu and choose 'Multi-display workspace' under 'View & Help'."),
      t("브라우저가 팝업을 막으면 주소창의 알림에서 허용합니다.", "If the browser blocks the pop-up, allow it from the address bar."),
      t("열린 창에서 내비게이터나 레퍼런스를 더 열고 보조 모니터로 옮깁니다.", "Open the navigator or reference window from there and move them to the second monitor."),
    ],
    browserSupport: [
      support("Chrome · Edge (데스크톱)", "Chrome & Edge (Desktop)", "full", "허용하면 창을 보조 모니터에 바로 놓을 수 있음", "Can place windows on the second monitor once allowed"),
      support("Safari (macOS) · Firefox (데스크톱)", "Safari (macOS) & Firefox (Desktop)", "partial", "창은 열리지만 위치는 직접 옮겨야 함", "Windows open, but you move them yourself"),
      support("iPadOS (외장 화면)", "iPadOS (External display)", "partial", "창 여러 개를 함께 볼 수 있는 기기에서만", "Only on models that show several windows at once"),
    ],
    precautions: [
      t("같은 기기의 같은 브라우저에서 연 창끼리만 이어집니다. 휴대폰이나 다른 PC에서 주소를 열면 연결되지 않습니다.", "Only windows opened in the same browser on the same device connect. Opening the address on a phone or another PC will not."),
      t("편집기 탭을 새로고침하면 보조 창은 연결을 기다리다가 다시 이어집니다.", "When the editor tab reloads, the other windows wait and reconnect."),
    ],
  },
];
