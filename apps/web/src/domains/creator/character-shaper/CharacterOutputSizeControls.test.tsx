// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findToneViolations } from "@/shared/language";

import { DEFAULT_CHARACTER_OUTPUT_FRAMING } from "./character-shaper-framing";
import { readCharacterViewportPixels } from "./character-output-size";
import { CharacterOutputSizeControls } from "./CharacterOutputSizeControls";

import type { CharacterExportEdge } from "./character-shaper-export";
import type { CharacterOutputFraming, CharacterOutputPixels } from "./character-shaper-framing";

afterEach(() => {
  cleanup();
  changes.mockClear();
});

interface HarnessProps {
  readonly initial?: CharacterOutputFraming;
  readonly viewport?: CharacterOutputPixels | null;
  readonly cut?: CharacterOutputPixels | null;
  readonly standalone?: boolean;
}

/** 도크가 바꾼 마지막 출력 구도. */
const changes = vi.fn<(value: CharacterOutputFraming) => void>();
const currentFraming = (): CharacterOutputFraming | undefined => changes.mock.lastCall?.[0];

/** 도크처럼 출력 구도와 긴 변 설정을 상태로 들고 있는 시험용 틀. */
function Harness({ initial = DEFAULT_CHARACTER_OUTPUT_FRAMING, viewport = null, cut = null, standalone = false }: HarnessProps) {
  const [framing, setFraming] = useState(initial);
  const [edge, setEdge] = useState<CharacterExportEdge>(2048);
  return (
    <CharacterOutputSizeControls
      framing={framing}
      onFramingChange={standalone ? undefined : (next) => {
        changes(next);
        setFraming(next);
      }}
      exportEdge={edge}
      onExportEdgeChange={setEdge}
      disabled={false}
      readViewportPixels={() => viewport}
      linkedCutPixels={cut}
    />
  );
}
const widthInput = () => screen.getByLabelText<HTMLInputElement>("가로");
const heightInput = () => screen.getByLabelText<HTMLInputElement>("세로");

