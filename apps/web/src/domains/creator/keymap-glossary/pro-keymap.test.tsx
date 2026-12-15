// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioQuickStartPanel } from "../workspace/StudioQuickStartPanel";
import { STUDIO_SHORTCUT_ACTIONS } from "../studio-app-settings";
import {
  FORMAT_INTERCHANGE_BRIDGES,
  KEYMAP_SKIN_IDS,
  ROUNDTRIP_CHECKLIST_ITEMS,
  STUDIO_KEYMAP_SKIN_PRESETS,
  STUDIO_SHORTCUT_PRESET_CHANGE_EVENT,
  StudioProOnboardingSection,
  WEBTOON_PIPELINE_STAGES,
  WEBTOON_PRO_ROLE_GUIDES,
  applyKeymapSkinToShortcuts,
  buildKeymapSkinShortcuts,
  detectBestMatchingKeymapSkin,
  diffKeymapShortcuts,
  dispatchKeymapPresetChangeEvent,
  evaluateRoundtripChecklistProgress,
  inspectPsbHeaderBridge,
  translateDevTermToWebtoonPro,
  validateKeymapShortcuts,
} from "./index";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function build8BpsHeader(opts: {
  version: 1 | 2;
  width: number;
  height: number;
  channels?: number;
  bits?: number;
}): ArrayBuffer {
  const buf = new ArrayBuffer(26);
  const view = new DataView(buf);
  view.setUint32(0, 0x38425053, false);
  view.setUint16(4, opts.version, false);
  view.setUint16(12, opts.channels ?? 4, false);
  view.setUint32(14, opts.height, false);
  view.setUint32(18, opts.width, false);
  view.setUint16(22, opts.bits ?? 8, false);
  view.setUint16(24, 3, false);
  return buf;
}

describe("웹툰 실무 단축키 스킨 & 충돌 검증", () => {
  it("기본 · 클립스튜디오(CSP) · 포토샵(PS) 3종 스킨이 모든 공식 액션에 대해 충돌 0건이다", () => {
    expect(STUDIO_KEYMAP_SKIN_PRESETS).toHaveLength(3);

    for (const skinId of KEYMAP_SKIN_IDS) {
      const shortcuts = buildKeymapSkinShortcuts(skinId);
      expect(Object.keys(shortcuts)).toHaveLength(STUDIO_SHORTCUT_ACTIONS.length);

      const validation = validateKeymapShortcuts(shortcuts);
      expect(validation.conflictCount, skinId).toBe(0);
      expect(validation.browserReservedWarnings, skinId).toHaveLength(0);
      expect(validation.isClean, skinId).toBe(true);
      expect(detectBestMatchingKeymapSkin(shortcuts)).toBe(skinId);
    }

    const csp = applyKeymapSkinToShortcuts("comic-paint-compat");
    expect(csp.shortcuts["tool-pen"]).toBe("P");
    expect(csp.shortcuts["toggle-transparent-color"]).toBe("C");
    expect(csp.shortcuts["tool-pixel"]).toBe("B");
    expect(csp.shortcuts["tool-blend"]).toBe("J");
    expect(csp.shortcuts.redo).toBe("Mod+Y");

    const ps = applyKeymapSkinToShortcuts("raster-photo-compat", csp.shortcuts);
    expect(ps.shortcuts["tool-pen"]).toBe("B");
    expect(ps.shortcuts["tool-pixel"]).toBe("Shift+B");
    expect(ps.shortcuts["tool-fill"]).toBe("G");
    expect(ps.shortcuts["flip-canvas"]).toBe("Shift+H");
    expect(ps.shortcuts["tool-transform"]).toBe("Shift+T");
    expect(diffKeymapShortcuts(csp.shortcuts, ps.shortcuts).length).toBeGreaterThan(5);
  });

  it("인위적인 단축키 충돌과 브라우저 예약 키(Mod+T)를 정확히 탐지한다", () => {
    const broken = {
      ...buildKeymapSkinShortcuts("studio-default"),
      "tool-pen": "C",
      "tool-transform": "Mod+T",
    };
    const report = validateKeymapShortcuts(broken);
    expect(report.conflictCount).toBeGreaterThan(0);
    expect(report.browserReservedWarnings.some((w) => w.chordKey === "Mod+T")).toBe(true);
    expect(report.isClean).toBe(false);

    const listener = vi.fn();
    window.addEventListener(STUDIO_SHORTCUT_PRESET_CHANGE_EVENT, listener);
    dispatchKeymapPresetChangeEvent("comic-paint-compat", buildKeymapSkinShortcuts("comic-paint-compat"));
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(STUDIO_SHORTCUT_PRESET_CHANGE_EVENT, listener);
  });
});

