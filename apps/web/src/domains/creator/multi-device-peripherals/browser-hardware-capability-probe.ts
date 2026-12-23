/**
 * 수동(패시브) 브라우저 하드웨어 기능 프로브.
 *
 * - 페이지 진입 시 어떠한 권한 팝업(`requestDevice`, `requestMIDIAccess`, `requestPermission` 등)도
 *   호출하지 않고 `navigator` / `window` 객체의 기능 존재 여부만 안전하게 판별한다.
 * - 비보안 컨텍스트(`isSecureContext !== true`)에서는 기능 존재 여부보다 먼저 HTTPS 필요 상태를 알리며(fail-closed),
 *   iOS의 `DeviceOrientationEvent.requestPermission` 존재 시 "탭하여 권한 허용" 상태를 정직하게 표기한다.
 * - Safari · iPadOS의 Web Bluetooth / WebHID / WebMIDI 미지원 한계를 숨기지 않고 안내하며,
 *   모든 브라우저 공용 3종(QR 폰 팔레트, 키보드형 풋 페달, E-Ink 교정 보드)을 강조한다.
 */

export type HardwareCapabilityId =
  | "webBluetooth"
  | "webHid"
  | "webMidi"
  | "gamepad"
  | "webRtc"
  | "deviceOrientation"
  | "pointerPen";

export type PeripheralDeviceCardId =
  | "qr-phone-palette"
  | "foot-pedal-clutch"
  | "gamepad-webmidi-dial"
  | "smartwatch-ble-bridge"
  | "eink-redline-board";

export type CapabilityAvailabilityStatus =
  | "ready"
  | "chromium-recommended"
  | "secure-context-required"
  | "tap-to-grant-permission"
  | "qr-no-install";

export interface BrowserHardwareProbeEnv {
  readonly userAgent?: string;
  readonly platform?: string;
  readonly maxTouchPoints?: number;
  readonly isSecureContext?: boolean;
  readonly hasBluetooth?: boolean;
  readonly hasHid?: boolean;
  readonly hasRequestMidiAccess?: boolean;
  readonly hasGetGamepads?: boolean;
  readonly hasRtcPeerConnection?: boolean;
  readonly hasDeviceOrientationEvent?: boolean;
  readonly requiresDeviceOrientationPermission?: boolean;
  readonly hasPointerEvent?: boolean;
}

export interface BrowserCapabilityItem {
  readonly id: HardwareCapabilityId;
  readonly labelKo: string;
  readonly plainDescriptionKo: string;
  readonly supported: boolean;
  readonly requiresSecureContext: boolean;
  readonly status: CapabilityAvailabilityStatus;
  readonly badgeTextKo: string;
}

export interface DeviceBrowserCompatibility {
  readonly deviceId: PeripheralDeviceCardId;
  readonly worksInCurrentBrowser: boolean;
  readonly worksInAllBrowsers: boolean;
  readonly experimental: boolean;
  readonly status: CapabilityAvailabilityStatus;
  readonly badgeTextKo: string;
  readonly reasonKo: string;
}

export interface BrowserHardwareCapabilityReport {
  readonly browserFamily: "chromium" | "safari" | "firefox" | "other";
  readonly browserLabelKo: string;
  readonly isSafari: boolean;
  readonly isIpadOs: boolean;
  readonly isSecureContext: boolean;
  /** 패시브 프로브 불변 조건: 페이지 진입 시 브라우저 권한 팝업을 절대 띄우지 않는다. */
  readonly triggeredPermissionPrompt: false;
  readonly capabilities: Readonly<Record<HardwareCapabilityId, BrowserCapabilityItem>>;
  readonly capabilityList: readonly BrowserCapabilityItem[];
  readonly deviceCompatibility: Readonly<Record<PeripheralDeviceCardId, DeviceBrowserCompatibility>>;
  readonly universalDevicesCount: number;
  readonly readyDevicesCount: number;
  readonly safariLimitationNoticeKo: string | null;
  readonly headlineSummaryKo: string;
  readonly headlineSummaryEn: string;
}

export const BROWSER_PROBE_PRESETS: Readonly<
  Record<"chrome-desktop" | "safari-macos" | "safari-ipados" | "firefox-desktop", BrowserHardwareProbeEnv>
