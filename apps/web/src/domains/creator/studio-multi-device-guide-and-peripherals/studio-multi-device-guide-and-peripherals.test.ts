// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearStudioHardwareCommandBusForTest,
  subscribeStudioHardwareCommands,
  type StudioHardwareCommand,
} from "../hardware-command-bus";

import {
  ARKIT_52_BLENDSHAPE_KEYS,
  ARKIT_SAMPLE_EMOTION_PRESETS,
  BROWSER_PROBE_PRESETS,
  DEFAULT_FOOT_PEDAL_KEYMAP,
  EINK_MAX_BYTES_PER_SECOND,
  MULTI_DEVICE_GUIDE_CARDS,
  PERIPHERAL_KEYMAP_PRESETS,
  StudioMultiDeviceGuidePage,
  assignPeripheralActionBinding,
  buildEinkRedlineViewUrl,
  createAdaptiveTriggerDescriptor,
  createFaceLockBlueprint,
  createFootPedalClutchState,
  createQrPhonePairingSession,
  createSmartwatchDeadlineHapticTick,
  dampGazeTargetVector,
  dispatchPeripheralActionToBus,
  encodeEinkStrokeDeltaPacket,
  evaluateFaceLockProportionDrift,
  handleFootPedalPress,
  handleFootPedalRelease,
  isQrPhoneSessionExpired,
  mapQrPhoneRemoteEvent,
  mapSmartwatchCrownTicks,
  mapWebMidiCcToStudioParameter,
  probeBrowserHardwareCapabilities,
  processGamepadAnalogStick,
  releaseAllFootPedalClutches,
  resolveFootPedalSwitchByKey,
  runMultiDeviceGuideSelfCheck,
  sampleKoreanVisemeAtTime,
  snapArkitBlendshapesToEmotion,
  synthesizeKoreanDialogueVisemes,
  type ComicEmotionArchetypeId,
  type EinkRedlineStroke,
} from "./index";

beforeEach(() => {
  clearStudioHardwareCommandBusForTest();
});

afterEach(() => {
  cleanup();
  clearStudioHardwareCommandBusForTest();
});

describe("passive browser hardware capability probe", () => {
  it("reports full readiness on Chrome desktop without triggering permission prompts", () => {
    const midiSpy = vi.fn();
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: midiSpy,
      configurable: true,
    });

    const report = probeBrowserHardwareCapabilities(BROWSER_PROBE_PRESETS["chrome-desktop"]);
    expect(report.triggeredPermissionPrompt).toBe(false);
    expect(midiSpy).not.toHaveBeenCalled();
    expect(report.browserFamily).toBe("chromium");
    expect(report.isSafari).toBe(false);
    expect(report.readyDevicesCount).toBe(5);
    expect(report.universalDevicesCount).toBe(3);
    expect(report.safariLimitationNoticeKo).toBeNull();
    expect(report.capabilities.webBluetooth.badgeTextKo).toBe("바로 사용 가능");
    expect(report.capabilities.webHid.supported).toBe(true);
    expect(report.capabilities.webMidi.supported).toBe(true);
  });

  it("honestly detects Safari and iPadOS limitations while highlighting universal 3 devices", () => {
    const safariMac = probeBrowserHardwareCapabilities(BROWSER_PROBE_PRESETS["safari-macos"]);
    const safariIpad = probeBrowserHardwareCapabilities(BROWSER_PROBE_PRESETS["safari-ipados"]);

    expect(safariMac.isSafari).toBe(true);
    expect(safariMac.isIpadOs).toBe(false);
    expect(safariIpad.isSafari).toBe(true);
    expect(safariIpad.isIpadOs).toBe(true);

    for (const report of [safariMac, safariIpad]) {
      expect(report.capabilities.webBluetooth.supported).toBe(false);
      expect(report.capabilities.webHid.supported).toBe(false);
      expect(report.capabilities.webMidi.supported).toBe(false);
      expect(report.capabilities.webBluetooth.badgeTextKo).toBe("Chrome·Edge 필요");
      expect(report.safariLimitationNoticeKo).toContain("Chrome · Edge");
      expect(report.deviceCompatibility["qr-phone-palette"].worksInAllBrowsers).toBe(true);
      expect(report.deviceCompatibility["qr-phone-palette"].badgeTextKo).toBe("설치 없이 QR로 연결");
      expect(report.deviceCompatibility["foot-pedal-clutch"].worksInCurrentBrowser).toBe(true);
      expect(report.deviceCompatibility["eink-redline-board"].worksInCurrentBrowser).toBe(true);
      expect(report.deviceCompatibility["smartwatch-ble-bridge"].experimental).toBe(true);
      expect(report.deviceCompatibility["smartwatch-ble-bridge"].worksInCurrentBrowser).toBe(false);
    }
  });

  it("flags secure context requirement when HTTPS is unavailable", () => {
    const insecure = probeBrowserHardwareCapabilities({
      ...BROWSER_PROBE_PRESETS["chrome-desktop"],
      isSecureContext: false,
    });
    expect(insecure.capabilities.webBluetooth.supported).toBe(false);
    expect(insecure.capabilities.webBluetooth.badgeTextKo).toBe("HTTPS 보안 연결 필요");
    expect(insecure.capabilities.webHid.badgeTextKo).toBe("HTTPS 보안 연결 필요");
  });
});

