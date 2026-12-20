import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { integratedPrimaryTargetsReady } from "./lib/studio-launch-integrated-dock.mts";
import {
  isExpectedStaticPreviewApiError,
  resolveStudioMobileDockIsolation,
  studioLaunchTouchTargetsReady,
} from "./verify-studio-launch.mts";


const STUDIO_URL = "http://127.0.0.1:51758/studio";
const launchHarness = readFileSync(new URL("./verify-studio-launch.mts", import.meta.url), "utf8");
const EXPECTED_HANDSHAKE_CLOSE = [
  "WebSocket connection to ",
  "'ws://127.0.0.1:51758/socket.io/?EIO=4&transport=websocket' failed: ",
  "Connection closed before receiving a handshake response",
].join("");

describe("Studio launch static-preview diagnostics", () => {
  it("owns the Vite listener directly and awaits shutdown even after browser failure", () => {
    expect(launchHarness).toContain('spawnVitePreview({ port, runner: "node-vite-bin"');
    expect(launchHarness).not.toContain('runner: "pnpm-exec"');
    expect(launchHarness).toMatch(/finally \{[^}]*await stopChildProcess\(server\);/u);
  });

  it("loads the cross-browser matrix with the same raw Node entry as nightly", () => {
    const entry = new URL("./qa/verify-studio-cross-browser-matrix.mjs", import.meta.url);
    const result = execFileSync(process.execPath, [
      "--input-type=module", "-e",
      'const matrix = await import(process.argv[1]); console.log(matrix.ENGINES.map(({ id }) => id).join(","));',
      entry.href,
    ], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(result.trim()).toBe("chromium,firefox,webkit");
  });

  it("통합 도크는 여섯 제품 도구의 44px, 중앙 터치, 좌우 경계, 겹침과 스크롤을 각각 검증한다", () => {
    const targets = ["펜", "지우개", "브러시", "브러시 색상", "레이어 열기", "더보기 · 도구와 도움말"].map((name, index) =>
      ({ name, width: 44, height: 44, left: index * 48, right: index * 48 + 44, top: 790, bottom: 834, centerHit: true }));
    const sample = { targets, toolbarLeft: 0, toolbarRight: 320, scrollWidth: 320, clientWidth: 320, viewportWidth: 320, viewportHeight: 844 };
    expect(integratedPrimaryTargetsReady(sample)).toBe(true);
    for (const change of [{ width: 43 }, { height: 43 }, { top: -1 }, { bottom: 845 }, { left: 40 }, { right: 321 }, { centerHit: false }, { name: "다른 도구" }])
      expect(integratedPrimaryTargetsReady({ ...sample, targets: targets.map((target, i) => i === 1 ? { ...target, ...change } : target) })).toBe(false);
    expect(integratedPrimaryTargetsReady({ ...sample, targets: targets.slice(1) })).toBe(false);
    expect(integratedPrimaryTargetsReady({ ...sample, scrollWidth: 330 })).toBe(false);
  });
  it("데스크톱 작화 화면에서 페이지 목록을 열고 실제 추가 버튼을 두 번 누른다", () => {
    const open = launchHarness.indexOf("await position.click()");
    const visible = launchHarness.indexOf('await pagesPane.waitFor({ state: "visible" })');
    const addition = launchHarness.indexOf("await addBtn.click(");
    expect(launchHarness).toContain('button.studio-drawing-page-position');
    expect(open).toBeGreaterThan(0);
    expect(visible).toBeGreaterThan(open);
    expect(addition).toBeGreaterThan(visible);
    expect(launchHarness.match(/await addBtn\.click\(/gu)).toHaveLength(2);
    expect(launchHarness).toContain("pageDelta < 2");
  });
  it("모바일 관리자 휴면 검사를 현재 셸의 요청 전·후 계약으로 수행한다", () => {
    expect(launchHarness).toContain("await inspectStudioMobileWorkspaceMenuDormancy(page)");
    expect(launchHarness).toContain('verifyMobileWorkspaceMenuGateDormant(page, "mobile")');
    expect(launchHarness).toContain('await openMobileWorkspaceMenu(page, dock)');
  });
  it("모바일 기본 여섯 도구를 스크롤 없이 모두 누를 수 있고 펼침 메뉴로 고급 기능을 연다", () => {
    expect(launchHarness).toContain('data-studio-mobile-primary-actions="true"');
    expect(launchHarness).toContain('data-studio-mobile-workspace-menu="true"');
    expect(launchHarness).toContain('primaryTargetCount === 6');
    expect(launchHarness).toContain('!primaryScrollable &&');
    expect(launchHarness).toContain('primaryHitTargetsReady &&');
    expect(launchHarness).toContain('await openMobileDrawingSettings(page, dock)');
    expect(launchHarness).toContain('await openMobileWorkspaceMenu(page, dock)');
    expect(launchHarness).not.toContain('primaryTargetCount >= 9');
    expect(launchHarness).not.toContain('data-studio-mobile-dock-scroll="primary"');
  });

  it("opens native mobile correction disclosure before querying controls and entering the modal", () => {
    const disclosure = launchHarness.indexOf('await correctionDetails.locator("summary").click()');
    const controls = launchHarness.indexOf('const lineCorrectionReady =');
    const modal = launchHarness.indexOf('await brushStudioLauncher.click()');
    expect(disclosure).toBeGreaterThan(0);
    expect(controls).toBeGreaterThan(disclosure);
    expect(modal).toBeGreaterThan(controls);
    expect(launchHarness).toContain('hasText: "세부 선 보정 설정"');
  });
  it("uses the canonical current-brush editor name without dropping mobile pressure coverage", () => {
    expect(launchHarness).toContain("hasText: STUDIO_BRUSH_LABELS.editCurrent");
    expect(launchHarness).toContain('name: STUDIO_BRUSH_LABELS.editCurrent, exact: true');
    expect(launchHarness).toContain('name: "전역 입력 보정"');
    expect(launchHarness).toContain('name: "필압 반응 강도"');
  });
  it("requires the shipped live-collaboration host on the Studio work session", () => {
    expect(launchHarness).toContain("data-studio-presence-dock='true'");
    expect(launchHarness).toContain("liveHostMounted");
  });

  it("drives the current unified brush catalogue rather than retired mobile copy", () => {
    expect(launchHarness).toContain('sheet.locator(\'[data-studio-open-brush-library="true"]\')');
    expect(launchHarness).toContain(
      'page.locator(\'[data-studio-brush-catalog-session="true"]\')',
    );
    expect(launchHarness).toContain(
      'getByRole("tab", { name: "에어브러시", exact: true })',
    );
    expect(launchHarness).not.toContain('name: "기본 프리셋 전체 보기"');
    expect(launchHarness).not.toContain('name: "앱 브러시"');
    expect(launchHarness).not.toContain(
      'getByRole("tab", { name: "페인트", exact: true })',
    );
  });

  it("opens the page sheet through the workspace toolbar even when the primary toolbar also offers pages", () => {
    expect(launchHarness).toContain(
      'secondaryToolbar.locator(\'button[aria-label="페이지 목록 열기"]\')',
    );
    expect(launchHarness).not.toContain(
      'dock.locator(\'button[aria-label="페이지 목록 열기"]\')',
    );
    expect(launchHarness).not.toContain(
      'dock.locator(\'button[aria-label="페이지"]\')',
    );
  });

  it("checks every rendered Brush Studio category target without fixing the product category count", () => {
    expect(studioLaunchTouchTargetsReady([44, 44, 44, 44, 44, 44])).toBe(true);
    expect(studioLaunchTouchTargetsReady([44])).toBe(true);
    expect(studioLaunchTouchTargetsReady([])).toBe(false);
    expect(studioLaunchTouchTargetsReady([44, 43.99])).toBe(false);
    expect(studioLaunchTouchTargetsReady([44, Number.NaN])).toBe(false);
    expect(launchHarness).not.toContain("categoryTabHeights.length === 5");
  });

  it("accepts an above-dock panel or a BODY-portalled modal cover over the inert dock", () => {
    const dockBox = { x: 0, y: 788, width: 390, height: 56 };
    const fullViewport = { x: 0, y: 0, width: 390, height: 844 };

    expect(resolveStudioMobileDockIsolation({
      panelBox: { x: 0, y: 0, width: 390, height: 788 },
      modalBox: null,
      dockBox,
      rootInert: false,
      modalPortalled: false,
    })).toMatchObject({ ok: true, panelEndsBeforeDock: true });

    expect(resolveStudioMobileDockIsolation({
      panelBox: fullViewport,
      modalBox: fullViewport,
      dockBox,
      rootInert: true,
      modalPortalled: true,
    })).toEqual({
      ok: true,
      panelEndsBeforeDock: false,
      modalCoversDock: true,
    });

    for (const contract of [
      { rootInert: false, modalPortalled: true, modalBox: fullViewport },
      { rootInert: true, modalPortalled: false, modalBox: fullViewport },
      { rootInert: true, modalPortalled: true, modalBox: { ...fullViewport, height: 760 } },
    ]) {
      expect(resolveStudioMobileDockIsolation({
        panelBox: fullViewport,
        dockBox,
        ...contract,
      }).ok).toBe(false);
    }

    expect(launchHarness).not.toContain("noPanelDockOverlap");
  });

  it("allows the exact active-preview Socket.IO handshake close", () => {
    expect(
      isExpectedStaticPreviewApiError(EXPECTED_HANDSHAKE_CLOSE, STUDIO_URL),
    ).toBe(true);
    expect(
      isExpectedStaticPreviewApiError(
        `${EXPECTED_HANDSHAKE_CLOSE} @ http://127.0.0.1:51758/assets/app-AbC123.js`,
        STUDIO_URL,
      ),
    ).toBe(true);
  });

  it.each([
    [
      "another preview port",
      EXPECTED_HANDSHAKE_CLOSE.replace(":51758/socket.io", ":51759/socket.io"),
      STUDIO_URL,
    ],
    [
      "another hostname",
      EXPECTED_HANDSHAKE_CLOSE.replace("127.0.0.1", "localhost"),
      STUDIO_URL,
    ],
    [
      "another WebSocket route",
      EXPECTED_HANDSHAKE_CLOSE.replace("/socket.io/", "/studio-live/"),
      STUDIO_URL,
    ],
    [
      "another transport",
      EXPECTED_HANDSHAKE_CLOSE.replace("transport=websocket", "transport=polling"),
      STUDIO_URL,
    ],
    [
      "another failure reason",
      EXPECTED_HANDSHAKE_CLOSE.replace(
        "Connection closed before receiving a handshake response",
        "net::ERR_CONNECTION_REFUSED",
      ),
      STUDIO_URL,
    ],
    [
      "unexpected trailing text",
      `${EXPECTED_HANDSHAKE_CLOSE} extra`,
      STUDIO_URL,
    ],
    [
      "wrong source origin",
      `${EXPECTED_HANDSHAKE_CLOSE} @ http://127.0.0.1:51759/assets/app.js`,
      STUDIO_URL,
    ],
    [
      "non-loopback preview",
      EXPECTED_HANDSHAKE_CLOSE,
      "http://192.168.0.8:51758/studio",
    ],
    [
      "secure preview",
      EXPECTED_HANDSHAKE_CLOSE,
      "https://127.0.0.1:51758/studio",
    ],
    ["malformed preview URL", EXPECTED_HANDSHAKE_CLOSE, "not-a-url"],
  ])("rejects %s", (_label, message, studioUrl) => {
    expect(isExpectedStaticPreviewApiError(message, studioUrl)).toBe(false);
  });

  it("allows only optional API failures from the active preview origin", () => {
    expect(
      isExpectedStaticPreviewApiError(
        "502 http://127.0.0.1:51758/api/auth/session",
        STUDIO_URL,
      ),
    ).toBe(true);
    expect(
      isExpectedStaticPreviewApiError(
        "500 http://127.0.0.1:51758/api/studio-ai/status",
        STUDIO_URL,
      ),
    ).toBe(true);
    expect(
      isExpectedStaticPreviewApiError(
        "500 http://127.0.0.1:51759/api/studio-ai/status",
        STUDIO_URL,
      ),
    ).toBe(false);
    expect(
      isExpectedStaticPreviewApiError(
        "500 http://127.0.0.1:51758/api/unexpected",
        STUDIO_URL,
      ),
    ).toBe(false);
  });
});
