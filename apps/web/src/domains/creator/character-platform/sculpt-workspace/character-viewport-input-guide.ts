/**
 * 3D 캐릭터 뷰포트 입력·카메라 프리셋·단축키 안내 순수 유틸리티.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 보지 않고 표준 3D DCC(기본·Blender·3ds Max) 마우스 규약과
 * 유니코드 한글 음절 합성식(U+AC00)만으로 작성했다.
 */

export type CameraControlStyle = "unity" | "blender" | "max";
export type CameraDragAction = "orbit" | "pan" | "zoom" | "none";

export interface ViewportKeycapGuideItem {
  readonly keycap: string;
  readonly actionKo: string;
  readonly labelKo: string;
  readonly labelEn: string;
}

export const CHARACTER_VIEWPORT_UI_TOKENS = Object.freeze({
  colors: Object.freeze({
    canvasDarkHex: "#121212",
    panelSurfaceHex: "#1e1e22",
    studioYellowAccentHex: "#ffff00",
  }),
  layout: Object.freeze({
    topSummaryBarHeightPx: 48,
    bottomStatusBarHeightPx: 24,
    inspectorRailWidthPx: 320,
  }),
});

export function resolveViewportCameraDragAction(input: {
  readonly style: CameraControlStyle;
  readonly button: "left" | "middle" | "right";
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
}): CameraDragAction {
  const alt = Boolean(input.altKey);
  const shift = Boolean(input.shiftKey);
  const ctrl = Boolean(input.ctrlKey);

  if (input.style === "blender") {
    if (input.button === "middle") {
      if (ctrl) return "zoom";
      if (shift) return "pan";
      return "orbit";
    }
    if (input.button === "right" && shift) return "pan";
    return "none";
  }

  if (input.style === "max") {
    if (input.button === "middle") {
      if (ctrl && alt) return "zoom";
      if (alt) return "orbit";
      return "pan";
    }
    return "none";
  }

  if (input.button === "right") return alt ? "zoom" : "orbit";
  if (input.button === "middle") return "pan";
  if (input.button === "left" && alt) return shift ? "pan" : "orbit";
  return "none";
}

export function clampColorPicker2dCoordinates(input: {
  readonly pointerX: number;
  readonly pointerY: number;
  readonly boxSizePx: number;
  readonly insetPx?: number;
}): {
  readonly clampedX: number;
  readonly clampedY: number;
  readonly saturation: number;
  readonly value: number;
} {
  const size = Math.max(16, Number.isFinite(input.boxSizePx) ? input.boxSizePx : 108);
  const inset = Math.max(0, Math.min(size / 4, Number.isFinite(input.insetPx) ? (input.insetPx ?? 4) : 4));
  const minCoord = inset;
  const maxCoord = size - inset;
  const span = Math.max(1, maxCoord - minCoord);
  const clampedX = Math.min(maxCoord, Math.max(minCoord, Number.isFinite(input.pointerX) ? input.pointerX : minCoord));
  const clampedY = Math.min(maxCoord, Math.max(minCoord, Number.isFinite(input.pointerY) ? input.pointerY : minCoord));
  const saturation = Number(((clampedX - minCoord) / span).toFixed(4));
  const value = Number((1 - (clampedY - minCoord) / span).toFixed(4));
  return Object.freeze({ clampedX, clampedY, saturation, value });
}

const CHOSEONG_LIST = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

const JUNGSEONG_LIST = [
  "ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ", "ㅙ",
  "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ",
] as const;

const JONGSEONG_LIST = [
  "", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ",
  "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

export function composeHangulSyllableFromJamo(
  choseong: string,
  jungseong: string,
  jongseong: string = "",
): string {
  const choIdx = CHOSEONG_LIST.indexOf(choseong as (typeof CHOSEONG_LIST)[number]);
  const jungIdx = JUNGSEONG_LIST.indexOf(jungseong as (typeof JUNGSEONG_LIST)[number]);
  const jongIdx = JONGSEONG_LIST.indexOf(jongseong as (typeof JONGSEONG_LIST)[number]);
  if (choIdx < 0 || jungIdx < 0 || jongIdx < 0) {
    return `${choseong}${jungseong}${jongseong}`;
  }
  const codePoint = 0xac00 + (choIdx * 21 + jungIdx) * 28 + jongIdx;
  return String.fromCodePoint(codePoint);
}

function makeGuideItem(keycap: string, labelKo: string, labelEn: string): ViewportKeycapGuideItem {
  return Object.freeze({ keycap, actionKo: labelKo, labelKo, labelEn });
}

export function resolveViewportKeycapStatusGuide(input: {
  readonly tab?: string;
  readonly drawingActive?: boolean;
  readonly cameraStyle?: CameraControlStyle;
}): readonly ViewportKeycapGuideItem[] {
  if (input.drawingActive || input.tab === "draw" || input.tab === "ink") {
    return Object.freeze([
      makeGuideItem("LMB", "표면 펜선 그리기", "Draw surface stroke"),
      makeGuideItem("Ctrl+Z", "획 실행 취소", "Undo stroke"),
      makeGuideItem("Esc", "드로잉 종료", "Exit drawing"),
    ]);
  }
  if (input.tab === "pose") {
    return Object.freeze([
      makeGuideItem("Alt", "좌우 대칭 반전", "Mirror pose"),
      makeGuideItem("Space", "툰·입체 보기 전환", "Toggle toon/shaded"),
      makeGuideItem("Ctrl+Z", "포즈 되돌리기", "Undo pose"),
    ]);
  }
  if (input.tab === "groom") {
    return Object.freeze([
      makeGuideItem("Shift", "휠로 머리 길이 조절", "Shift+wheel length"),
      makeGuideItem("Alt", "휠로 컬 굽힘 조절", "Alt+wheel curl"),
      makeGuideItem("=", "가닥 두께 +0.01m", "Increase strand width"),
    ]);
  }
  if (input.cameraStyle === "blender") {
    return Object.freeze([
      makeGuideItem("중간 버튼", "뷰포트 회전 (Shift 이동)", "Middle-drag orbit"),
      makeGuideItem("Space", "툰·입체 셰이더 전환", "Toggle shader"),
      makeGuideItem("T", "턴테이블 회전", "Turntable"),
    ]);
  }
  if (input.cameraStyle === "max") {
    return Object.freeze([
      makeGuideItem("Alt+중간 버튼", "뷰포트 회전", "Alt+middle orbit"),
      makeGuideItem("Space", "툰·입체 셰이더 전환", "Toggle shader"),
      makeGuideItem("T", "턴테이블 회전", "Turntable"),
    ]);
  }
  return Object.freeze([
    makeGuideItem("RMB / Alt+LMB", "뷰포트 회전", "Orbit camera"),
    makeGuideItem("Space", "툰·입체 셰이더 전환", "Toggle shader"),
    makeGuideItem("T", "턴테이블 회전", "Turntable"),
  ]);
}
