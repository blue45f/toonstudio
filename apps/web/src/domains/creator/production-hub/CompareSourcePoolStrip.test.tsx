// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CompareSourcePoolStrip } from "./CompareSourcePoolStrip";

afterEach(cleanup);

function fixture() {
  const onAddUrl = vi.fn<(url: string, rights: string, signal: AbortSignal) => Promise<boolean>>();
  const { unmount } = render(
    <CompareSourcePoolStrip
      items={[]}
      paneSourceKeys={[]}
      onTogglePane={vi.fn()}
      onAddFiles={vi.fn()}
      onAddUrl={onAddUrl}
      onRemove={vi.fn()}
      pinMode={false}
      onTogglePinMode={vi.fn()}
    />,
  );
  const url = screen.getByLabelText<HTMLInputElement>("공개 이미지 URL");
  const rights = screen.getByLabelText<HTMLInputElement>("출처 메모");
  const form = url.closest("form")!;
  const enter = (link: string, note: string) => {
    fireEvent.change(url, { target: { value: link } });
    fireEvent.change(rights, { target: { value: note } });
  };
  return { onAddUrl, url, rights, form, enter, unmount };
}

function deferred() {
  let finish: (result: boolean) => void = () => { throw new Error("준비되지 않은 Promise"); };
  const promise = new Promise<boolean>((resolve) => { finish = resolve; });
  return { promise, finish };
}

describe("CompareSourcePoolStrip URL 입력", () => {
  it("형식 오류는 룸에 전달하고 URL·출처를 지우지 않는다", async () => {
    const { onAddUrl, url, rights, form, enter } = fixture();
    onAddUrl.mockResolvedValue(false);
    expect(url.type).toBe("url");
    expect(form.noValidate).toBe(true);
    enter("not a url", "클라이언트 시안");
    await act(async () => { fireEvent.submit(form); });
    expect(onAddUrl).toHaveBeenCalledWith("not a url", "클라이언트 시안", expect.any(AbortSignal));
    expect(url.value).toBe("not a url");
    expect(rights.value).toBe("클라이언트 시안");
  });

  it("비동기 확인 중 중복 제출을 막고 성공 응답 후에만 입력값을 함께 비운다", async () => {
    const { onAddUrl, url, rights, form, enter } = fixture();
    const request = deferred();
    onAddUrl.mockReturnValue(request.promise);
    enter("https://example.com/a.png", "출처 A");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(onAddUrl).toHaveBeenCalledOnce();
    expect(url.value).toBe("https://example.com/a.png");
    expect(rights.value).toBe("출처 A");
    await act(async () => { request.finish(true); });
    expect(url.value).toBe("");
    expect(rights.value).toBe("");
  });

  it("실패 뒤 입력을 유지하고 성공할 때도 새로 적은 URL·메모를 지우지 않는다", async () => {
    const { onAddUrl, url, rights, form, enter } = fixture();
    onAddUrl.mockResolvedValueOnce(false);
    enter("https://example.com/a.png", "출처 A");
    await act(async () => { fireEvent.submit(form); });
    expect(url.value).toBe("https://example.com/a.png");
    expect(rights.value).toBe("출처 A");
    const request = deferred();
    onAddUrl.mockReturnValueOnce(request.promise);
    fireEvent.submit(form);
    enter("https://example.com/b.png", "출처 B");
    await act(async () => { request.finish(true); });
    expect(url.value).toBe("https://example.com/b.png");
    expect(rights.value).toBe("출처 B");
    onAddUrl.mockResolvedValueOnce(true);
    await act(async () => { fireEvent.submit(form); });
    expect(onAddUrl).toHaveBeenLastCalledWith("https://example.com/b.png", "출처 B", expect.any(AbortSignal));
    expect(url.value).toBe("");
    expect(rights.value).toBe("");
  });

  it("화면을 떠나면 로드 중인 URL 확인을 취소한다", async () => {
    const { onAddUrl, form, enter, unmount } = fixture();
    const request = deferred();
    onAddUrl.mockReturnValue(request.promise);
    enter("https://example.com/a.png", "출처 A");
    fireEvent.submit(form);
    const signal = onAddUrl.mock.calls[0]?.[2];
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { request.finish(true); });
  });
});