> = Object.freeze({
  "chrome-desktop": Object.freeze({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/136.0.0.0 Safari/537.36",
    platform: "MacIntel",
    maxTouchPoints: 0,
    isSecureContext: true,
    hasBluetooth: true,
    hasHid: true,
    hasRequestMidiAccess: true,
    hasGetGamepads: true,
    hasRtcPeerConnection: true,
    hasDeviceOrientationEvent: true,
    requiresDeviceOrientationPermission: false,
    hasPointerEvent: true,
  }),
  "safari-macos": Object.freeze({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.4 Safari/605.1.15",
    platform: "MacIntel",
    maxTouchPoints: 0,
    isSecureContext: true,
    hasBluetooth: false,
    hasHid: false,
    hasRequestMidiAccess: false,
    hasGetGamepads: true,
    hasRtcPeerConnection: true,
    hasDeviceOrientationEvent: false,
    requiresDeviceOrientationPermission: false,
    hasPointerEvent: true,
  }),
  "safari-ipados": Object.freeze({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.4 Mobile/15E148 Safari/604.1",
    platform: "MacIntel",
    maxTouchPoints: 5,
    isSecureContext: true,
    hasBluetooth: false,
    hasHid: false,
    hasRequestMidiAccess: false,
    hasGetGamepads: true,
    hasRtcPeerConnection: true,
    hasDeviceOrientationEvent: true,
    requiresDeviceOrientationPermission: true,
    hasPointerEvent: true,
  }),
  "firefox-desktop": Object.freeze({
    userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0",
    platform: "Linux x86_64",
    maxTouchPoints: 0,
    isSecureContext: true,
    hasBluetooth: false,
    hasHid: false,
    hasRequestMidiAccess: true,
    hasGetGamepads: true,
    hasRtcPeerConnection: true,
    hasDeviceOrientationEvent: false,
    requiresDeviceOrientationPermission: false,
    hasPointerEvent: true,
  }),
});

interface NavigatorHardwareLike {
  readonly userAgent?: string;
  readonly platform?: string;
  readonly maxTouchPoints?: number;
  readonly bluetooth?: unknown;
  readonly hid?: unknown;
  readonly requestMIDIAccess?: unknown;
  readonly getGamepads?: unknown;
}

interface DeviceOrientationConstructorLike {
  readonly requestPermission?: unknown;
}

interface WindowHardwareLike {
  readonly isSecureContext?: boolean;
  readonly RTCPeerConnection?: unknown;
  readonly DeviceOrientationEvent?: DeviceOrientationConstructorLike;
  readonly PointerEvent?: unknown;
}

function readPassiveRuntimeEnv(): BrowserHardwareProbeEnv {
  const nav = typeof navigator !== "undefined" ? (navigator as unknown as NavigatorHardwareLike) : undefined;
  const win = typeof window !== "undefined" ? (window as unknown as WindowHardwareLike) : undefined;
  const orientationCtor = win?.DeviceOrientationEvent;

  return {
    userAgent: typeof nav?.userAgent === "string" ? nav.userAgent : "",
    platform: typeof nav?.platform === "string" ? nav.platform : "",
    maxTouchPoints: typeof nav?.maxTouchPoints === "number" && Number.isFinite(nav.maxTouchPoints)
      ? Math.max(0, Math.trunc(nav.maxTouchPoints))
      : 0,
    // fail-closed: 속성이 undefined이거나 false이면 비보안 컨텍스트로 판정한다.
    isSecureContext: win?.isSecureContext === true,
    hasBluetooth: Boolean(nav && "bluetooth" in nav && nav.bluetooth),
    hasHid: Boolean(nav && "hid" in nav && nav.hid),
    hasRequestMidiAccess: typeof nav?.requestMIDIAccess === "function",
    hasGetGamepads: typeof nav?.getGamepads === "function",
    hasRtcPeerConnection: typeof win?.RTCPeerConnection === "function",
    hasDeviceOrientationEvent: typeof orientationCtor !== "undefined",
    requiresDeviceOrientationPermission: typeof orientationCtor?.requestPermission === "function",
    hasPointerEvent: typeof win?.PointerEvent !== "undefined",
  };
}