describe("5 peripheral bus adapters and conflict-free action mapper", () => {
  it("creates 30-second QR phone pairing sessions and maps palette/light events", () => {
    const session = createQrPhonePairingSession("https://www.toonstudio.cloud/", 10_000);
    expect(session.ttlSeconds).toBe(30);
    expect(session.expiresAtMs).toBe(40_000);
    expect(isQrPhoneSessionExpired(session, 39_999)).toBe(false);
    expect(isQrPhoneSessionExpired(session, 40_000)).toBe(true);

    const swatchResult = mapQrPhoneRemoteEvent(
      {
        kind: "palette-swatch",
        sessionId: session.sessionId,
        seq: 1,
        labelKo: "먹색",
        l: 0.25,
        c: 0.04,
        h: 162,
      },
      session,
      15_000,
      0,
    );
    expect(swatchResult.accepted).toBe(true);
    expect(swatchResult.swatchCssOklch).toBe("oklch(0.25 0.04 162)");
    expect(swatchResult.busCommand).toEqual({ kind: "activate-tool", tool: "pen", source: "qr-mobile-remote" });

    const lightResult = mapQrPhoneRemoteEvent(
      {
        kind: "light-angle",
        sessionId: session.sessionId,
        seq: 2,
        azimuthDeg: 90,
        elevationDeg: 45,
        intensity: 1.5,
      },
      session,
      15_000,
      1,
    );
    expect(lightResult.accepted).toBe(true);
    expect(lightResult.lightRig?.intensity).toBe(1);
    expect(lightResult.busCommand).toBeNull();

    const expiredResult = mapQrPhoneRemoteEvent(
      { kind: "quick-action", sessionId: session.sessionId, seq: 3, action: "undo" },
      session,
      45_000,
      2,
    );
    expect(expiredResult.accepted).toBe(false);
    expect(expiredResult.busCommand).toBeNull();
  });

  it("handles 3-switch foot pedal hold/release, ignores key-repeat, and clears stuck keys on blur/disconnect", () => {
    const bindings = PERIPHERAL_KEYMAP_PRESETS["webtoon-inking"].bindings;
    expect(resolveFootPedalSwitchByKey("F13", DEFAULT_FOOT_PEDAL_KEYMAP)).toBe("pedal-left");
    expect(resolveFootPedalSwitchByKey("f14", DEFAULT_FOOT_PEDAL_KEYMAP)).toBe("pedal-middle");
    expect(resolveFootPedalSwitchByKey("F15", DEFAULT_FOOT_PEDAL_KEYMAP)).toBe("pedal-right");

    const initial = createFootPedalClutchState("pen");
    const held = handleFootPedalPress(initial, "pedal-left", bindings);
    expect(held.handled).toBe(true);
    expect(held.state.activeTool).toBe("eraser");
    expect(held.emittedCommands).toEqual([{ kind: "activate-tool", tool: "eraser", source: "companion-bridge" }]);

    // OS repeat while held must be ignored
    const repeated = handleFootPedalPress(held.state, "pedal-left", bindings, { repeat: true });
    expect(repeated.handled).toBe(false);
    expect(repeated.emittedCommands).toHaveLength(0);

    // Clean release reverts to pen
    const released = handleFootPedalRelease(held.state, "pedal-left", bindings);
    expect(released.state.activeTool).toBe("pen");
    expect(released.state.pressedSwitches).toEqual([]);
    expect(released.emittedCommands).toEqual([{ kind: "activate-tool", tool: "pen", source: "companion-bridge" }]);

    // Anti-stuck invariant: hold eraser + voice PTT, then trigger blur/disconnect
    const heldBoth1 = handleFootPedalPress(initial, "pedal-left", bindings);
    const heldBoth2 = handleFootPedalPress(heldBoth1.state, "pedal-right", bindings);
    expect(heldBoth2.state.activeTool).toBe("eraser");
    expect(heldBoth2.state.voiceDirectorPttActive).toBe(true);

    const recovered = releaseAllFootPedalClutches(heldBoth2.state, "blur");
    expect(recovered.handled).toBe(true);
    expect(recovered.state.activeTool).toBe("pen");
    expect(recovered.state.voiceDirectorPttActive).toBe(false);
    expect(recovered.state.pressedSwitches).toEqual([]);
    expect(recovered.state.lastReleaseReason).toBe("blur");
    expect(recovered.emittedCommands).toEqual([{ kind: "activate-tool", tool: "pen", source: "companion-bridge" }]);

    // Eyedropper clutch disconnect recovery restores baseTool cleanly with a single activate-tool
    const colorBindings = PERIPHERAL_KEYMAP_PRESETS["coloring-background"].bindings;
    const eyeHeld = handleFootPedalPress(initial, "pedal-left", colorBindings);
    expect(eyeHeld.state.eyedropperClutchActive).toBe(true);
    const eyeDisconnected = releaseAllFootPedalClutches(eyeHeld.state, "disconnect");
    expect(eyeDisconnected.state.eyedropperClutchActive).toBe(false);
    expect(eyeDisconnected.emittedCommands).toEqual([{ kind: "activate-tool", tool: "pen", source: "companion-bridge" }]);
  });

  it("filters gamepad deadzone, clamps MIDI CC 0..127, and bounds adaptive triggers to finite [0, 1]", () => {
    const inside = processGamepadAnalogStick({ axisX: 0.08, axisY: -0.07 });
    expect(inside.inDeadzone).toBe(true);
    expect(inside.rotateDeg).toBe(0);
    expect(inside.panX).toBe(0);
    expect(inside.busCommand).toBeNull();

    const nanStick = processGamepadAnalogStick({ axisX: Number.NaN, axisY: Number.POSITIVE_INFINITY });
    expect(nanStick.inDeadzone).toBe(true);
    expect(Number.isFinite(nanStick.rotateDeg)).toBe(true);

    const tilted = processGamepadAnalogStick({ axisX: 0.85, axisY: 0 });
    expect(tilted.inDeadzone).toBe(false);
    expect(tilted.rotateDeg).toBeGreaterThan(0);
    expect(tilted.busCommand?.kind).toBe("canvas-rotate-delta");

    const midiHigh = mapWebMidiCcToStudioParameter({ rawCcValue: 999, target: "brush-opacity", previousValue: 40 });
    expect(midiHigh.ccValue).toBe(127);
    expect(midiHigh.mappedValue).toBeLessThanOrEqual(100);
    expect(midiHigh.busCommand?.kind).toBe("layer-opacity-delta");

    const midiLow = mapWebMidiCcToStudioParameter({ rawCcValue: -50, target: "brush-size", previousValue: 60 });
    expect(midiLow.ccValue).toBe(0);
    expect(midiLow.mappedValue).toBeGreaterThanOrEqual(1);
    expect(midiLow.busCommand?.kind).toBe("brush-size-delta");

    const safeTrigger = createAdaptiveTriggerDescriptor("brush-resistance", Number.NaN, 5);
    expect(safeTrigger.finite).toBe(true);
    expect(safeTrigger.tension).toBeGreaterThanOrEqual(0);
    expect(safeTrigger.tension).toBeLessThanOrEqual(1);
    expect(safeTrigger.startPosition).toBe(1);
  });

  it("enforces experimental non-biometric smartwatch bridge and <= 15 KB/s E-Ink redline guard", () => {
    const crown = mapSmartwatchCrownTicks(3, 2);
    expect(crown.experimental).toBe(true);
    expect(crown.busCommand).toEqual({ kind: "brush-size-delta", deltaPx: 6, source: "watch-ble" });

    const haptic = createSmartwatchDeadlineHapticTick(10, "마감 검수");
    expect(haptic).not.toBeNull();
    expect(haptic!.experimental).toBe(true);
    expect(haptic!.isBiometricOrMedical).toBe(false);
    expect(haptic!.category).toBe("deadline-timer-reminder");

    const einkUrl = buildEinkRedlineViewUrl({ episodeId: "ep_09", pageNumber: 4 });
    expect(einkUrl).toContain("contrast=mono");
    expect(einkUrl).toContain("motion=none");
    expect(einkUrl).toContain("episode=ep_09");

    // Heavy stroke payload must be automatically bounded <= 15 KB/s
    const heavyStrokes: EinkRedlineStroke[] = Array.from({ length: 80 }, (_, strokeIdx) => ({
      id: `s${strokeIdx}`,
      points: Array.from({ length: 60 }, (_, ptIdx) => ({
        x: ptIdx * 12 + strokeIdx,
        y: (ptIdx % 10) * 15,
      })),
    }));
    const packet = encodeEinkStrokeDeltaPacket(heavyStrokes, 1);
    expect(packet.bytesPerSecond).toBeLessThanOrEqual(EINK_MAX_BYTES_PER_SECOND);
    expect(packet.withinBandwidthGuard).toBe(true);
    expect(packet.truncated).toBe(true);
  });

  it("resolves key-mapping conflicts by swapping and dispatches real commands to StudioHardwareCommandBus", () => {
    const base = PERIPHERAL_KEYMAP_PRESETS["webtoon-inking"].bindings;
    // pedal-middle is currently "undo"; assign "undo" to pedal-left -> swaps with pedal-middle
    const assigned = assignPeripheralActionBinding(base, "pedal-left", "undo");
    expect(assigned.conflictResolved).toBe(true);
    expect(assigned.swappedSlotId).toBe("pedal-middle");
    expect(assigned.nextBindings["pedal-left"]).toBe("undo");
    expect(assigned.nextBindings["pedal-middle"]).toBe("toggle-eraser");

    const received: StudioHardwareCommand[] = [];
    const unsubscribe = subscribeStudioHardwareCommands((cmd) => received.push(cmd));
    const outcome = dispatchPeripheralActionToBus("brush-size-up", "qr-mobile-remote", { brushStepPx: 5 });
    unsubscribe();

    expect(outcome.busResult?.status).toBe("executed");
    expect(received).toEqual([{ kind: "brush-size-delta", deltaPx: 5, source: "qr-mobile-remote" }]);
  });
});