describe("웹툰 실무 7단계 공정 · 4대 직군 · 용어 번역 · PSB/.skp 체크리스트", () => {
  it("7단계 공정과 4대 직군, 파일 교환 브리지(PSD/PSB/CLIP/SKP)를 빠짐없이 제공한다", () => {
    expect(WEBTOON_PIPELINE_STAGES.map((s) => s.labelKo)).toEqual([
      "글콘티",
      "그림콘티",
      "3D 스케치/배경(.skp/.glb)",
      "펜선",
      "밑색·셀명암",
      "효과·식자",
      "플랫폼 분할(.psd/.png)",
    ]);
    expect(WEBTOON_PRO_ROLE_GUIDES.map((r) => r.roleTitleKo)).toEqual([
      "글/콘티",
      "3D배경 어시",
      "선화/채색 어시",
      "PD/감독",
    ]);
    expect(FORMAT_INTERCHANGE_BRIDGES.map((b) => b.extension)).toEqual([".psd", ".psb", ".clip", ".skp"]);
  });

  it("용어 번역 필터, 왕복 체크리스트, PSB 64비트 헤더 사전 점검이 정확히 동작한다", () => {
    const halftoneHits = translateDevTermToWebtoonPro("망점");
    expect(halftoneHits.some((e) => e.proTermKo.includes("망점"))).toBe(true);

    const requiredPsd = ROUNDTRIP_CHECKLIST_ITEMS
      .filter((item) => item.group === "psd-roundtrip" && item.requiredForSafeHandoff)
      .map((item) => item.id);
    const partial = evaluateRoundtripChecklistProgress("psd-roundtrip", requiredPsd.slice(0, 1));
    expect(partial.isReadyForHandoff).toBe(false);
    const ready = evaluateRoundtripChecklistProgress("psd-roundtrip", requiredPsd);
    expect(ready.isReadyForHandoff).toBe(true);

    const psbReport = inspectPsbHeaderBridge(
      build8BpsHeader({ version: 2, width: 720, height: 48_000 }),
      "episode-01.psb",
    );
    expect(psbReport.validSignature).toBe(true);
    expect(psbReport.container).toBe("psb");
    expect(psbReport.splitPartRecommendation).toBe(2);
    expect(psbReport.statusMessageKo).toContain("64비트 PSB 헤더");

    const invalid = inspectPsbHeaderBridge(new ArrayBuffer(8));
    expect(invalid.validSignature).toBe(false);
  });
});

describe("현업 온보딩 UI 및 QuickStart 연결", () => {
  it("StudioProOnboardingSection에서 CSP/PS 전환·공정·용어·왕복 체크리스트를 상호작용한다", () => {
    const onApply = vi.fn();
    render(<StudioProOnboardingSection defaultExpanded onApplyShortcuts={onApply} />);

    fireEvent.click(screen.getByTestId("keymap-skin-btn-comic-paint-compat"));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ "tool-pen": "P" }), "comic-paint-compat");
    expect(screen.getByTestId("pro-onboarding-active-skin-badge").textContent).toContain("클립스튜디오");
    expect(screen.getByTestId("keymap-validation-badge").textContent).toContain("키 충돌 0건");

    fireEvent.click(screen.getByTestId("pro-onboarding-tab-glossary"));
    fireEvent.change(screen.getByTestId("pro-glossary-search-input"), { target: { value: "PSB" } });
    expect(screen.getByTestId("pro-onboarding-panel-glossary").textContent).toContain("대용량 PSB");

    fireEvent.click(screen.getByTestId("pro-onboarding-tab-roundtrip"));
    const checkboxes = screen.getByTestId("pro-onboarding-panel-roundtrip").querySelectorAll('input[type="checkbox"]');
    for (const cb of checkboxes) fireEvent.click(cb);
    expect(screen.getByTestId("roundtrip-progress-badge").textContent).toContain("전달 준비 완료");
  });

  it("StudioQuickStartPanel에 현업 단축키·7단계 공정 접힘 카드가 마운트되고 min-h-11 규격을 지킨다", () => {
    const noop = vi.fn();
    render(
      <StudioQuickStartPanel
        onDismiss={noop}
        onQuickComic={noop}
        onExample={noop}
        onOpenTemplate={noop}
        onOpenCharacter={noop}
        onOpenBackground3d={noop}
        onOpenBubble={noop}
        onSmartShape={noop}
        onStartDraw={noop}
        onBrushKit={noop}
        onCollabFocus={noop}
        onOpenTutorials={noop}
        shortcuts={{}}
      />,
    );

    const guide = document.querySelector('[data-studio-quickstart-pro-guide="true"]');
    expect(guide).toBeTruthy();
    const summary = guide?.querySelector("summary");
    expect(summary?.className).toContain("min-h-11");
  });

  it("pro-keymap 폴더 내 파일은 800줄 이하 · Browser Storage 직접 호출 0건을 준수한다", () => {
    const dir = path.resolve(import.meta.dirname);
    const files = readdirSync(dir).filter((f) => /\.(?:ts|tsx)$/u.test(f));
    for (const file of files) {
      const src = readFileSync(path.join(dir, file), "utf8");
      expect(src.split(/\r?\n/).length, file).toBeLessThanOrEqual(800);
      if (!file.endsWith(".test.tsx")) {
        expect(src, file).not.toMatch(/\blocalStorage\b/u);
        expect(src, file).not.toMatch(/\bsessionStorage\b/u);
        expect(src, file).not.toMatch(/\bindexedDB\b/u);
        expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      }
    }
  });
});