describe("출력 크기 설정", () => {
  it("긴 변 기준은 기존 해상도 선택을 그대로 쓴다", () => {
    render(<Harness />);
    const longEdge = screen.getByRole("button", { name: "긴 변" });
    expect(screen.getByRole("group", { name: "출력 크기 정하는 방법" })).toBeTruthy();
    expect(longEdge.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "정확한 픽셀" }).getAttribute("aria-pressed")).toBe("false");
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "파일 내보내기 해상도" });
    expect(select.value).toBe("2048");
    fireEvent.change(select, { target: { value: "4096" } });
    expect(select.value).toBe("4096");
    expect(document.querySelector("[data-character-export-size-help]")?.textContent).toBe("화면 비율 유지 · PSD 최대 2048 px");
    expect(document.querySelector("[data-character-output-size]")?.getAttribute("data-character-output-size")).toBe("long-edge");
  });

  it("정확한 픽셀은 지금 긴 변 기준 크기에서 시작하고, 비율 잠금으로 다른 쪽이 따라 바뀐다", () => {
    render(<Harness viewport={{ width: 1600, height: 900 }} />);
    fireEvent.click(screen.getByRole("button", { name: "정확한 픽셀" }));
    expect(screen.getByRole("button", { name: "정확한 픽셀" }).getAttribute("aria-pressed")).toBe("true");
    expect(widthInput().value).toBe("2048");
    expect(heightInput().value).toBe("1152");
    expect(currentFraming()).toMatchObject({ aspect: "cinema", pixels: { width: 2048, height: 1152 } });
    expect(screen.getByRole("status").textContent).toBe("2048×1152px PNG·PSD 모두 이 크기 그대로 저장해요.");

    const lock = screen.getByRole("button", { name: "가로세로 비율 고정" });
    expect(lock.getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(widthInput(), { target: { value: "1024" } });
    fireEvent.blur(widthInput());
    expect(heightInput().value).toBe("576");

    fireEvent.click(lock);
    expect(lock.getAttribute("aria-pressed")).toBe("false");
    fireEvent.change(heightInput(), { target: { value: "1000" } });
    fireEvent.keyDown(heightInput(), { key: "Enter" });
    expect(widthInput().value).toBe("1024");
    expect(currentFraming()?.pixels).toEqual({ width: 1024, height: 1000 });

    // 비울 수 없고, 1보다 작은 값은 받지 않는다.
    fireEvent.change(widthInput(), { target: { value: "" } });
    fireEvent.blur(widthInput());
    expect(widthInput().value).toBe("1024");
    fireEvent.change(widthInput(), { target: { value: "0" } });
    fireEvent.blur(widthInput());
    expect(widthInput().value).toBe("1024");
  });

  it("PSD 한도를 넘는 크기는 몰래 줄이지 않고 이유를 보여 준다", () => {
    render(<Harness initial={{ ...DEFAULT_CHARACTER_OUTPUT_FRAMING, aspect: "cinema", pixels: { width: 4096, height: 2304 } }} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe(
      "4096×2304px PNG는 이 크기 그대로 저장해요. PSD는 긴 변이 2048px 이하여야 해서 이 크기로는 내보내지 않아요. 크기를 줄이거나 PNG로 저장해 주세요.",
    );
    expect(status.getAttribute("data-character-output-size-issue")).toBe("psd-edge");
    expect(status.className).toContain("text-bad");
    expect(widthInput().getAttribute("aria-invalid")).toBe("true");
    expect(widthInput().getAttribute("aria-describedby")).toBe(status.id);
    // 크기는 그대로다.
    expect(currentFraming()).toBeUndefined();

    fireEvent.change(widthInput(), { target: { value: "5000" } });
    fireEvent.blur(widthInput());
    expect(heightInput().value).toBe("2813");
    expect(status.getAttribute("data-character-output-size-issue")).toBe("png-edge");
    expect(status.textContent).toContain("PNG는 한 변이 4096px 이하여야 해요. 크기를 줄여 주세요.");
    expect(status.textContent).toContain("PSD는 긴 변이 2048px 이하여야 해서");
    expect(findToneViolations(status.textContent ?? "", "polite")).toEqual([]);

    fireEvent.change(widthInput(), { target: { value: "1920" } });
    fireEvent.blur(widthInput());
    expect(status.getAttribute("data-character-output-size-issue")).toBeNull();
    expect(status.className).not.toContain("text-bad");
    expect(widthInput().getAttribute("aria-invalid")).toBeNull();
  });

  it("「현재 뷰포트 크기」와 「연결된 컷 크기」로 크기를 맞춘다", () => {
    const pixels = { width: 1024, height: 1024 };
    const view = render(<Harness initial={{ ...DEFAULT_CHARACTER_OUTPUT_FRAMING, pixels }} viewport={{ width: 1280, height: 720 }} />);
    const cutButton = screen.getByRole("button", { name: "연결된 컷 크기" });
    expect(cutButton).toHaveProperty("disabled", true);
    expect(cutButton.title).toBe("원고 컷에서 연 캐릭터일 때 쓸 수 있어요.");

    fireEvent.click(screen.getByRole("button", { name: "현재 뷰포트 크기" }));
    expect([widthInput().value, heightInput().value]).toEqual(["1280", "720"]);
    expect(currentFraming()?.aspect).toBe("cinema");

    view.rerender(<Harness initial={{ ...DEFAULT_CHARACTER_OUTPUT_FRAMING, pixels }} viewport={null} cut={{ width: 1200, height: 1700 }} />);
    expect(cutButton).toHaveProperty("disabled", false);
    expect(cutButton.title).toBe("원고 컷 이미지와 같은 크기로 맞춰요. 1200×1700px");
    fireEvent.click(cutButton);
    expect([widthInput().value, heightInput().value]).toEqual(["1200", "1700"]);
    expect(screen.getByRole("status").textContent).toBe("1200×1700px PNG·PSD 모두 이 크기 그대로 저장해요.");

    // 컷 크기를 고른 뒤 잠금 비율은 그 크기를 따른다.
    fireEvent.change(widthInput(), { target: { value: "600" } });
    fireEvent.blur(widthInput());
    expect(heightInput().value).toBe("850");

    // 뷰포트가 아직 없으면 크기를 바꾸지 않고 알린다.
    fireEvent.click(screen.getByRole("button", { name: "현재 뷰포트 크기" }));
    expect(widthInput().value).toBe("600");
    expect(screen.getByRole("status").textContent).toContain("3D 화면이 아직 준비되지 않아 뷰포트 크기를 쓰지 않았어요.");
  });

  it("긴 변으로 돌아가면 픽셀을 지우고 크기와 맞는 비율 프리셋을 남긴다", () => {
    render(<Harness initial={{ ...DEFAULT_CHARACTER_OUTPUT_FRAMING, pixels: { width: 1080, height: 1920 } }} />);
    fireEvent.click(screen.getByRole("button", { name: "긴 변" }));
    const framing = currentFraming();
    expect(framing).toBeDefined();
    expect(framing && "pixels" in framing).toBe(false);
    expect(framing?.aspect).toBe("webtoon");
    expect(screen.getByRole("combobox", { name: "파일 내보내기 해상도" })).toBeTruthy();
    expect(document.querySelector("[data-character-export-size-help]")?.textContent).toBe("가이드 안쪽을 잘라 저장 · PSD 최대 2048 px");
  });

  it("출력 구도를 바꿀 수 없는 단독 도크는 긴 변 선택만 보여 준다", () => {
    render(<Harness standalone initial={{ ...DEFAULT_CHARACTER_OUTPUT_FRAMING, pixels: { width: 1000, height: 1000 } }} />);
    expect(screen.queryByRole("group", { name: "출력 크기 정하는 방법" })).toBeNull();
    expect(screen.getByText("파일 긴 변")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "파일 내보내기 해상도" })).toBeTruthy();
    expect(screen.queryByLabelText("가로")).toBeNull();
  });
});

describe("뷰포트 픽셀 읽기", () => {
  it("렌더러가 맞춘 그리기 버퍼가 있으면 그 픽셀을, 아니면 CSS 크기 × 기기 픽셀 비율을 쓴다", () => {
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450, width: 800, height: 450, toJSON: () => ({}),
    });
    canvas.width = 1600;
    canvas.height = 900;
    expect(readCharacterViewportPixels(canvas)).toEqual({ width: 1600, height: 900 });
    // 기본 크기(300×150)처럼 아직 렌더러가 맞추지 않은 버퍼는 믿지 않는다.
    canvas.width = 300;
    canvas.height = 150;
    expect(readCharacterViewportPixels(canvas)).toEqual({ width: Math.round(800 * window.devicePixelRatio), height: Math.round(450 * window.devicePixelRatio) });
    expect(readCharacterViewportPixels(document.createElement("div"))).toBeNull();
  });
});