describe("VRM ARKit blendshape snap, Korean viseme lipsync, and Face-Lock proportion anchor", () => {
  it("clamps NaN/out-of-range blendshapes, snaps all 8 comic emotions, and damps gaze smoothly", () => {
    expect(ARKIT_52_BLENDSHAPE_KEYS).toHaveLength(52);

    const messy = snapArkitBlendshapesToEmotion({
      jawOpen: Number.NaN,
      eyeWideLeft: Number.POSITIVE_INFINITY,
      mouthSmileLeft: 4.5,
      mouthSmileRight: -3,
    });
    for (const key of ARKIT_52_BLENDSHAPE_KEYS) {
      const value = messy.clampedBlendshapes[key];
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }

    const emotions: readonly ComicEmotionArchetypeId[] = [
      "surprise", "anger", "smile", "determination", "sadness", "flustered", "neutral", "wink",
    ];
    for (const emotionId of emotions) {
      const snapped = snapArkitBlendshapesToEmotion(ARKIT_SAMPLE_EMOTION_PRESETS[emotionId]);
      expect(snapped.emotionId).toBe(emotionId);
      expect(snapped.confidence).toBeGreaterThan(0.2);
    }

    const step1 = dampGazeTargetVector({ yaw: 0, pitch: 0, depthMeters: 1.5 }, { yaw: 0.8, pitch: -0.4, depthMeters: 1.0 }, 0.05);
    const step2 = dampGazeTargetVector(step1, { yaw: 0.8, pitch: -0.4, depthMeters: 1.0 }, 0.05);
    expect(step1.yaw).toBeGreaterThan(0);
    expect(step1.yaw).toBeLessThan(0.8);
    expect(step2.yaw).toBeGreaterThan(step1.yaw);
    expect(step2.yaw).toBeLessThanOrEqual(0.8);
  });

  it("decomposes Korean Hangul vowels and bilabial consonants into timed viseme frames", () => {
    const babo = synthesizeKoreanDialogueVisemes("바보", 120);
    // 바 -> closed(ㅂ) + aa(ㅏ), 보 -> closed(ㅂ) + oh(ㅗ)
    expect(babo.frames.map((frame) => frame.viseme)).toEqual(["closed", "aa", "closed", "oh"]);
    expect(sampleKoreanVisemeAtTime(babo, 5)).toBe("closed");
    expect(sampleKoreanVisemeAtTime(babo, 60)).toBe("aa");

    const diphthong = synthesizeKoreanDialogueVisemes("화원 기구 세", 120);
    const shapes = new Set(diphthong.frames.map((frame) => frame.viseme));
    expect(shapes.has("ou")).toBe(true);
    expect(shapes.has("aa")).toBe(true);
    expect(shapes.has("oh")).toBe(true);
    expect(shapes.has("ih")).toBe(true);
    expect(shapes.has("ee")).toBe(true);
    expect(shapes.has("closed")).toBe(true);
  });

  it("classifies Face-Lock proportion drift across episodes (<= 5% safe, > 8% warning)", () => {
    const blueprint = createFaceLockBlueprint({
      characterId: "char-hana",
      characterName: "하나",
      canonicalEpisodeNumber: 1,
      ratios: { eyeLineRatio: 0.5, noseBridgeRatio: 0.25, jawWidthRatio: 0.6, earHeightRatio: 0.2 },
    });

    const safe = evaluateFaceLockProportionDrift(
      blueprint,
      { eyeLineRatio: 0.51, noseBridgeRatio: 0.25, jawWidthRatio: 0.62, earHeightRatio: 0.2 },
      12,
    );
    expect(safe.status).toBe("safe");
    expect(safe.isSafe).toBe(true);
    expect(safe.maxDriftPercent).toBeLessThanOrEqual(5);

    const caution = evaluateFaceLockProportionDrift(
      blueprint,
      { eyeLineRatio: 0.5, noseBridgeRatio: 0.25, jawWidthRatio: 0.64, earHeightRatio: 0.2 },
      18,
    );
    expect(caution.status).toBe("caution");
    expect(caution.maxDriftPercent).toBeGreaterThan(5);
    expect(caution.maxDriftPercent).toBeLessThanOrEqual(8);

    const warning = evaluateFaceLockProportionDrift(
      blueprint,
      { eyeLineRatio: 0.5, noseBridgeRatio: 0.25, jawWidthRatio: 0.67, earHeightRatio: 0.2 },
      30,
    );
    expect(warning.status).toBe("drift-warning");
    expect(warning.isSafe).toBe(false);
    expect(warning.maxDriftPercent).toBeGreaterThan(8);
    expect(warning.correctionHintKo).toContain("턱선 폭");
  });

  it("passes runMultiDeviceGuideSelfCheck()", () => {
    const report = runMultiDeviceGuideSelfCheck();
    expect(report.ok).toBe(true);
    expect(report.checks.every((item) => item.passed)).toBe(true);
  });
});

