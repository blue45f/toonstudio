// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getStudioImageFillToolRequestSnapshot,
  requestStudioImageFillToolOpen,
  takeStudioImageFillToolRequest,
  type StudioImageFillTool,
} from "./studio-image-fill-tools-open-request";
import { useStudioImageFillToolFocus } from "./useStudioImageFillToolFocus";

import { StudioLineCleanupPanel } from "../StudioLineCleanupPanel";

function Card({ tool }: { readonly tool: StudioImageFillTool }) {
  const ref = useStudioImageFillToolFocus<HTMLDivElement>(tool);
  return (
    <div ref={ref} data-testid={`card-${tool}`}>
      <button type="button" disabled>
        막힌 단추
      </button>
      <button type="button">{`${tool} 실행`}</button>
    </div>
  );
}

const scrollIntoView = vi.fn();

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    callback(0);
    return 0;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  takeStudioImageFillToolRequest("line-cleanup");
  takeStudioImageFillToolRequest("auto-color");
  takeStudioImageFillToolRequest("reference-palette");
});

describe("useStudioImageFillToolFocus", () => {
  it("자기 도구 요청만 꺼내 스크롤하고 첫 실행 단추에 초점을 주며, 다른 도구 요청은 남긴다", () => {
    render(<Card tool="line-cleanup" />);
    act(() => {
      requestStudioImageFillToolOpen("auto-color");
    });
    expect(getStudioImageFillToolRequestSnapshot()?.tool).toBe("auto-color");
    expect(scrollIntoView).not.toHaveBeenCalled();

    act(() => {
      requestStudioImageFillToolOpen("line-cleanup");
    });
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "line-cleanup 실행" }));
  });

  it("요청 뒤에 마운트돼도(지연 로드) 대기 요청을 꺼내 스크롤·초점을 준다", () => {
    requestStudioImageFillToolOpen("auto-color");
    render(<Card tool="auto-color" />);
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "auto-color 실행" }));
  });

  it("참조 팔레트의 열기 콜백을 호출하고 지정한 업로드 단추를 우선한다", () => {
    const onOpen = vi.fn();
    function PaletteCard() {
      const ref = useStudioImageFillToolFocus<HTMLDivElement>("reference-palette", onOpen);
      return <div ref={ref}><fieldset disabled><button type="button" data-studio-fill-tool-focus>사용 중</button></fieldset><button type="button">접기</button><button type="button" data-studio-fill-tool-focus>참조 이미지 선택</button></div>;
    }
    requestStudioImageFillToolOpen("reference-palette");
    render(<PaletteCard />);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "참조 이미지 선택" }));
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
  });

  it("선화 정리 패널은 요청을 받으면 실행 단추에 초점을 준다", () => {
    requestStudioImageFillToolOpen("line-cleanup");
    render(<StudioLineCleanupPanel src="data:image/png;base64,AAAA" onResult={() => undefined} />);
    expect(document.querySelector('[data-studio-line-cleanup-panel="true"]')).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "선화 정리" }));
  });
});
