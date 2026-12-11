// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IllustrationCaptionControl } from "./IllustrationCaptionControl";

const caption = vi.hoisted(() => vi.fn<typeof import("./illustration-caption").captionIllustration>());
vi.mock("./illustration-caption", () => ({ captionIllustration: caption }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const sourceDataUrl = "data:image/png;base64,c291cmNl";
function props() {
  return {
    disabled: false, getSource: vi.fn(() => sourceDataUrl),
    onCaption: vi.fn(), onBusyChange: vi.fn(),
  };
}
function deferred() {
  let finish: (value: string) => void = () => { throw new Error("fixture not initialized"); };
  const promise = new Promise<string>((resolve) => { finish = resolve; });
  return { promise, finish };
}
beforeEach(() => { vi.resetAllMocks(); caption.mockResolvedValue("붉은 옷을 입고 서 있는 캐릭터"); });
afterEach(cleanup);

describe("이미지 설명 추출의 명시 실행과 수명", () => {
  it("클릭하기 전에는 보내지 않고 완료된 설명을 편집 가능한 지시에 전달한다", async () => {
    const values = props();
    render(<IllustrationCaptionControl {...values} />);
    expect(caption).not.toHaveBeenCalled();
    expect(values.getSource).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "이미지를 설명으로" }));
    await waitFor(() => expect(values.onCaption).toHaveBeenCalledWith("붉은 옷을 입고 서 있는 캐릭터"));
    expect(caption).toHaveBeenCalledWith({ sourceDataUrl, signal: expect.any(AbortSignal) });
    expect(values.getSource).toHaveBeenCalledTimes(1);
    expect(values.onBusyChange).toHaveBeenCalledWith(true);
    expect(values.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("클릭 시점의 선택 영역을 원본 콜백에서 한 번만 캡처한다", async () => {
    const values = props();
    let selected = sourceDataUrl;
    const captureSource = vi.fn(() => selected);
    render(<IllustrationCaptionControl {...values} getSource={captureSource} />);
    expect(captureSource).not.toHaveBeenCalled();
    selected = "data:image/png;base64,bGF0ZXN0";
    fireEvent.click(screen.getByRole("button", { name: "이미지를 설명으로" }));
    await waitFor(() => expect(values.onCaption).toHaveBeenCalledTimes(1));
    expect(captureSource).toHaveBeenCalledTimes(1);
    expect(caption).toHaveBeenCalledWith({ sourceDataUrl: selected, signal: expect.any(AbortSignal) });
  });

  it("중단한 설명의 늦은 응답이 기존 지시를 덮지 않는다", async () => {
    const pending = deferred();
    caption.mockReturnValueOnce(pending.promise);
    const values = props();
    render(<IllustrationCaptionControl {...values} />);
    fireEvent.click(screen.getByRole("button", { name: "이미지를 설명으로" }));
    await waitFor(() => expect(caption).toHaveBeenCalledTimes(1));
    const signal = caption.mock.calls[0]?.[0].signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    fireEvent.click(screen.getByRole("button", { name: "설명 취소" }));
    await act(async () => pending.finish("도착이 늦은 설명"));
    expect(signal?.aborted).toBe(true);
    expect(values.onCaption).not.toHaveBeenCalled();
    expect(values.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("도구나 문서가 해제되면 요청을 중단한다", async () => {
    const pending = deferred();
    caption.mockReturnValueOnce(pending.promise);
    const values = props();
    const view = render(<IllustrationCaptionControl {...values} />);
    fireEvent.click(screen.getByRole("button", { name: "이미지를 설명으로" }));
    await waitFor(() => expect(caption).toHaveBeenCalledTimes(1));
    const signal = caption.mock.calls[0]?.[0].signal;
    view.unmount();
    await act(async () => pending.finish("오래된 원고 설명"));
    expect(signal?.aborted).toBe(true);
    expect(values.onCaption).not.toHaveBeenCalled();
    expect(values.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("로그인 조건으로 비활성화되면 원본을 읽거나 이미지 요청을 보내지 않는다", () => {
    const values = props();
    render(<IllustrationCaptionControl {...values} disabled />);
    const button = screen.getByRole("button", { name: "이미지를 설명으로" });
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(values.getSource).not.toHaveBeenCalled();
    expect(caption).not.toHaveBeenCalled();
    // 로그인 이유 표시는 현재 소유자인 작화 패널의 workflow 회귀에서 검증한다.
  });
});