describe("StudioMultiDeviceGuidePage UI and static hygiene", () => {
  it("renders Safari/iPadOS notice, 5 ordered cards, virtual pedal clutch, and live preset binding", () => {
    const received: StudioHardwareCommand[] = [];
    const unsubscribe = subscribeStudioHardwareCommands((cmd) => received.push(cmd));

    const { container } = render(
      createElement(StudioMultiDeviceGuidePage, {
        probeEnvOverride: BROWSER_PROBE_PRESETS["safari-ipados"],
      }),
    );

    expect(screen.getByRole("heading", { level: 1, name: "보조 기기 연결" })).toBeTruthy();
    expect(screen.getByText("지금 이 브라우저에서 되는 것")).toBeTruthy();
    const safariNotice = container.querySelector("[data-safari-notice]");
    expect(safariNotice?.textContent).toContain("Chrome · Edge");

    const renderedCards = [...container.querySelectorAll("[data-device-card]")].map((el) =>
      el.getAttribute("data-device-card"),
    );
    expect(renderedCards).toEqual(MULTI_DEVICE_GUIDE_CARDS.map((card) => card.id));

    // Hold virtual left pedal -> temporary eraser, then release -> pen
    const leftPedal = container.querySelector('[data-virtual-pedal="pedal-left"]') as HTMLButtonElement;
    fireEvent.pointerDown(leftPedal);
    expect(screen.getByText("현재 도구: 지우개(임시)")).toBeTruthy();
    fireEvent.pointerUp(leftPedal);
    expect(screen.getByText("현재 도구: 펜(기본)")).toBeTruthy();

    // Preset switch updates binding dropdown cleanly
    fireEvent.click(screen.getByRole("button", { name: "채색·배경 집중" }));
    expect(screen.getByText(/채색·배경 집중 프리셋 적용 완료/u)).toBeTruthy();

    // Virtual MIDI slider dispatches hardware command and displays latency
    const midiSlider = screen.getByLabelText(/가상 MIDI 다이얼/u);
    fireEvent.change(midiSlider, { target: { value: "120" } });
    expect(screen.getAllByText(/입력 지연/u).length).toBeGreaterThan(0);
    expect(received.some((cmd) => cmd.kind === "activate-tool")).toBe(true);
    expect(received.some((cmd) => cmd.kind === "layer-opacity-delta")).toBe(true);

    // Progressive VRM / LipSync / Face-Lock disclosure updates live when interacted with
    fireEvent.click(screen.getByRole("button", { name: "카메라 · 립싱크" }));
    expect(container.querySelector('[data-devices-vrm-focus-banner="true"]')?.textContent).toContain("카메라 · 립싱크 집중 보기");
    const resetAllBtn = screen.getByRole("button", { name: "전체 5종 기기 다시 보기" });
    fireEvent.click(resetAllBtn);
    expect(container.querySelector('[data-devices-vrm-focus-banner="true"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "윙크" }));
    expect(screen.getByText(/스냅 결과:/u).textContent).toContain("윙크");
    const jawSlider = screen.getByLabelText(/작화 비율 유지 점검/u);
    fireEvent.change(jawSlider, { target: { value: "1.12" } });
    expect(screen.getByText(/작화 붕괴 경고/u)).toBeTruthy();

    // Scannable QR SVG (>= 21x21) + clickable pairing/E-Ink links
    const qrSvg = container.querySelector('[data-testid="qr-pairing-svg"]');
    expect(qrSvg).toBeTruthy();
    expect(Number(qrSvg?.getAttribute("data-qr-modules"))).toBeGreaterThanOrEqual(21);
    expect(container.querySelector('[data-testid="qr-pairing-url-link"]')?.getAttribute("href")).toContain("#session=");
    expect(container.querySelector('[data-testid="eink-redline-url-link"]')?.getAttribute("href")).toContain("view=eink-redline");

    // Idle home GPU, local Ollama/LLaMA AI, and zero-overage STUN/TURN defense card
    const offloadCard = container.querySelector('[data-home-gpu-offload-card="true"]');
    expect(offloadCard).toBeTruthy();
    expect(offloadCard?.textContent).toContain("내 집 PC 남는 GPU · 로컬 AI(Ollama/LLaMA) + 무료 STUN/TURN 0원 방어 구조");
    expect(offloadCard?.textContent).toContain("800GB(80%)");
    expect(offloadCard?.textContent).toContain("900초");
    expect(container.querySelector('[data-devices-infra-guide-link="true"]')?.getAttribute("href")).toBe(
      "/about/technology/infrastructure",
    );

    unsubscribe();
  });

  it("virtual pedal fires once per pointer click, supports keyboard activation, and shows 44px Korean viseme chips", () => {
    window.history.replaceState(null, "", "/devices");
    const received: StudioHardwareCommand[] = [];
    const unsubscribe = subscribeStudioHardwareCommands((cmd) => received.push(cmd));

    const { container } = render(
      createElement(StudioMultiDeviceGuidePage, {
        probeEnvOverride: BROWSER_PROBE_PRESETS["chrome-desktop"],
      }),
    );

    const middlePedal = container.querySelector('[data-virtual-pedal="pedal-middle"]') as HTMLButtonElement;
    // Simulates browser pointer sequence (pointerDown -> pointerUp -> click detail=1)
    fireEvent.pointerDown(middlePedal);
    fireEvent.pointerUp(middlePedal);
    fireEvent.click(middlePedal, { detail: 1 });
    expect(received.filter((cmd) => cmd.kind === "history-undo")).toHaveLength(1);

    // Keyboard activation (detail=0) also triggers a single tap
    fireEvent.click(middlePedal, { detail: 0 });
    expect(received.filter((cmd) => cmd.kind === "history-undo")).toHaveLength(2);

    expect(screen.getByRole("button", { name: "창 밖 클릭 시 안전 해제 시험" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "QR 새로 발급" }));
    expect(screen.getByText(/새 보안 QR 연결 코드 발급 완료/u)).toBeTruthy();

    const visemeChips = screen.getAllByRole("button", { name: /· 아$/u });
    const visemeChip = visemeChips.find((btn) => btn.getAttribute("aria-pressed") === "false")!;
    expect(visemeChip).toBeTruthy();
    expect(visemeChip.className).toContain("min-h-11");
    expect(visemeChip.className).toContain("min-w-11");
    expect(visemeChip.className).toContain("focus-visible:ring-2");
    expect(visemeChip.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(visemeChip);
    expect(visemeChip.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/입모양 · 아 \(/u)).toBeTruthy();

    unsubscribe();
  });

  it("enforces static hygiene: zero raw colors, zero transition-all, zero Web Storage, and <= 680 lines", () => {
    const dir = path.resolve(
      process.cwd(),
      "apps/web/src/domains/creator/studio-multi-device-guide-and-peripherals",
    );
    const files = fs.readdirSync(dir).filter((name) => /\.(ts|tsx)$/u.test(name));
    expect(files.length).toBeGreaterThanOrEqual(6);

    const rawColorRegex = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/u;
    const rawTailwindColorRegex = /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/u;
    const storageToken = `${"local"}Storage|${"session"}Storage`;
    const storageRegex = new RegExp(`\\b(?:${storageToken})\\b`, "u");
    const transitionAllRegex = /\btransition-all\b/u;

    for (const fileName of files) {
      const source = fs.readFileSync(path.join(dir, fileName), "utf8");
      const lineCount = source.split("\n").length;
      if (fileName.endsWith(".test.ts")) {
        expect(lineCount, fileName).toBeLessThanOrEqual(650);
        continue;
      }
      expect(lineCount, fileName).toBeLessThanOrEqual(680);
      expect(rawColorRegex.test(source), `${fileName} must not contain raw hex/rgb/hsl`).toBe(false);
      expect(rawTailwindColorRegex.test(source), `${fileName} must not use raw Tailwind colors`).toBe(false);
      expect(storageRegex.test(source), `${fileName} must not access Web Storage`).toBe(false);
      expect(transitionAllRegex.test(source), `${fileName} must not use transition-all`).toBe(false);
    }
  });
});
