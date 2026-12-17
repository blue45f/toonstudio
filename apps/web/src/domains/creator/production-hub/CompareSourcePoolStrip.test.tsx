// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CompareSourcePoolStrip } from "./CompareSourcePoolStrip";

afterEach(() => cleanup());

function fixture() {
  const onAddUrl = vi.fn();
  render(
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
  return { onAddUrl };
}

describe("CompareSourcePoolStrip URL 입력", () => {
  it("URL 입력은 url 타입이고 형식이 틀리면 입력값을 지우지 않는다", () => {
    const { onAddUrl } = fixture();
    const url = screen.getByLabelText("공개 이미지 URL") as HTMLInputElement;
    const rights = screen.getByLabelText("출처 메모") as HTMLInputElement;
    expect(url.type).toBe("url");
    // 네이티브 검증이 부모 오류 안내를 가로채지 않아야 한다.
    expect((url.closest("form") as HTMLFormElement).noValidate).toBe(true);
    fireEvent.change(url, { target: { value: "not a url" } });
    fireEvent.change(rights, { target: { value: "클라이언트 시안" } });
    fireEvent.submit(url.closest("form")!);
    expect(onAddUrl).toHaveBeenCalledWith("not a url", "클라이언트 시안");
    expect(url.value).toBe("not a url");
    expect(rights.value).toBe("클라이언트 시안");
  });

  it("올바른 http(s) URL이면 추가 후 입력값을 비운다", () => {
    const { onAddUrl } = fixture();
    const url = screen.getByLabelText("공개 이미지 URL") as HTMLInputElement;
    fireEvent.change(url, { target: { value: "https://example.com/a.png" } });
    fireEvent.submit(url.closest("form")!);
    expect(onAddUrl).toHaveBeenCalledWith("https://example.com/a.png", "");
    expect(url.value).toBe("");
  });
});
