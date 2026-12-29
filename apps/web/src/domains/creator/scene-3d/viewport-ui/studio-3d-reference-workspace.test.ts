import { readFileSync } from "node:fs";
import { wcagContrast } from "culori";
import { describe, expect, it } from "vitest";
import { getSpectrumDomainPigment } from "../../../../shared/lib/spectrum-editorial-tokens";

const css = readFileSync(new URL("./studio-3d-reference-workspace.css", import.meta.url), "utf8");
function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`필수 스타일 누락: ${selector}`);
  return css.slice(start, css.indexOf("}", start));
}
function color(source: string, token: string): string {
  const match = new RegExp(`${token}:\\s*(#[0-9a-f]{6});`, "u").exec(source);
  if (!match) throw new Error(`색상 토큰 누락: ${token}`);
  return match[1]!;
}
function luminance(hex: string): number {
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const channel = Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  }, 0);
}
function contrast(a: string, b: string): number {
  const values = [luminance(a), luminance(b)].sort((left, right) => right - left);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

describe("3D 작업면의 잠금 상태 가독성", () => {
  it.each(["[data-studio-3d-reference=\"tooncraft\"]", ":root[data-theme=\"light\"] [data-studio-3d-reference=\"tooncraft\"]"])("%s 설명과 입력값이 AA 대비를 유지한다", (selector) => {
    const palette = block(selector);
    expect(contrast(color(palette, "--color-fg-3"), color(palette, "--color-card"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color(palette, "--color-fg-2"), color(palette, "--color-panel"))).toBeGreaterThanOrEqual(4.5);
  });
  it("잠금 여부를 바꾸지 않고 설명과 비활성 입력값의 이중 투명도만 제거한다", () => {
    expect(block('[data-studio-3d-reference="tooncraft"] [data-character-slot-card] > span:last-child')).toContain("opacity: 1;");
    const disabled = block(':root[data-design-theme] [data-studio-3d-reference="tooncraft"] :is([data-character-range], [data-character-color]) input:disabled');
    expect(disabled).toContain("opacity: 1;");
    expect(disabled).toContain("color: var(--color-fg-2);");
    expect(disabled).not.toContain("pointer-events");
  });
});

/** `a` 위에 `b`를 `alpha`만큼 덮은 색. */
function over(a: string, b: string, alpha: number): string {
  const channel = (hex: string, index: number) => Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
  return `#${[0, 1, 2].map((index) => Math.round(channel(a, index) * (1 - alpha) + channel(b, index) * alpha).toString(16).padStart(2, "0")).join("")}`;
}

describe("고급 편집 포즈 탭의 빈 목록 안내", () => {
  const LIGHT = ':root[data-theme="light"] [data-studio-3d-reference="tooncraft"]';
  it.each([
    ["저장한 포즈", "StudioVrmPoseLibrarySection", "vrmPoseLibrary.emptySaved"],
    ["공유 포즈", "StudioVrmPoserPanelBodyB", "vrmB.sharedEmpty"],
    ["포즈 검색", "StudioVrmPoseLibrarySection", "vrmPoseLibrary.emptySearch"],
  ])("%s 안내는 밝은 화면과 어두운 화면에서 모두 AA 대비를 유지한다", (_list, file, key) => {
    const source = readFileSync(new URL(`../../vrm/${file}.tsx`, import.meta.url), "utf8");
    const hint = source.slice(source.lastIndexOf("<p className=", source.indexOf(key)));
    const alpha = (utility: string) => {
      const found = new RegExp(`${utility}(?:/(\\d+))?[\\s"]`, "u").exec(hint.slice(0, hint.indexOf(">")));
      if (!found) throw new Error(`${key}에 ${utility}가 없다`);
      return Number(found[1] ?? 100) / 100;
    };
    for (const selector of ['[data-studio-3d-reference="tooncraft"]', LIGHT]) {
      const palette = block(selector);
      for (const surface of ["--color-canvas", "--color-panel", "--color-card", "--color-raised"]) {
        const background = over(color(palette, surface), color(palette, "--color-card"), alpha("bg-card"));
        const ink = over(background, color(palette, "--color-fg-3"), alpha("text-fg-3"));
        expect(contrast(ink, background), `${selector} ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

it("밝은 캐릭터 뷰포트의 상태 배지가 일반·강조 글자 모두 AA 대비를 유지한다", () => {
  const light = ':root[data-theme="light"] [data-studio-3d-reference="tooncraft"]';
  const pill = block(`${light}[data-character-shaper="true"] [data-character-hud-status="true"] [data-studio-hud-pill="true"]`);
  const standardColors = /@media \(forced-colors: none\) \{[\s\S]*?\n\}/u.exec(css)?.[0];
  expect(standardColors).toContain(pill);
  expect(pill).toContain("background: var(--color-panel);");
  const palette = block(light);
  const panel = color(palette, "--color-panel");
  for (const ink of [color(palette, "--color-fg-2"), getSpectrumDomainPigment("character").paper.ink]) {
    expect(wcagContrast(ink, panel)).toBeGreaterThanOrEqual(4.5);
  }
});

it("3D 참조 작업면과 캐릭터 셰이퍼에 도메인 조작 색을 연결하고 고대비 색을 유지한다", () => {
  const reference = ':root[data-theme] [data-studio-3d-reference="tooncraft"]';
  const shaper = ':root[data-theme] [data-studio-3d-reference="tooncraft"][data-character-shaper="true"]';
  const lightReference = ':root[data-theme="light"] [data-studio-3d-reference="tooncraft"]';
  expect(css).toContain(`@media (forced-colors: none) {\n  ${reference} {`);
  expect(css.indexOf(reference)).toBeGreaterThan(css.indexOf(lightReference));
  for (const [selector, pigment] of [[reference, "3d"], [shaper, "character"]] as const) {
    const palette = block(selector);
    expect(palette).toContain(`--color-accent: var(--spectrum-pigment-${pigment});`);
    expect(palette).toContain(`--color-accent-soft: var(--spectrum-pigment-${pigment}-soft);`);
    expect(palette).toContain(`--color-on-accent: var(--spectrum-pigment-${pigment}-on);`);
  }
  const contrastSelector = ':root[data-theme][data-design-theme="contrast"] [data-studio-3d-reference="tooncraft"]';
  const contrastPalette = block(contrastSelector);
  expect(css.indexOf(contrastSelector)).toBeGreaterThan(css.indexOf(shaper));
  expect(contrastPalette).toContain("--color-accent: var(--ui-palette-accent);");
  expect(contrastPalette).toContain("--color-on-accent: var(--ui-palette-on-accent);");
  expect(css).toContain("--color-on-accent: HighlightText;");
});

it("강제 색상에서 캐릭터 저장·삽입과 선택한 카메라 버튼이 시스템 선택 색상을 짝으로 사용한다", () => {
  const buttons = block('[data-studio-3d-reference] :is([data-character-primary-save], [data-character-dock-action="insert"], [data-character-shaper-camera-pill-bar] [role="group"] button[aria-pressed="true"]):enabled');
  const forcedColors = /@media \(forced-colors: active\) \{[\s\S]*?\n\}/u.exec(css)?.[0];
  expect(forcedColors).toContain(buttons);
  expect(buttons).toContain("forced-color-adjust: none;");
  expect(buttons).toContain("background: Highlight;");
  expect(buttons).toContain("color: HighlightText;");
});

it("포인터 종류와 관계없이 캐릭터 작업실의 탭과 셰이더 선택에 44px 조작면을 둔다", () => {
  const selector = [
    ".character-library__collections button",
    ".character-subslot-tabs button",
    ".character-performance-strip__tabs button",
    ".character-performance-strip__filters button",
    ".character-shader-options :is(button, a[download])",
  ].join(",\n");
  const targets = block(selector);
  expect(targets).toContain("min-width: 44px;");
  expect(targets).toContain("min-height: 44px;");
  // 기본 규칙이어야 마우스와 터치에서 같은 크기로 선택할 수 있다.
  const prefix = css.slice(0, css.indexOf(selector));
  expect(prefix.split("{").length).toBe(prefix.split("}").length);
});

it("작은 캐릭터 라이브러리는 전체 내용을 한 번에 스크롤하고 검색 입력 높이를 확보한다", () => {
  const compact = '[data-character-shaper-layout]:not([data-character-shaper-layout="desktop"])';
  expect(block(`${compact} .character-library`)).toContain("height: auto;");
  expect(block(`${compact} .character-library__scroll`)).toContain("flex: none;");
  expect(block(`${compact} .character-library__scroll`)).toContain("overflow: visible;");
  expect(block(".character-library__search input")).toContain("height: 44px;");
});

it("3D 작업면은 앱의 종이·잉크 색을 이어 쓰고 장면 도구의 강조색은 구분한다", () => {
  const palette = block(':root[data-theme]:where([data-design-theme]:not([data-design-theme="contrast"])) [data-studio-3d-reference="tooncraft"]');
  for (const name of ["canvas", "panel", "card", "raised", "fg", "fg-2", "fg-3", "line", "line-strong"]) {
    expect(palette).toContain(`--color-${name}: var(--ui-palette-${name});`);
  }
  expect(palette).not.toContain("--color-accent:");
});
