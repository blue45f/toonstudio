// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioNormalCelControls } from "./StudioNormalCelControls";
import { StudioNormalLightingControls } from "./StudioNormalLightingControls";
import { createNormalLightingCelPreset, createNormalLightingCelSettings } from "./studio-normal-cel-settings";
import { DEFAULT_NORMAL_LIGHTING } from "./studio-normal-lighting";

import type { NormalLightingSettings } from "@toonstudio/contracts/studio-normal-lighting";

import { useI18n } from "@/shared/lib/i18n";

function input(name: string): HTMLInputElement {
  const element = screen.getByLabelText(name);
  if (!(element instanceof HTMLInputElement)) throw new Error("입력 컨트롤이 아닙니다.");
  return element;
}
function Harness({ initial, changed, full = false }: {
  initial: NormalLightingSettings; changed: (next: NormalLightingSettings) => void; full?: boolean;
}) {
  const [settings, setSettings] = useState(initial);
  const onChange = (next: NormalLightingSettings) => { changed(next); setSettings(next); };
  return full ? <StudioNormalLightingControls settings={settings} onChange={onChange} />
    : <StudioNormalCelControls settings={settings} onChange={onChange} />;
}
beforeEach(() => { useI18n.setState({ lang: "ko" }); });
afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); });

describe("선택형 셀 명암 컨트롤", () => {
  it("기존 문서를 열기만 해서는 셀 설정이나 광원을 추가하지 않는다", () => {
    const changed = vi.fn();
    render(<StudioNormalCelControls settings={DEFAULT_NORMAL_LIGHTING} onChange={changed} />);
    expect(input("셀 명암 사용").checked).toBe(false);
    expect(screen.queryByText("셀 명암 세부 조절")).toBeNull();
    expect(changed).not.toHaveBeenCalled(); expect(DEFAULT_NORMAL_LIGHTING.cel).toBeUndefined();
  });
  it("스타일을 켰다 꺼도 같은 광원과 사용자 톤 값을 유지한다", () => {
    const changed = vi.fn<(next: NormalLightingSettings) => void>();
    render(<Harness initial={DEFAULT_NORMAL_LIGHTING} changed={changed} />);
    fireEvent.click(input("셀 명암 사용"));
    fireEvent.click(screen.getByText("셀 명암 세부 조절"));
    fireEvent.change(input("명암 곡선"), { target: { value: "1.8" } });
    fireEvent.click(input("셀 명암 사용"));
    const last = changed.mock.calls.at(-1)?.[0];
    expect(last?.cel).toMatchObject({ enabled: false, gamma: 1.8 });
    expect(last?.lights).toBe(DEFAULT_NORMAL_LIGHTING.lights);
    expect(last?.ambient).toBe(DEFAULT_NORMAL_LIGHTING.ambient);
    fireEvent.click(input("셀 명암 사용"));
    expect(input("명암 곡선").valueAsNumber).toBe(1.8);
  });
  it("별도 방향 프리셋은 전체 광원과 톤을 한 번의 변경으로 보내고 Y 방향을 유지한다", () => {
    const initial: NormalLightingSettings = { ...DEFAULT_NORMAL_LIGHTING, convention: "directx", cel: createNormalLightingCelSettings(true) };
    const original = structuredClone(initial), changed = vi.fn<(next: NormalLightingSettings) => void>();
    render(<Harness initial={initial} changed={changed} />);
    fireEvent.click(screen.getByRole("button", { name: /^셀 명암 · 왼쪽 아래$/u }));
    expect(changed).toHaveBeenCalledTimes(1);
    const next = changed.mock.calls[0]?.[0];
    expect(next).toEqual(createNormalLightingCelPreset(initial, 5));
    expect(next?.lights).toHaveLength(1); expect(next?.lights[0]?.kind).toBe("point");
    expect(next?.convention).toBe("directx"); expect(next?.cel?.enabled).toBe(true);
    expect(initial).toEqual(original);
  });
  it("기존 방향 버튼은 계속 선택 광원의 방향만 바꾸고 셀 설정을 보존한다", () => {
    const initial = { ...DEFAULT_NORMAL_LIGHTING, cel: { ...createNormalLightingCelSettings(true), gamma: 1.6 } };
    const changed = vi.fn<(next: NormalLightingSettings) => void>();
    render(<Harness initial={initial} changed={changed} full />);
    fireEvent.click(screen.getByRole("button", { name: /^오른쪽$/u }));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls[0]?.[0]).toEqual({ ...initial, lights: initial.lights.map(light => ({ ...light, azimuth: 90, elevation: 45 })) });
  });
  it("경계 순서를 지키고 작은 점 정리는 정수 이웃 수를 보낸다", () => {
    const changed = vi.fn<(next: NormalLightingSettings) => void>();
    render(<Harness initial={{ ...DEFAULT_NORMAL_LIGHTING, cel: createNormalLightingCelSettings(true) }} changed={changed} />);
    fireEvent.click(screen.getByText("셀 명암 세부 조절"));
    const shadow = input("그림자 경계"), highlight = input("빛 경계");
    expect(Number(shadow.max)).toBeLessThan(highlight.valueAsNumber);
    fireEvent.change(shadow, { target: { value: shadow.max } });
    const next = changed.mock.calls.at(-1)?.[0].cel;
    if (!next) throw new Error("셀 명암 설정이 없습니다.");
    expect(next.shadowThreshold).toBeLessThan(next.highlightThreshold);
    expect(Number(input("빛 경계").min)).toBeGreaterThan(next.shadowThreshold);
    fireEvent.change(input("작은 점 정리 (이웃 수)"), { target: { value: "5" } });
    expect(changed.mock.calls.at(-1)?.[0].cel?.cleanup).toBe(5);
  });
  it("정본 영어 언어 설정으로 이름·설명을 표시한다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioNormalCelControls settings={{ ...DEFAULT_NORMAL_LIGHTING, cel: createNormalLightingCelSettings(true) }} onChange={() => undefined} />);
    expect(input("Use cel shading").checked).toBe(true);
    expect(screen.getByRole("button", { name: /^Cel shading · Top$/u })).toBeTruthy();
    expect(screen.getByText("Cel shading adjustments")).toBeTruthy();
    expect(screen.queryByText("셀 명암 사용")).toBeNull();
  });
  it("상위 조명 패널의 비활성 상태를 새 입력과 프리셋에도 유지한다", () => {
    render(<fieldset disabled><StudioNormalCelControls settings={{ ...DEFAULT_NORMAL_LIGHTING, cel: createNormalLightingCelSettings(true) }} onChange={() => undefined} /></fieldset>);
    expect(input("셀 명암 사용").matches(":disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /^셀 명암 · 위$/u }).matches(":disabled")).toBe(true);
  });
});
