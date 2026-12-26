// @vitest-environment jsdom
/**
 * 눈 하이라이트 구역(G10) UI: 이름표 · 스위치 · 눌림 상태, 커밋 값(함께 · 따로 · 대칭), 잠금과 지원하지 않는 모델 안내.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HEAD_A, createSyntheticInkHead } from "../surface-ink/character-ink-head.test-fixture";
import { DEFAULT_CHARACTER_EYE_HIGHLIGHT, type CharacterEyeHighlightLookV3 } from "../../contracts/character-document/character-eye-highlight";

import { CharacterEyeHighlightSection } from "./CharacterEyeHighlightSection";
import { useI18n } from "@/shared/lib/i18n-core";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

const head = createSyntheticInkHead(HEAD_A);

function setup(look: CharacterEyeHighlightLookV3 | undefined, options: { readonly locked?: boolean; readonly vrm?: unknown } = {}) {
  const commitEyeHighlight = vi.fn((_look: CharacterEyeHighlightLookV3, _label: string) => ({ ok: true, reason: null }));
  const binding = { snapshot: look ? { eyeHighlight: look } : {}, commitEyeHighlight } as unknown as CharacterShaperBinding;
  const h = { vrm: options.vrm === undefined ? head.vrm : options.vrm } as StudioVrmPoserHost;
  render(<CharacterEyeHighlightSection h={h} binding={binding} locked={options.locked ?? false} />);
  fireEvent.click(screen.getByText(useI18n.getState().lang === "en" ? "Eye highlights" : "눈 하이라이트"));
  const last = () => commitEyeHighlight.mock.calls.at(-1);
  return { commitEyeHighlight, last };
}

describe("눈 하이라이트 구역", () => {
  it("처음에는 꺼져 있고, 켜면 기본값을 기록 이름과 함께 확정한다", () => {
    const { commitEyeHighlight, last } = setup(undefined);
    const toggle = screen.getByRole("switch", { name: /하이라이트 그리기/u });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("group", { name: "위치 기준" })).toBeTruthy();
    expect((within(screen.getByRole("group", { name: "위치 기준" })).getAllByRole("button")[0] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(toggle);
    expect(commitEyeHighlight).toHaveBeenCalledTimes(1);
    expect(last()).toEqual([DEFAULT_CHARACTER_EYE_HIGHLIGHT, "눈 하이라이트: 켜기"]);
  });

  it("위치 기준 · 모양을 고르면 두 눈에 함께 쓴다", () => {
    const { last } = setup(DEFAULT_CHARACTER_EYE_HIGHLIGHT);
    const modes = within(screen.getByRole("group", { name: "위치 기준" })).getAllByRole("button").map((button) => button.textContent);
    expect(modes).toEqual(["눈에 고정", "화면 기준", "조명 기준", "공간 기준"]);
    fireEvent.click(screen.getByRole("button", { name: /조명 기준/u }));
    expect(last()?.[0].mode).toBe("light");
    const shapes = screen.getByRole("group", { name: "하이라이트 모양" });
    expect(within(shapes).getAllByRole("button")).toHaveLength(5);
    expect(within(shapes).getByRole("button", { name: /클래식 원형/u }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(shapes).getByRole("button", { name: /하트 글린트/u }));
    expect(last()?.[0].right.shape).toBe("heart-glint");
    expect(last()?.[0].left.shape).toBe("heart-glint");
    expect(last()?.[1]).toBe("눈 하이라이트: 모양");
  });

  it("좌우 대칭을 켜면 왼눈을 오른눈의 대칭으로 둔다", () => {
    const { last } = setup({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT, right: { ...DEFAULT_CHARACTER_EYE_HIGHLIGHT.right, offsetX: -0.4 } });
    fireEvent.click(screen.getByRole("switch", { name: /왼눈 좌우 대칭/u }));
    expect(last()?.[0].mirror).toBe(true);
    expect(last()?.[0].left).toMatchObject({ offsetX: 0.4, flip: true });
  });

  it("따로 편집하면 고른 눈만 바꾼다", () => {
    const { last } = setup({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT, linked: false });
    const sides = screen.getByRole("group", { name: "편집할 눈" });
    fireEvent.click(within(sides).getByRole("button", { name: /왼눈/u }));
    fireEvent.click(within(screen.getByRole("group", { name: "하이라이트 모양" })).getByRole("button", { name: /샤프 슬릿/u }));
    expect(last()?.[0].left.shape).toBe("sharp-slit");
    expect(last()?.[0].right.shape).toBe("classic-round");
  });

  it("localizes highlight shapes, controls and operation names in English", () => {
    useI18n.getState().setLang("en");
    const { last } = setup({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT, linked: false });
    const panel = screen.getByTestId("shaper-eyeball-highlight-controls");
    expect(panel.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("switch", { name: /Draw highlights/ })).toBeTruthy();
    const modes = screen.getByRole("group", { name: "Position reference" });
    expect(within(modes).getByRole("button", { name: "Light reference" })).toBeTruthy();
    const shapes = screen.getByRole("group", { name: "Highlight shape" });
    const heart = within(shapes).getByRole("button", { name: "Heart glint" });
    expect(heart.getAttribute("title")).not.toMatch(/[가-힣]/u);
    fireEvent.click(heart);
    expect(last()?.[0].right.shape).toBe("heart-glint");
    expect(last()?.[1]).toBe("Eye highlights: Shape");
    expect(screen.getByRole("slider", { name: "Size" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Size value input" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /increase size/i })).toBeTruthy();
  });

  it("잠겨 있으면 모든 조작이 비활성이고, 눈 메시가 없는 모델은 이유를 보여 준다", () => {
    setup(DEFAULT_CHARACTER_EYE_HIGHLIGHT, { locked: true });
    expect((screen.getByRole("switch", { name: /하이라이트 그리기/u }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    setup(undefined, { vrm: { scene: new THREE.Group() } });
    expect(screen.getByText(/눈 흰자 · 홍채 재질을 이름으로 찾지 못해/u)).toBeTruthy();
    expect((screen.getByRole("switch", { name: /하이라이트 그리기/u }) as HTMLButtonElement).disabled).toBe(true);
  });
});
