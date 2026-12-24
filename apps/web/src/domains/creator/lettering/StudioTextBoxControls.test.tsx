// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { validateStudioCrdtSceneElementPayload } from "../live/studio-crdt-scene-schema";
import { StudioGlyphRatioControls, StudioTextBackgroundControls } from "./StudioTextBoxControls";
import { readStudioTextBoxStyleFromElement, type StudioTextBoxStyle } from "./studio-text-box-style";

const TEXT = { text: "대사", x: 0, y: 0, width: 200, fontSize: 24, fill: "#111111", rotation: 0 };
const BUBBLE = { ...TEXT, height: 100, textFill: "#111111", variant: "speech" };

describe("글자 배경 상자와 가로·세로 비율 조절", () => {
  const lang = useI18n.getState().lang;
  afterEach(() => { cleanup(); useI18n.setState({ lang }); });

  it("패널에서 바꾼 값을 저장 규칙이 모두 받는다", () => {
    const patches: Partial<StudioTextBoxStyle>[] = [];
    const style = readStudioTextBoxStyleFromElement({ textBackgroundEnabled: true });
    const onChange = (patch: Partial<StudioTextBoxStyle>) => patches.push(patch);
    const { container } = render(<>
      <StudioGlyphRatioControls style={style} disabled={false} onChange={onChange} />
      <StudioTextBackgroundControls style={style} disabled={false} onChange={onChange} />
    </>);
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs).toHaveLength(6);
    for (const input of inputs) {
      if (input.type === "checkbox") fireEvent.click(input);
      else fireEvent.change(input, { target: { value: input.type === "color" ? "#123456" : input.max } });
    }
    expect(Object.assign({}, ...patches)).toEqual({
      textHorizontalRatio: 200, textVerticalRatio: 200, textBackgroundEnabled: false, textBackgroundColor: "#123456", textBackgroundAlpha: 1, textBackgroundPaddingPx: 48,
    });
    for (const patch of patches) {
      expect(() => validateStudioCrdtSceneElementPayload({ version: 1, type: "text", props: { ...TEXT, ...patch } })).not.toThrow();
      if ("textHorizontalRatio" in patch || "textVerticalRatio" in patch) {
        expect(() => validateStudioCrdtSceneElementPayload({ version: 1, type: "bubble", props: { ...BUBBLE, ...patch } })).not.toThrow();
      }
    }
  });

  it("다른 도형 안에 흘린 글에서는 모두 막고, 상자를 끄면 상자 조절을 접는다", () => {
    const onChange = vi.fn();
    const style = readStudioTextBoxStyleFromElement({});
    const { container } = render(<>
      <StudioGlyphRatioControls style={style} disabled onChange={onChange} />
      <StudioTextBackgroundControls style={style} disabled onChange={onChange} />
    </>);
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs.map((input) => [input.type, input.disabled])).toEqual([["range", true], ["range", true], ["checkbox", true]]);
  });

  it("영어 화면에는 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const style = readStudioTextBoxStyleFromElement({ textBackgroundEnabled: true });
    const { container } = render(<>
      <StudioGlyphRatioControls style={style} disabled={false} onChange={vi.fn()} />
      <StudioTextBackgroundControls style={style} disabled={false} onChange={vi.fn()} />
    </>);
    expect(screen.getByRole("slider", { name: "Letter width" })).toBeDefined();
    const labels = [...container.querySelectorAll("[aria-label]")].map((node) => node.getAttribute("aria-label"));
    expect([container.textContent, ...labels].join(" ")).not.toMatch(/[가-힣]/u);
  });
});