function buildCapabilityItem(params: {
  readonly id: HardwareCapabilityId;
  readonly labelKo: string;
  readonly plainDescriptionKo: string;
  readonly rawSupported: boolean;
  readonly requiresSecureContext: boolean;
  readonly isSecureContext: boolean;
  readonly requiresTapPermission?: boolean;
}): BrowserCapabilityItem {
  // 비보안 HTTP에서는 브라우저가 API 자체를 숨기므로 보안 컨텍스트 검사를 최우선으로 수행한다.
  if (params.requiresSecureContext && !params.isSecureContext) {
    return Object.freeze({
      id: params.id,
      labelKo: params.labelKo,
      plainDescriptionKo: params.plainDescriptionKo,
      supported: false,
      requiresSecureContext: params.requiresSecureContext,
      status: "secure-context-required",
      badgeTextKo: "HTTPS 보안 연결 필요",
    });
  }

  if (!params.rawSupported) {
    return Object.freeze({
      id: params.id,
      labelKo: params.labelKo,
      plainDescriptionKo: params.plainDescriptionKo,
      supported: false,
      requiresSecureContext: params.requiresSecureContext,
      status: "chromium-recommended",
      badgeTextKo: "Chrome·Edge 필요",
    });
  }

  if (params.requiresTapPermission) {
    return Object.freeze({
      id: params.id,
      labelKo: params.labelKo,
      plainDescriptionKo: params.plainDescriptionKo,
      supported: true,
      requiresSecureContext: params.requiresSecureContext,
      status: "tap-to-grant-permission",
      badgeTextKo: "탭하여 권한 허용",
    });
  }

  return Object.freeze({
    id: params.id,
    labelKo: params.labelKo,
    plainDescriptionKo: params.plainDescriptionKo,
    supported: true,
    requiresSecureContext: params.requiresSecureContext,
    status: "ready",
    badgeTextKo: "바로 사용 가능",
  });
}

/**
 * 현재 브라우저의 보조 기기 API 지원 현황을 권한 팝업 없이 수동(패시브)으로 점검한다.
 */
