// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  INITIAL_LEFT_HAND_HID_PARSER_STATE,
  createLeftHandKeymap,
  parseLeftHandHidReport,
  type WebHidDeviceLike,
  type WebHidInputReportEventLike,
} from "../drawing/studio-webhid-left-hand-device";
import {
  ChromeProHardwareAndMediaSection,
  type ChromeProHardwareAndMediaSectionProps,
} from "../kernel/ChromeProHardwareAndMediaSection";
import {
  StudioSpatialDeviceHubPanel,
  type StudioSpatialDeviceHubPanelProps,
} from "../spatial-device-routing/StudioSpatialDeviceHubPanel";
import {
  DEFAULT_WATCH_COMPANION_STATE,
  routeWatchCompanionEvent,
} from "../spatial-device-routing/mac-ipad-watch-companion";
import {
  resetStudioStrokeFocusActivityForTests,
  setStudioStrokeFocusActivity,
} from "../studio-stroke-focus-activity";
import {
  applyStudioHardwareCommandToEditor,
  attachQrMobileRemoteBroadcastChannel,
  bindStudioEditorHardwareCommandBus,
  clearStudioHardwareCommandBusForTest,
  dispatchStudioHardwareCommand,
  formatHardwareCommandSummaryKo,
  getQueuedHardwareCommands,
  getRecentHardwareCommandLog,
  getStudioHardwareBusSubscriberCount,
  isDestructiveHardwareCommand,
  isHardwareBusStrokeActive,
  mapLeftHandHidActionToHardwareCommand,
  mapWatchRouteResultToHardwareCommand,
  notifyHardwareBusStrokeState,
  parseQrMobileRemoteMessage,
  subscribeStudioHardwareCommands,
  type StudioEditorHardwareBridgeActions,
  type StudioHardwareCommand,
  type StudioHardwareTargetLayer,
} from "./index";

const MODULE_DIR = resolve(process.cwd(), "apps/web/src/domains/creator/hardware-command-bus");
const RAW_COLOR_REGEX = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;

function createMockEditorHarness(initial?: {
  strokeWidth?: number;
  zoom?: number;
  brushOpacity?: number;
  selected?: StudioHardwareTargetLayer | null;
  elements?: StudioHardwareTargetLayer[];
}) {
  let strokeWidth = initial?.strokeWidth ?? 24;
  let zoom = initial?.zoom ?? 1;
  let brushOpacity = initial?.brushOpacity ?? 0.9;
  let eyedropperActive = false;
  let selected: StudioHardwareTargetLayer | null = initial?.selected ?? null;
  let activeStroke = false;
  const rotations: ("left" | "right")[] = [];
  const historyCalls: ("undo" | "redo")[] = [];
  const toolCalls: { tool: "select" | "draw"; mode?: string }[] = [];
  const patches: { id: string; opacity?: number; hidden?: boolean }[] = [];
  const announcements: string[] = [];
  let disarmCount = 0;

  const activeElementsRef = { current: initial?.elements ?? [] };
  const companionHistoryHandlerRef = {
    current: (action: "undo" | "redo") => {
      historyCalls.push(action);
    },
  };

  const actions: StudioEditorHardwareBridgeActions = {
    setStrokeWidth: (u) => { strokeWidth = typeof u === "function" ? u(strokeWidth) : u; },
    setZoom: (u) => { zoom = typeof u === "function" ? u(zoom) : u; },
    rotateCanvasView: (d) => { rotations.push(d); },
    setBrushOpacity: (u) => { brushOpacity = typeof u === "function" ? u(brushOpacity) : u; },
    get selected() { return selected; },
    activeElementsRef,
    patchEl: (id, patch) => {
      patches.push({ id, ...patch });
      if (selected && selected.id === id) selected = { ...selected, ...patch };
      return true;
    },
    companionHistoryHandlerRef,
    setEyedropperActive: (u) => { eyedropperActive = typeof u === "function" ? u(eyedropperActive) : u; },
    disarmAllPixelTools: () => { disarmCount += 1; },
    activatePrimaryCanvasTool: (tool, drawMode) => { toolCalls.push({ tool, mode: drawMode }); },
    hasActiveStroke: () => activeStroke,
    announceShortcut: (msg) => { announcements.push(msg); },
    enableQrBroadcastChannel: false,
  };

  return {
    actions,
    getState: () => ({
      strokeWidth, zoom, brushOpacity, eyedropperActive,
      rotations, historyCalls, toolCalls, patches, announcements, disarmCount,
    }),
    setSelected: (layer: StudioHardwareTargetLayer | null) => { selected = layer; },
    setActiveStroke: (active: boolean) => { activeStroke = active; },
  };
}

