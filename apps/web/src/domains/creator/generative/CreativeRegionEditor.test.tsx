// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreativeImageInput } from "./creative-image-files";
import type { CreativeReference } from "./creative-tools/creative-provider-schema";
import { CreativeRegionEditor } from "./CreativeRegionEditor";

const mocks = vi.hoisted(() => ({
  prepare: vi.fn<(data: string, mask: string, size: CreativeImageInput, signal: AbortSignal) => Promise<object>>(),
  exportPart: vi.fn<(region: object, part: string, signal: AbortSignal) => Promise<string>>(),
  download: vi.fn<(data: string, name: string) => void>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
  translateBilingualPair: (_scope: string, ko: string) => ko,
}));
vi.mock("./creative-region", () => ({ prepareCreativeRegion: mocks.prepare, exportCreativeRegion: mocks.exportPart }));
vi.mock("./creative-image-files", () => ({ downloadCreativeImage: mocks.download }));
vi.mock("./creative-tools/CreativeMaskEditor", () => ({
  CreativeMaskEditor: ({ source, disabled, onMaskChange, allowRectangle }: {
    source: CreativeReference; disabled: boolean; allowRectangle: boolean;
    onMaskChange: (mask: CreativeReference | null) => void;
  }) => <button type="button" disabled={disabled || !allowRectangle}
    onClick={() => onMaskChange({ ...source, role: "mask", dataUrl: "mask" })}>영역 선택 완료</button>,
}));

const source: CreativeImageInput = {
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yCVgAAAAASUVORK5CYII=",
  width: 1, height: 1, name: "원본.png",
};
function Harness({ image = source, disabled = false }: { image?: CreativeImageInput; disabled?: boolean }) {
  const [mask, setMask] = useState<string | null>(null);
  return <CreativeRegionEditor source={image} disabled={disabled} onChange={setMask} value={mask} />;
}
const button = (name: string) => screen.getByRole("button", { name });
function selectRegion() {
  fireEvent.click(button("선택 영역만 편집"));
  fireEvent.click(button("영역 선택 완료"));
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.prepare.mockResolvedValue({ prepared: true });
  mocks.exportPart.mockResolvedValue("result");
});
afterEach(cleanup);

describe("영역 편집 도구", () => {
  it("마스크가 준비된 뒤 원본의 선택 또는 나머지를 투명 PNG로 내려받는다", async () => {
    render(<Harness />);
    expect(screen.queryByRole("group", { name: "투명 PNG 분리" })).toBeNull();
    fireEvent.click(button("선택 영역만 편집"));
    expect(button("선택 부분 PNG").hasAttribute("disabled")).toBe(true);
    expect(button("나머지 PNG").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("영역 선택 완료"));
    fireEvent.click(button("선택 부분 PNG"));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith("result", "원본-selection"));
    expect(mocks.prepare).toHaveBeenCalledWith(source.dataUrl, "mask", source, expect.any(AbortSignal));
    expect(mocks.exportPart).toHaveBeenCalledWith({ prepared: true }, "selection", expect.any(AbortSignal));
    fireEvent.click(button("나머지 PNG"));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith("result", "원본-remainder"));
    expect(mocks.exportPart).toHaveBeenCalledWith({ prepared: true }, "remainder", expect.any(AbortSignal));
    fireEvent.click(button("선택 영역만 편집"));
    expect(button("선택 영역만 편집").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("group", { name: "투명 PNG 분리" })).toBeNull();
  });

  it("잠금 또는 픽셀 한도가 적용된 원본에서는 영역 편집을 열지 않는다", () => {
    const view = render(<Harness disabled />);
    expect(button("선택 영역만 편집").hasAttribute("disabled")).toBe(true);
    view.rerender(<Harness image={{ ...source, width: 3000, height: 3000 }} />);
    expect(button("선택 영역만 편집").hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/288만 픽셀/u)).toBeTruthy();
  });

  it("분리 실패 후에도 선택을 유지하고 다시 시도할 수 있다", async () => {
    mocks.exportPart.mockRejectedValueOnce(new Error("테스트 오류"));
    render(<Harness />); selectRegion();
    fireEvent.click(button("선택 부분 PNG"));
    expect((await screen.findByRole("alert")).textContent).toBe("테스트 오류");
    expect(mocks.download).not.toHaveBeenCalled();
    fireEvent.click(button("선택 부분 PNG"));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("분리 중에는 중복 실행을 차단하고 화면을 떠난 뒤 늦게 끝나도 내려받지 않는다", async () => {
    let finish: (value: string) => void = () => undefined;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    mocks.exportPart.mockReturnValueOnce(pending);
    const view = render(<Harness />); selectRegion();
    fireEvent.click(button("나머지 PNG"));
    await waitFor(() => expect(mocks.exportPart).toHaveBeenCalledTimes(1));
    expect(button("선택 부분 PNG").hasAttribute("disabled")).toBe(true);
    expect(button("영역 선택 완료").hasAttribute("disabled")).toBe(true);
    view.unmount();
    expect(mocks.exportPart.mock.calls[0][2].aborted).toBe(true);
    await act(async () => { finish("result"); await pending; });
    expect(mocks.download).not.toHaveBeenCalled();
  });
});