export function probeBrowserHardwareCapabilities(
  overrideEnv?: BrowserHardwareProbeEnv,
): BrowserHardwareCapabilityReport {
  const env: BrowserHardwareProbeEnv = { ...readPassiveRuntimeEnv(), ...overrideEnv };
  const ua = env.userAgent ?? "";
  const platform = env.platform ?? "";
  const maxTouchPoints = Math.max(0, Math.trunc(env.maxTouchPoints ?? 0));
  const isSecureContext = env.isSecureContext === true;

  const isIpadOs = /iPad/i.test(ua) || ((/Macintosh|Mac OS X/i.test(ua) || /Mac/i.test(platform)) && maxTouchPoints > 1);
  const isEdge = /Edg|EdgiOS|EdgA/i.test(ua);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  const isChromium = !isIpadOs && (/Chrome|Chromium|Edg|OPR/i.test(ua)) && !isFirefox;
  const isSafari = isIpadOs || (/Safari/i.test(ua) && !/Chrome|CriOS|Chromium|Edg|EdgiOS|OPR|Firefox|FxiOS/i.test(ua));

  const browserFamily: BrowserHardwareCapabilityReport["browserFamily"] = isSafari
    ? "safari"
    : isChromium
      ? "chromium"
      : isFirefox
        ? "firefox"
        : "other";

  const browserLabelKo = isIpadOs
    ? "iPadOS Safari"
    : isSafari
      ? "Safari"
      : isEdge
        ? "Microsoft Edge"
        : isChromium
          ? "Chrome 계열"
          : isFirefox
            ? "Firefox"
            : "현재 브라우저";

  const capabilities: Readonly<Record<HardwareCapabilityId, BrowserCapabilityItem>> = Object.freeze({
    webBluetooth: buildCapabilityItem({
      id: "webBluetooth",
      labelKo: "블루투스 주변기기 연결",
      plainDescriptionKo: "스마트워치 크라운과 블루투스 보조 장치를 연결합니다.",
      rawSupported: Boolean(env.hasBluetooth),
      requiresSecureContext: true,
      isSecureContext,
    }),
    webHid: buildCapabilityItem({
      id: "webHid",
      labelKo: "왼손 단축키 다이얼 직접 연결",
      plainDescriptionKo: "USB·블루투스 전용 다이얼과 매크로 패드 입력을 받습니다.",
      rawSupported: Boolean(env.hasHid),
      requiresSecureContext: true,
      isSecureContext,
    }),
    webMidi: buildCapabilityItem({
      id: "webMidi",
      labelKo: "MIDI 노브·페이더 다이얼",
      plainDescriptionKo: "음악용 MIDI 컨트롤러 노브로 브러시 크기와 불투명도를 조절합니다.",
      rawSupported: Boolean(env.hasRequestMidiAccess),
      requiresSecureContext: true,
      isSecureContext,
    }),
    gamepad: buildCapabilityItem({
      id: "gamepad",
      labelKo: "게임패드(Joy-Con · DualSense)",
      plainDescriptionKo: "아날로그 스틱으로 캔버스를 360도 회전하고 버튼에 단축키를 묶습니다.",
      rawSupported: Boolean(env.hasGetGamepads),
      requiresSecureContext: true,
      isSecureContext,
    }),
    webRtc: buildCapabilityItem({
      id: "webRtc",
      labelKo: "QR 모바일 직접 연결",
      plainDescriptionKo: "구형 스마트폰을 팔레트·조명 리모컨으로 30초 안에 묶습니다.",
      rawSupported: Boolean(env.hasRtcPeerConnection),
      requiresSecureContext: false,
      isSecureContext,
    }),
    deviceOrientation: buildCapabilityItem({
      id: "deviceOrientation",
      labelKo: "기기 기울기·방향 감지",
      plainDescriptionKo: "모바일 기기를 기울여 3D 조명 각도와 카메라 구도를 맞춥니다.",
      rawSupported: Boolean(env.hasDeviceOrientationEvent),
      requiresSecureContext: true,
      isSecureContext,
      requiresTapPermission: Boolean(env.requiresDeviceOrientationPermission),
    }),
    pointerPen: buildCapabilityItem({
      id: "pointerPen",
      labelKo: "펜 필압·기울기 입력",
      plainDescriptionKo: "태블릿 펜의 필압과 기울기를 손실 없이 캔버스에 전달합니다.",
      rawSupported: Boolean(env.hasPointerEvent),
      requiresSecureContext: false,
      isSecureContext,
    }),
  });

  const capabilityList: readonly BrowserCapabilityItem[] = Object.freeze([
    capabilities.pointerPen,
    capabilities.webRtc,
    capabilities.gamepad,
    capabilities.webMidi,
    capabilities.webHid,
    capabilities.webBluetooth,
    capabilities.deviceOrientation,
  ]);

  const gamepadOrMidiReady = capabilities.gamepad.supported || capabilities.webMidi.supported;
  const deviceCompatibility: Readonly<Record<PeripheralDeviceCardId, DeviceBrowserCompatibility>> = Object.freeze({
    "qr-phone-palette": Object.freeze({
      deviceId: "qr-phone-palette",
      worksInCurrentBrowser: true,
      worksInAllBrowsers: true,
      experimental: false,
      status: "qr-no-install",
      badgeTextKo: "설치 없이 QR로 연결",
      reasonKo: capabilities.webRtc.supported
        ? "모든 브라우저에서 QR 스캔만으로 바로 팔레트와 3D 조명을 조작합니다."
        : "로컬 채널 대체 경로로 모든 브라우저에서 팔레트 리모컨을 시험할 수 있습니다.",
    }),
    "foot-pedal-clutch": Object.freeze({
      deviceId: "foot-pedal-clutch",
      worksInCurrentBrowser: true,
      worksInAllBrowsers: true,
      experimental: false,
      status: "ready",
      badgeTextKo: "바로 사용 가능",
      reasonKo: "키보드 입력(F13~F24·사용자 키) 방식이라 Safari·Chrome·Edge 어디서나 동작합니다.",
    }),
    "gamepad-webmidi-dial": Object.freeze({
      deviceId: "gamepad-webmidi-dial",
      worksInCurrentBrowser: gamepadOrMidiReady,
      worksInAllBrowsers: false,
      experimental: false,
      status: !isSecureContext
        ? "secure-context-required"
        : capabilities.webMidi.supported
          ? "ready"
          : "chromium-recommended",
      badgeTextKo: !isSecureContext
        ? "HTTPS 보안 연결 필요"
        : capabilities.webMidi.supported
          ? "바로 사용 가능"
          : capabilities.gamepad.supported
            ? "게임패드 가능 · MIDI는 Chrome·Edge 필요"
            : "Chrome·Edge 필요",
      reasonKo: !isSecureContext
        ? "게임패드와 MIDI 연결은 HTTPS 또는 localhost 보안 연결에서 활성화됩니다."
        : capabilities.webMidi.supported
          ? "게임패드 아날로그 스틱과 MIDI 노브를 모두 바로 인식합니다."
          : capabilities.gamepad.supported
            ? "게임패드 입력은 바로 되지만 MIDI 다이얼 연결에는 Chrome·Edge가 필요합니다."
            : "게임패드·MIDI 다이얼 연결에는 데스크톱 Chrome·Edge 사용을 권장합니다.",
    }),
    "smartwatch-ble-bridge": Object.freeze({
      deviceId: "smartwatch-ble-bridge",
      worksInCurrentBrowser: capabilities.webBluetooth.supported,
      worksInAllBrowsers: false,
      experimental: true,
      status: !isSecureContext
        ? "secure-context-required"
        : capabilities.webBluetooth.supported
          ? "ready"
          : "chromium-recommended",
      badgeTextKo: !isSecureContext
        ? "HTTPS 보안 연결 필요"
        : capabilities.webBluetooth.supported
          ? "바로 사용 가능"
          : "Chrome·Edge 필요",
      reasonKo: !isSecureContext
        ? "실험적 기능: HTTPS 보안 주소에서만 블루투스 주변기기 연결이 열립니다."
        : capabilities.webBluetooth.supported
          ? "실험적 기능: 데스크톱 블루투스 연결로 워치 크라운과 마감 타이머 알림을 연결합니다."
          : "실험적 기능: Safari·iPadOS에서는 블루투스 웹 연결이 막혀 있어 데스크톱 Chrome·Edge가 필요합니다.",
    }),
    "eink-redline-board": Object.freeze({
      deviceId: "eink-redline-board",
      worksInCurrentBrowser: true,
      worksInAllBrowsers: true,
      experimental: false,
      status: "ready",
      badgeTextKo: "바로 사용 가능",
      reasonKo: "애니메이션 없는 흑백 고대비 전용 주소로 E-Ink 기기와 모든 브라우저에서 열립니다.",
    }),
  });

  const allDevices = Object.values(deviceCompatibility);
  const universalDevicesCount = allDevices.filter((item) => item.worksInAllBrowsers).length;
  const readyDevicesCount = allDevices.filter((item) => item.worksInCurrentBrowser).length;

  const missingAdvancedWebApis =
    !capabilities.webBluetooth.supported || !capabilities.webHid.supported || !capabilities.webMidi.supported;

  const safariLimitationNoticeKo = !isSecureContext
    ? `현재 연결은 비보안(HTTP) 상태라 블루투스·HID·MIDI·게임패드가 잠겨 있습니다. HTTPS 주소로 열어 주시고, 구형 폰 QR 팔레트·키보드형 풋 페달·E-Ink 교정 보드 ${universalDevicesCount}종은 바로 시험할 수 있습니다.`
    : isSafari || isIpadOs
      ? `${browserLabelKo}에서는 Web Bluetooth · WebHID · WebMIDI가 지원되지 않아 다이얼·워치 직접 연결은 Chrome · Edge를 권장합니다. 대신 구형 폰 QR 팔레트, 키보드형 풋 페달, E-Ink 교정 보드 ${universalDevicesCount}종은 지금 이 브라우저에서도 설치 없이 바로 쓸 수 있습니다.`
      : missingAdvancedWebApis
        ? `${browserLabelKo}에서는 일부 고급 직접 연결(블루투스·HID·MIDI)이 제한됩니다. 다이얼·워치 직접 연결은 Chrome · Edge를 권장하며, QR 팔레트·풋 페달·E-Ink 교정 보드는 지금 바로 사용할 수 있습니다.`
        : null;

  const headlineSummaryKo = `${browserLabelKo} · 5종 중 ${readyDevicesCount}종 연결 가능`;
  const headlineSummaryEn = `${readyDevicesCount} of 5 devices ready`;

  return Object.freeze({
    browserFamily,
    browserLabelKo,
    isSafari,
    isIpadOs,
    isSecureContext,
    triggeredPermissionPrompt: false,
    capabilities,
    capabilityList,
    deviceCompatibility,
    universalDevicesCount,
    readyDevicesCount,
    safariLimitationNoticeKo,
    headlineSummaryKo,
    headlineSummaryEn,
  });
}