describe("studio-hardware-command-bus: 워치 BLE · WebHID · QR 리모컨 실캔버스 커맨드 버스", () => {
  beforeEach(() => {
    clearStudioHardwareCommandBusForTest();
    resetStudioStrokeFocusActivityForTests();
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    clearStudioHardwareCommandBusForTest();
    resetStudioStrokeFocusActivityForTests();
    vi.restoreAllMocks();
  });

  describe("1. Watch BLE -> 커맨드 버스 변환", () => {
    it("워치 크라운 브러시 크기 증가(+3틱)를 brush-size-delta로 변환한다", () => {
      const prev = DEFAULT_WATCH_COMPANION_STATE;
      const routed = routeWatchCompanionEvent({ kind: "crown-delta", deviceKind: "apple-watch", deltaTicks: 3 }, prev);
      expect(mapWatchRouteResultToHardwareCommand(prev, routed)).toEqual({
        kind: "brush-size-delta", deltaPx: 6, source: "watch-ble",
      });
    });

    it("워치 크라운 브러시 크기 감소(-3틱)를 음수 deltaPx로 변환한다", () => {
      const prev = DEFAULT_WATCH_COMPANION_STATE;
      const routed = routeWatchCompanionEvent({ kind: "crown-delta", deviceKind: "wear-os", deltaTicks: -3 }, prev);
      expect(mapWatchRouteResultToHardwareCommand(prev, routed)).toEqual({
        kind: "brush-size-delta", deltaPx: -6, source: "watch-ble",
      });
    });

    it("워치 크라운 캔버스 줌 모드를 canvas-zoom-delta로 변환한다", () => {
      const prev = { ...DEFAULT_WATCH_COMPANION_STATE, crownMode: "canvas-zoom" as const };
      const routed = routeWatchCompanionEvent({ kind: "crown-delta", deviceKind: "apple-watch", deltaTicks: 3 }, prev);
      expect(mapWatchRouteResultToHardwareCommand(prev, routed)).toEqual({
        kind: "canvas-zoom-delta", deltaPercent: 15, source: "watch-ble",
      });
    });

    it("워치 크라운 레이어 불투명도 모드를 layer-opacity-delta로 변환한다", () => {
      const prev = { ...DEFAULT_WATCH_COMPANION_STATE, crownMode: "layer-opacity" as const };
      const routed = routeWatchCompanionEvent({ kind: "crown-delta", deviceKind: "smart-ring", deltaTicks: -4 }, prev);
      expect(mapWatchRouteResultToHardwareCommand(prev, routed)).toEqual({
        kind: "layer-opacity-delta", deltaPercent: -8, source: "watch-ble",
      });
    });

    it("워치 더블탭(Undo / 레이어 가시성)과 길게 누르기(Redo)를 정확히 매핑한다", () => {
      const undoRes = routeWatchCompanionEvent({ kind: "double-tap", deviceKind: "apple-watch" }, DEFAULT_WATCH_COMPANION_STATE);
      expect(mapWatchRouteResultToHardwareCommand(DEFAULT_WATCH_COMPANION_STATE, undoRes)).toEqual({
        kind: "history-undo", source: "watch-ble",
      });

      const layerState = { ...DEFAULT_WATCH_COMPANION_STATE, doubleTapBinding: "toggle-layer-visibility" as const };
      const layerRes = routeWatchCompanionEvent({ kind: "double-tap", deviceKind: "smart-ring" }, layerState);
      expect(mapWatchRouteResultToHardwareCommand(layerState, layerRes)).toEqual({
        kind: "toggle-layer-visibility", source: "watch-ble",
      });

      const redoRes = routeWatchCompanionEvent({ kind: "long-press-redo", deviceKind: "wear-os" }, DEFAULT_WATCH_COMPANION_STATE);
      expect(mapWatchRouteResultToHardwareCommand(DEFAULT_WATCH_COMPANION_STATE, redoRes)).toEqual({
        kind: "history-redo", source: "watch-ble",
      });
    });

    it("모드 전환·타임라인·noop·상한 포화(변화량 0) 결과는 null을 반환한다", () => {
      const modeRes = routeWatchCompanionEvent({ kind: "mode-cycle", deviceKind: "apple-watch" }, DEFAULT_WATCH_COMPANION_STATE);
      expect(mapWatchRouteResultToHardwareCommand(DEFAULT_WATCH_COMPANION_STATE, modeRes)).toBeNull();

      const timelineState = { ...DEFAULT_WATCH_COMPANION_STATE, crownMode: "timeline-scrub" as const };
      const timelineRes = routeWatchCompanionEvent({ kind: "crown-delta", deviceKind: "apple-watch", deltaTicks: 2 }, timelineState);
      expect(mapWatchRouteResultToHardwareCommand(timelineState, timelineRes)).toBeNull();

      const maxedBrush = { ...DEFAULT_WATCH_COMPANION_STATE, brushSizePx: 500 };
      const saturatedRes = routeWatchCompanionEvent({ kind: "crown-delta", deviceKind: "apple-watch", deltaTicks: 5 }, maxedBrush);
      expect(mapWatchRouteResultToHardwareCommand(maxedBrush, saturatedRes)).toBeNull();
    });
  });

  describe("2. WebHID 왼손 리모컨 -> 커맨드 버스 변환", () => {
    it("brush.size+ / brush.size- 액션을 부호와 상한(1..100)에 맞춰 변환한다", () => {
      expect(mapLeftHandHidActionToHardwareCommand("brush.size+")).toEqual({ kind: "brush-size-delta", deltaPx: 1, source: "webhid-left-hand" });
      expect(mapLeftHandHidActionToHardwareCommand("brush.size+", 4)).toEqual({ kind: "brush-size-delta", deltaPx: 4, source: "webhid-left-hand" });
      expect(mapLeftHandHidActionToHardwareCommand("brush.size-", -3)).toEqual({ kind: "brush-size-delta", deltaPx: -3, source: "webhid-left-hand" });
      expect(mapLeftHandHidActionToHardwareCommand("brush.size+", 250)).toEqual({ kind: "brush-size-delta", deltaPx: 100, source: "webhid-left-hand" });
    });

    it("canvas.rotate 액션을 시계/반시계 각도 델타와 범위(-180..180)로 변환한다", () => {
      expect(mapLeftHandHidActionToHardwareCommand("canvas.rotate")).toEqual({ kind: "canvas-rotate-delta", deltaDeg: 15, source: "webhid-left-hand" });
      expect(mapLeftHandHidActionToHardwareCommand("canvas.rotate", -30)).toEqual({ kind: "canvas-rotate-delta", deltaDeg: -30, source: "webhid-left-hand" });
      expect(mapLeftHandHidActionToHardwareCommand("canvas.rotate", 360)).toEqual({ kind: "canvas-rotate-delta", deltaDeg: 180, source: "webhid-left-hand" });
    });

    it("history.undo, history.redo, eyedropper 단발 액션을 변환한다", () => {
      expect(mapLeftHandHidActionToHardwareCommand("history.undo", 1)).toEqual({ kind: "history-undo", source: "webhid-left-hand" });
      expect(mapLeftHandHidActionToHardwareCommand("history.redo", 1)).toEqual({ kind: "history-redo", source: "webhid-left-hand" });
      expect(mapLeftHandHidActionToHardwareCommand("eyedropper", 1)).toEqual({ kind: "activate-eyedropper", source: "webhid-left-hand" });
    });

    it("릴리즈 이벤트(delta=0) 및 비유한(NaN/Infinity) 델타는 null로 차단한다", () => {
      expect(mapLeftHandHidActionToHardwareCommand("history.undo", 0)).toBeNull();
      expect(mapLeftHandHidActionToHardwareCommand("brush.size+", 0)).toBeNull();
      expect(mapLeftHandHidActionToHardwareCommand("canvas.rotate", Number.NaN)).toBeNull();
      expect(mapLeftHandHidActionToHardwareCommand("brush.size-", Number.POSITIVE_INFINITY)).toBeNull();
    });

    it("TourBox · Xencelabs 바이너리 리포트에서 버스 커맨드까지 직결 변환한다", () => {
      const keymap = createLeftHandKeymap("inking");
      const tourbox = parseLeftHandHidReport({
        profileId: "tourbox", reportId: 0x01, data: new Uint8Array([0x49, 0x02]),
        previousState: INITIAL_LEFT_HAND_HID_PARSER_STATE, keymap,
      });
      const tbEvt = tourbox.events[0];
      expect(tbEvt ? mapLeftHandHidActionToHardwareCommand(tbEvt.action, tbEvt.delta) : null).toEqual({
        kind: "canvas-rotate-delta", deltaDeg: -30, source: "webhid-left-hand",
      });

      const xencelabs = parseLeftHandHidReport({
        profileId: "xencelabs-quick-keys", reportId: 0x02,
        data: new Uint8Array([0xf0, 0x01, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00]), keymap,
      });
      const xeEvt = xencelabs.events[0];
      expect(xeEvt ? mapLeftHandHidActionToHardwareCommand(xeEvt.action, xeEvt.delta) : null).toEqual({
        kind: "activate-eyedropper", source: "webhid-left-hand",
      });
    });
  });

  describe("3. QR 모바일 리모컨 파서 & Fail-Closed 검증", () => {
    it("표준 JSON 문자열 9종 커맨드를 모두 정규 StudioHardwareCommand로 파싱한다", () => {
      expect(parseQrMobileRemoteMessage('{"kind":"brush-size-delta","deltaPx":8}')).toEqual({ kind: "brush-size-delta", deltaPx: 8, source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage('{"kind":"canvas-zoom-delta","deltaPercent":-25}')).toEqual({ kind: "canvas-zoom-delta", deltaPercent: -25, source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage('{"kind":"canvas-rotate-delta","deltaDeg":90}')).toEqual({ kind: "canvas-rotate-delta", deltaDeg: 90, source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage('{"kind":"layer-opacity-delta","deltaPercent":10}')).toEqual({ kind: "layer-opacity-delta", deltaPercent: 10, source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage('{"kind":"toggle-layer-visibility"}')).toEqual({ kind: "toggle-layer-visibility", source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage('{"kind":"history-undo"}')).toEqual({ kind: "history-undo", source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage('{"kind":"history-redo"}')).toEqual({ kind: "history-redo", source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage('{"kind":"activate-eyedropper"}')).toEqual({ kind: "activate-eyedropper", source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage('{"kind":"activate-tool","tool":"eraser"}')).toEqual({ kind: "activate-tool", tool: "eraser", source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage({
        kind: "palette-swatch",
        cssOklch: "oklch(0.28 0.04 162)",
        labelKo: "먹색 선화",
        l: 0.28,
        c: 0.04,
        h: 162,
        source: "qr-mobile-remote",
      })).toEqual({
        kind: "palette-swatch",
        cssOklch: "oklch(0.28 0.04 162)",
        labelKo: "먹색 선화",
        l: 0.28,
        c: 0.04,
        h: 162,
        source: "qr-mobile-remote",
      });
      expect(parseQrMobileRemoteMessage({
        kind: "light-angle",
        azimuthDeg: 0,
        elevationDeg: 35,
        intensity: 0.85,
        source: "qr-mobile-remote",
      })).toEqual({
        kind: "light-angle",
        azimuthDeg: 0,
        elevationDeg: 35,
        intensity: 0.85,
        source: "qr-mobile-remote",
      });
    });

    it("모바일 DataChannel 압축 opcode(bs/zm/rt/op/lv/u/r/ed/tl)와 v:1 스키마를 해석한다", () => {
      expect(parseQrMobileRemoteMessage({ v: 1, op: "bs", d: -4 })).toEqual({ kind: "brush-size-delta", deltaPx: -4, source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage({ v: 1, op: "zm", d: 20 })).toEqual({ kind: "canvas-zoom-delta", deltaPercent: 20, source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage({ v: 1, op: "rt", d: -90 })).toEqual({ kind: "canvas-rotate-delta", deltaDeg: -90, source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage({ v: 1, op: "op", d: -15 })).toEqual({ kind: "layer-opacity-delta", deltaPercent: -15, source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage({ v: 1, op: "tl", t: "pen", source: "companion-bridge" })).toEqual({ kind: "activate-tool", tool: "pen", source: "companion-bridge" });
      expect(parseQrMobileRemoteMessage({ v: 1, op: "lv" })).toEqual({ kind: "toggle-layer-visibility", source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage({ v: 1, op: "u" })).toEqual({ kind: "history-undo", source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage({ v: 1, op: "r" })).toEqual({ kind: "history-redo", source: "qr-mobile-remote" });
      expect(parseQrMobileRemoteMessage({ v: 1, op: "ed" })).toEqual({ kind: "activate-eyedropper", source: "qr-mobile-remote" });
    });

    it("깨진 JSON, 빈 문자열, 1024바이트 초과, 배열/원시 페이로드를 fail-closed 거부한다", () => {
      expect(parseQrMobileRemoteMessage("")).toBeNull();
      expect(parseQrMobileRemoteMessage("{broken")).toBeNull();
      expect(parseQrMobileRemoteMessage(" ".repeat(1025))).toBeNull();
      expect(parseQrMobileRemoteMessage(null)).toBeNull();
      expect(parseQrMobileRemoteMessage(undefined)).toBeNull();
      expect(parseQrMobileRemoteMessage(42)).toBeNull();
      expect(parseQrMobileRemoteMessage(["history-undo"])).toBeNull();
    });

    it("프로토타입 오염 키(__proto__, constructor, prototype)가 포함된 JSON을 차단한다", () => {
      expect(parseQrMobileRemoteMessage('{"kind":"history-undo","__proto__":{"polluted":true}}')).toBeNull();
      expect(parseQrMobileRemoteMessage('{"kind":"history-undo","constructor":{}}')).toBeNull();
      expect(parseQrMobileRemoteMessage('{"kind":"history-undo","prototype":{}}')).toBeNull();
    });

    it("미지원 버전, 미등록 opcode, 스푸핑 source, 잘못된 tool 이름을 차단한다", () => {
      expect(parseQrMobileRemoteMessage({ v: 2, op: "u" })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "delete-document" })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "history-undo", source: "watch-ble" })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "history-undo", source: "untrusted" })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "activate-tool", tool: "liquify" })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "activate-tool" })).toBeNull();
    });

    it("문자열 숫자, 0 델타, NaN/Infinity, 안전 범위 초과 델타를 차단한다", () => {
      expect(parseQrMobileRemoteMessage({ kind: "brush-size-delta", deltaPx: "10" })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "brush-size-delta", deltaPx: 0 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "brush-size-delta", deltaPx: Number.NaN })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "brush-size-delta", deltaPx: 250 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "canvas-zoom-delta", deltaPercent: 999 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "canvas-rotate-delta", deltaDeg: 720 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "layer-opacity-delta", deltaPercent: -150 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "palette-swatch", cssOklch: "javascript:alert(1)", labelKo: "오염", l: 0.5, c: 0.1, h: 120 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "palette-swatch", cssOklch: "oklch(0.5 0.1 120)", labelKo: "", l: 0.5, c: 0.1, h: 120 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "palette-swatch", cssOklch: "oklch(0.5 0.1 120)", labelKo: "범위초과", l: 1.5, c: 0.1, h: 120 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "light-angle", azimuthDeg: 240, elevationDeg: 35, intensity: 0.85 })).toBeNull();
      expect(parseQrMobileRemoteMessage({ kind: "light-angle", azimuthDeg: 30, elevationDeg: 35, intensity: 2 })).toBeNull();
    });

    it("BroadcastChannel 어댑터가 QR ping에 pong을 응답하고 palette-swatch/light-angle을 ACK와 함께 전달한다", () => {
      const listeners: ((ev: MessageEvent<unknown>) => void)[] = [];
      const posted: unknown[] = [];
      class FakeAckBroadcastChannel {
        readonly name: string;
        constructor(name: string) { this.name = name; }
        addEventListener(_type: string, fn: (ev: MessageEvent<unknown>) => void) { listeners.push(fn); }
        removeEventListener(_type: string, fn: (ev: MessageEvent<unknown>) => void) {
          const idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
        }
        postMessage(payload: unknown) { posted.push(payload); }
        close() {}
      }
      vi.stubGlobal("BroadcastChannel", FakeAckBroadcastChannel);

      const received: StudioHardwareCommand[] = [];
      const unsub = subscribeStudioHardwareCommands((cmd) => received.push(cmd));
      const detach = attachQrMobileRemoteBroadcastChannel("toonstudio-hardware-remote-v1");

      for (const fn of listeners) {
        fn({ data: { kind: "qr-remote-ping", sessionId: "qr-test", source: "qr-mobile-remote" } } as MessageEvent<unknown>);
        fn({
          data: {
            kind: "palette-swatch",
            sessionId: "qr-test",
            seq: 1,
            source: "qr-mobile-remote",
            labelKo: "먹색 선화",
            cssOklch: "oklch(0.28 0.04 162)",
            l: 0.28,
            c: 0.04,
            h: 162,
          },
        } as MessageEvent<unknown>);
      }

      expect(received).toEqual([{
        kind: "palette-swatch",
        labelKo: "먹색 선화",
        cssOklch: "oklch(0.28 0.04 162)",
        l: 0.28,
        c: 0.04,
        h: 162,
        source: "qr-mobile-remote",
      }]);
      expect(posted).toEqual([
        { kind: "qr-remote-pong", sessionId: "qr-test", source: "companion-bridge" },
        { kind: "qr-remote-ack", sessionId: "qr-test", seq: 1, source: "companion-bridge" },
      ]);
      expect(formatHardwareCommandSummaryKo(received[0]!)).toBe("팔레트 먹색 선화");
      expect(formatHardwareCommandSummaryKo({ kind: "light-angle", azimuthDeg: 60, elevationDeg: 35, intensity: 0.85, source: "qr-mobile-remote" })).toBe("3D 조명 60°");
      detach();
      unsub();
    });

    it("BroadcastChannel 어댑터가 정상 QR 메시지만 버스로 전달하고 오염 메시지는 무시한다", () => {
      const listeners: ((ev: MessageEvent<unknown>) => void)[] = [];
      let closed = false;
      class FakeBroadcastChannel {
        readonly name: string;
        constructor(name: string) { this.name = name; }
        addEventListener(_type: string, fn: (ev: MessageEvent<unknown>) => void) { listeners.push(fn); }
        removeEventListener(_type: string, fn: (ev: MessageEvent<unknown>) => void) {
          const idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
        }
        close() { closed = true; }
      }
      vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

      const received: StudioHardwareCommand[] = [];
      const unsub = subscribeStudioHardwareCommands((cmd) => received.push(cmd));
      const detach = attachQrMobileRemoteBroadcastChannel("test-qr-channel");

      for (const fn of listeners) {
        fn({ data: '{"v":1,"op":"bs","d":6}' } as MessageEvent<unknown>);
        fn({ data: '{"v":99,"op":"evil"}' } as MessageEvent<unknown>);
      }

      expect(received).toEqual([{ kind: "brush-size-delta", deltaPx: 6, source: "qr-mobile-remote" }]);
      detach();
      unsub();
      expect(closed).toBe(true);
      expect(listeners).toHaveLength(0);
    });
  });

  describe("4. 펜 다운 스트로크 안전 가드 · 보류 큐 · FIFO 플러시", () => {
    it("비파괴 연속 명령 4종은 펜 다운 스트로크 중에도 즉시 실행된다", () => {
      const received: StudioHardwareCommand[] = [];
      subscribeStudioHardwareCommands((cmd) => received.push(cmd));
      notifyHardwareBusStrokeState(true);
      expect(isHardwareBusStrokeActive()).toBe(true);

      const continuous: readonly StudioHardwareCommand[] = [
        { kind: "brush-size-delta", deltaPx: 4, source: "watch-ble" },
        { kind: "canvas-zoom-delta", deltaPercent: 10, source: "watch-ble" },
        { kind: "canvas-rotate-delta", deltaDeg: 15, source: "webhid-left-hand" },
        { kind: "layer-opacity-delta", deltaPercent: -5, source: "qr-mobile-remote" },
      ];
      for (const cmd of continuous) {
        expect(isDestructiveHardwareCommand(cmd)).toBe(false);
        expect(dispatchStudioHardwareCommand(cmd).status).toBe("executed");
      }
      expect(received).toEqual(continuous);
      expect(getQueuedHardwareCommands()).toHaveLength(0);
    });

    it("파괴적 명령 5종은 펜 다운 스트로크 중 즉시 실행되지 않고 안전 큐에 보류된다", () => {
      const received: StudioHardwareCommand[] = [];
      subscribeStudioHardwareCommands((cmd) => received.push(cmd));
      notifyHardwareBusStrokeState(true);

      const destructive: readonly StudioHardwareCommand[] = [
        { kind: "history-undo", source: "watch-ble" },
        { kind: "toggle-layer-visibility", source: "watch-ble" },
        { kind: "activate-eyedropper", source: "webhid-left-hand" },
        { kind: "activate-tool", tool: "eraser", source: "qr-mobile-remote" },
        { kind: "history-redo", source: "webhid-left-hand" },
      ];
      for (const cmd of destructive) {
        expect(isDestructiveHardwareCommand(cmd)).toBe(true);
        expect(dispatchStudioHardwareCommand(cmd).status).toBe("queued-stroke-active");
      }
      expect(received).toHaveLength(0);
      expect(getQueuedHardwareCommands()).toEqual(destructive);
    });

    it("notifyHardwareBusStrokeState(false) 호출 시 보류 명령을 FIFO 순서로 즉시 플러시한다", () => {
      const received: StudioHardwareCommand[] = [];
      subscribeStudioHardwareCommands((cmd) => received.push(cmd));
      notifyHardwareBusStrokeState(true);

      const first: StudioHardwareCommand = { kind: "history-undo", source: "watch-ble" };
      const second: StudioHardwareCommand = { kind: "activate-tool", tool: "pen", source: "qr-mobile-remote" };
      const third: StudioHardwareCommand = { kind: "toggle-layer-visibility", source: "watch-ble" };
      dispatchStudioHardwareCommand(first);
      dispatchStudioHardwareCommand(second);
      dispatchStudioHardwareCommand(third);
      expect(received).toHaveLength(0);

      const flushed = notifyHardwareBusStrokeState(false);
      expect(isHardwareBusStrokeActive()).toBe(false);
      expect(flushed).toEqual([first, second, third]);
      expect(received).toEqual([first, second, third]);
      expect(getQueuedHardwareCommands()).toHaveLength(0);
    });

    it("중복 스트로크 상태 통지(true->true, false->false)는 부작용 없이 멱등하게 동작한다", () => {
      const received: StudioHardwareCommand[] = [];
      subscribeStudioHardwareCommands((cmd) => received.push(cmd));

      notifyHardwareBusStrokeState(true);
      dispatchStudioHardwareCommand({ kind: "history-undo", source: "watch-ble" });
      expect(notifyHardwareBusStrokeState(true)).toEqual([]);
      expect(received).toHaveLength(0);

      expect(notifyHardwareBusStrokeState(false)).toHaveLength(1);
      expect(notifyHardwareBusStrokeState(false)).toEqual([]);
      expect(received).toHaveLength(1);
    });

    it("보류 큐 상한(32건)을 초과하면 가장 오래된 명령부터 밀어내며 메모리를 제한한다", () => {
      const received: StudioHardwareCommand[] = [];
      subscribeStudioHardwareCommands((cmd) => received.push(cmd));
      notifyHardwareBusStrokeState(true);

      for (let i = 0; i < 40; i += 1) {
        dispatchStudioHardwareCommand({ kind: i % 2 === 0 ? "history-undo" : "history-redo", source: "watch-ble" });
      }
      expect(getQueuedHardwareCommands()).toHaveLength(32);
      expect(notifyHardwareBusStrokeState(false)).toHaveLength(32);
      expect(received).toHaveLength(32);
    });

    it("최근 커맨드 로그 링 버퍼가 상태·한국어 요약·건수 제한을 정확히 기록한다", () => {
      const noSubRes = dispatchStudioHardwareCommand({ kind: "brush-size-delta", deltaPx: 5, source: "watch-ble" });
      expect(noSubRes.status).toBe("no-subscribers");
      expect(noSubRes.entry.summaryKo).toBe("브러시 크기 +5px");

      subscribeStudioHardwareCommands(() => undefined);
      dispatchStudioHardwareCommand({ kind: "activate-tool", tool: "select", source: "qr-mobile-remote" });
      expect(formatHardwareCommandSummaryKo({ kind: "activate-tool", tool: "eraser", source: "qr-mobile-remote" })).toBe("지우개 도구 전환");

      const recent = getRecentHardwareCommandLog(1);
      expect(recent).toHaveLength(1);
      expect(recent[0]?.status).toBe("executed");
      expect(recent[0]?.summaryKo).toBe("선택 도구 전환");
      expect(getRecentHardwareCommandLog(0)).toEqual([]);
    });
  });

  describe("5. 구독자 수명주기 & 실캔버스 에디터 브리지", () => {
    it("복수 구독자 팬아웃과 개별 해제가 정확히 동작한다", () => {
      const a = vi.fn();
      const b = vi.fn();
      const unsubA = subscribeStudioHardwareCommands(a);
      const unsubB = subscribeStudioHardwareCommands(b);
      expect(getStudioHardwareBusSubscriberCount()).toBe(2);

      const cmd: StudioHardwareCommand = { kind: "history-undo", source: "webhid-left-hand" };
      dispatchStudioHardwareCommand(cmd);
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);

      unsubA();
      expect(getStudioHardwareBusSubscriberCount()).toBe(1);
      dispatchStudioHardwareCommand(cmd);
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(2);

      unsubB();
      expect(getStudioHardwareBusSubscriberCount()).toBe(0);
    });

    it("applyStudioHardwareCommandToEditor가 브러시·줌·회전 명령을 클램핑해 적용한다", () => {
      const harness = createMockEditorHarness({ strokeWidth: 20, zoom: 1.0 });

      applyStudioHardwareCommandToEditor({ kind: "brush-size-delta", deltaPx: 10, source: "watch-ble" }, harness.actions);
      expect(harness.getState().strokeWidth).toBe(30);
      applyStudioHardwareCommandToEditor({ kind: "brush-size-delta", deltaPx: -500, source: "watch-ble" }, harness.actions);
      expect(harness.getState().strokeWidth).toBe(1);

      applyStudioHardwareCommandToEditor({ kind: "canvas-zoom-delta", deltaPercent: 25, source: "watch-ble" }, harness.actions);
      expect(harness.getState().zoom).toBe(1.25);
      applyStudioHardwareCommandToEditor({ kind: "canvas-zoom-delta", deltaPercent: 900, source: "qr-mobile-remote" }, harness.actions);
      expect(harness.getState().zoom).toBe(5);

      applyStudioHardwareCommandToEditor({ kind: "canvas-rotate-delta", deltaDeg: -15, source: "webhid-left-hand" }, harness.actions);
      applyStudioHardwareCommandToEditor({ kind: "canvas-rotate-delta", deltaDeg: 180, source: "qr-mobile-remote" }, harness.actions);
      expect(harness.getState().rotations).toEqual(["left", "right", "right"]);
    });

    it("layer-opacity-delta는 선택 레이어가 있으면 patchEl, 없으면 brushOpacity에 적용한다", () => {
      const harness = createMockEditorHarness({ brushOpacity: 0.8, selected: { id: "layer-hero", opacity: 0.7, hidden: false } });

      applyStudioHardwareCommandToEditor({ kind: "layer-opacity-delta", deltaPercent: -20, source: "watch-ble" }, harness.actions);
      expect(harness.getState().patches).toEqual([{ id: "layer-hero", opacity: 0.5 }]);
      expect(harness.getState().brushOpacity).toBe(0.8);

      harness.setSelected(null);
      applyStudioHardwareCommandToEditor({ kind: "layer-opacity-delta", deltaPercent: 15, source: "watch-ble" }, harness.actions);
      expect(harness.getState().brushOpacity).toBe(0.95);
    });

    it("toggle-layer-visibility, Undo/Redo, 스포이드, 도구 전환(select/pen/eraser)을 실행한다", () => {
      const harness = createMockEditorHarness({
        selected: { id: "layer-ink", opacity: 1, hidden: false },
        elements: [{ id: "layer-bg", opacity: 1, hidden: false }],
      });

      applyStudioHardwareCommandToEditor({ kind: "toggle-layer-visibility", source: "watch-ble" }, harness.actions);
      expect(harness.getState().patches).toEqual([{ id: "layer-ink", hidden: true }]);

      harness.setSelected(null);
      applyStudioHardwareCommandToEditor({ kind: "toggle-layer-visibility", source: "watch-ble" }, harness.actions);
      expect(harness.getState().patches[1]).toEqual({ id: "layer-bg", hidden: true });

      applyStudioHardwareCommandToEditor({ kind: "history-undo", source: "webhid-left-hand" }, harness.actions);
      applyStudioHardwareCommandToEditor({ kind: "history-redo", source: "webhid-left-hand" }, harness.actions);
      expect(harness.getState().historyCalls).toEqual(["undo", "redo"]);

      applyStudioHardwareCommandToEditor({ kind: "activate-eyedropper", source: "webhid-left-hand" }, harness.actions);
      expect(harness.getState().eyedropperActive).toBe(true);
      expect(harness.getState().disarmCount).toBe(1);

      applyStudioHardwareCommandToEditor({ kind: "activate-tool", tool: "select", source: "qr-mobile-remote" }, harness.actions);
      applyStudioHardwareCommandToEditor({ kind: "activate-tool", tool: "pen", source: "qr-mobile-remote" }, harness.actions);
      applyStudioHardwareCommandToEditor({ kind: "activate-tool", tool: "eraser", source: "qr-mobile-remote" }, harness.actions);
      expect(harness.getState().toolCalls).toEqual([
        { tool: "select", mode: undefined },
        { tool: "draw", mode: "pen" },
        { tool: "draw", mode: "eraser" },
      ]);
    });

    it("bindStudioEditorHardwareCommandBus가 studio-stroke-focus-activity와 연동해 보류·플러시를 자동 수행한다", () => {
      const harness = createMockEditorHarness({ strokeWidth: 16 });
      const unbind = bindStudioEditorHardwareCommandBus(() => harness.actions);

      setStudioStrokeFocusActivity("canvas-stroke", true);
      expect(isHardwareBusStrokeActive()).toBe(true);
      dispatchStudioHardwareCommand({ kind: "brush-size-delta", deltaPx: 4, source: "watch-ble" });
      dispatchStudioHardwareCommand({ kind: "history-undo", source: "watch-ble" });
      expect(harness.getState().strokeWidth).toBe(20);
      expect(harness.getState().historyCalls).toEqual([]);

      setStudioStrokeFocusActivity("canvas-stroke", false);
      expect(isHardwareBusStrokeActive()).toBe(false);
      expect(harness.getState().historyCalls).toEqual(["undo"]);

      unbind();
      expect(getStudioHardwareBusSubscriberCount()).toBe(0);
    });

    it("hasActiveStroke 2차 방어선이 터치 스트로크 중 파괴적 명령 실행을 차단한다", () => {
      const harness = createMockEditorHarness();
      harness.setActiveStroke(true);
      expect(applyStudioHardwareCommandToEditor({ kind: "history-undo", source: "watch-ble" }, harness.actions)).toBe(false);
      expect(applyStudioHardwareCommandToEditor({ kind: "brush-size-delta", deltaPx: 2, source: "watch-ble" }, harness.actions)).toBe(true);
      expect(harness.getState().historyCalls).toEqual([]);
      expect(harness.getState().strokeWidth).toBe(26);
    });
  });

  describe("6. 패널 -> 버스 -> 실캔버스 End-to-End 통합 & 코드 위생", () => {
    it("StudioSpatialDeviceHubPanel 워치 크라운·더블탭 클릭이 실캔버스 브리지와 동기화 배지를 갱신한다", () => {
      const harness = createMockEditorHarness({ strokeWidth: 24 });
      render(
        createElement<StudioSpatialDeviceHubPanelProps>(StudioSpatialDeviceHubPanel, {
          initialTab: "watch-companion",
        }),
      );
      expect(screen.getByTestId("watch-live-canvas-sync-badge").textContent).toContain("실캔버스 대기");

      let unbind: () => void = () => undefined;
      act(() => {
        unbind = bindStudioEditorHardwareCommandBus(() => harness.actions);
      });
      expect(screen.getByTestId("watch-live-canvas-sync-badge").textContent).toContain("실캔버스 연결됨");

      fireEvent.click(screen.getByRole("button", { name: "크라운 +3틱" }));
      expect(harness.getState().strokeWidth).toBe(30);
      expect(screen.getByTestId("watch-live-canvas-sync-badge").textContent).toContain("실캔버스 반영됨");

      act(() => { setStudioStrokeFocusActivity("canvas-stroke", true); });
      fireEvent.click(screen.getByRole("button", { name: "더블탭 실행" }));
      expect(harness.getState().historyCalls).toEqual([]);
      expect(screen.getByTestId("watch-live-canvas-sync-badge").textContent).toContain("획 끝난 뒤 반영");

      act(() => { setStudioStrokeFocusActivity("canvas-stroke", false); });
      expect(harness.getState().historyCalls).toEqual(["undo"]);
      act(() => { unbind(); });
    });

    it("ChromeProHardwareAndMediaSection WebHID 시뮬레이션 및 실장치 inputreport가 실캔버스를 제어한다", async () => {
      const harness = createMockEditorHarness({ strokeWidth: 18 });
      const unbind = bindStudioEditorHardwareCommandBus(() => harness.actions);

      let hidListener: ((event: WebHidInputReportEventLike) => void) | null = null;
      let opened = false;
      const fakeTourBox: WebHidDeviceLike = {
        vendorId: 0x0483, productId: 0x5740, productName: "TourBox Elite",
        get opened() { return opened; },
        async open() { opened = true; },
        async close() { opened = false; },
        addEventListener(_type, listener) { hidListener = listener; },
        removeEventListener() { hidListener = null; },
      };

      render(
        createElement<ChromeProHardwareAndMediaSectionProps>(ChromeProHardwareAndMediaSection, {
          env: {
            webHid: {
              isSecureContext: true,
              hid: {
                async requestDevice() { return [fakeTourBox]; },
                async getDevices() { return [fakeTourBox]; },
              },
            },
          },
        }),
      );

      fireEvent.click(screen.getByTestId("pro-tab-webhid-remote"));
      expect(screen.getByTestId("pro-webhid-live-sync-pill").textContent).toContain("실캔버스 연결됨");

      fireEvent.click(screen.getByTestId("pro-webhid-simulate-btn"));
      expect(harness.getState().strokeWidth).toBe(19);
      expect(screen.getByTestId("pro-webhid-live-sync-pill").textContent).toContain("실캔버스 반영됨");

      await act(async () => {
        fireEvent.click(screen.getByTestId("pro-webhid-connect-btn"));
      });
      const redoReport = new Uint8Array([0x01]);
      act(() => {
        hidListener?.({ reportId: 0x01, data: new DataView(redoReport.buffer), device: fakeTourBox });
      });
      expect(harness.getState().historyCalls).toEqual(["redo"]);
      act(() => { unbind(); });
    });

    it("신규 모듈이 줄 수 상한·타입 전용 임포트·원시색상 0건·strict TS 위생을 준수한다", () => {
      const busSource = readFileSync(resolve(MODULE_DIR, "studio-hardware-command-bus.ts"), "utf8");
      const bridgeSource = readFileSync(resolve(MODULE_DIR, "studio-editor-hardware-bridge.ts"), "utf8");
      const barrelSource = readFileSync(resolve(MODULE_DIR, "index.ts"), "utf8");

      expect(busSource.split("\n").length).toBeLessThanOrEqual(450);
      expect(bridgeSource.split("\n").length).toBeLessThanOrEqual(300);
      expect(barrelSource.split("\n").length).toBeLessThanOrEqual(60);

      for (const src of [busSource, bridgeSource, barrelSource]) {
        expect(RAW_COLOR_REGEX.test(src)).toBe(false);
        expect(src.includes("@ts-nocheck")).toBe(false);
        expect(/\bany\b/.test(src)).toBe(false);
      }
      expect(busSource).not.toMatch(/import\s+\{[^}]*\}\s+from\s+["']\.\.\/(?:spatial-device-hub|drawing)\//);
    });
  });
});
