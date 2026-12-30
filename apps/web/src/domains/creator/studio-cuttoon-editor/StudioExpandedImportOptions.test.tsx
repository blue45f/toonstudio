// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, StrictMode } from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioExpandedImportOptions, type StudioExpandedImportTargets } from "./StudioExpandedImportOptions";

const artworkButton = () => screen.getByRole("button", { name: /CLIP.*CMC/ });
const brushesButton = () => screen.getByRole("button", { name: /SUT.*SUTG/ });

function editorInputs() {
  const artwork = createRef<HTMLInputElement>();
  const brushes = createRef<HTMLInputElement>();
  const received = vi.fn();
  const host = render(
    <>
      <input hidden type="file" ref={artwork} multiple data-testid="artwork" onChange={(event) => {
        received(Array.from(event.currentTarget.files ?? [], (file) => file.name));
        event.currentTarget.value = "";
      }} />
      <input hidden type="file" ref={brushes} data-testid="brushes" />
    </>,
  );
  const art = host.container.querySelector<HTMLInputElement>('[data-testid="artwork"]');
  const brush = host.container.querySelector<HTMLInputElement>('[data-testid="brushes"]');
  if (!art || !brush) throw new Error("파일 입력을 준비하지 못했어요.");
  const targets = { artwork: { input: artwork, disabled: false }, brushes: { input: brushes, disabled: false } };
  return { art, brush, targets, received, host };
}

function drawer(targets: StudioExpandedImportTargets, onCloseDrawer: () => void) {
  return <StrictMode>{createPortal(
    <StudioExpandedImportOptions targets={targets} onCloseDrawer={onCloseDrawer} />, document.body,
  )}</StrictMode>;
}

function choose(input: HTMLInputElement, ...names: string[]) {
  fireEvent.change(input, { target: { files: names.map((name) => new File([], name)) } });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
});

describe("StudioExpandedImportOptions", () => {
  it("포털에서 원고 선택창을 바로 열고 여러 파일을 기존 입력에 넘길 때만 한 번 닫는다", () => {
    const { art, brush, targets, received } = editorInputs();
    const open = vi.spyOn(art, "click");
    const other = vi.spyOn(brush, "click");
    const close = vi.fn();
    render(drawer(targets, close));
    expect(open).not.toHaveBeenCalled();
    expect(artworkButton().querySelector('image[data-icon-art="import"]')).toBeTruthy();
    expect(brushesButton().querySelector('image[data-icon-art="brush"]')).toBeTruthy();
    fireEvent.click(artworkButton());
    expect(open).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    choose(brush, "외부.sut");
    expect(close).not.toHaveBeenCalled();
    choose(art, "작품.cmc", "1.clip", "2.clip");
    expect(received).toHaveBeenCalledWith(["작품.cmc", "1.clip", "2.clip"]);
    expect(close).toHaveBeenCalledOnce();
    choose(art, "다른.clip");
    expect(close).toHaveBeenCalledOnce();
  });

  it("취소하거나 선택이 비면 기다리던 요청을 잊고 같은 브러시를 다시 고를 수 있다", () => {
    const { brush, targets } = editorInputs();
    const open = vi.spyOn(brush, "click");
    const close = vi.fn();
    render(drawer(targets, close));
    fireEvent.click(brushesButton());
    fireEvent(brush, new Event("cancel"));
    choose(brush, "다른.sut");
    fireEvent.click(brushesButton());
    choose(brush);
    choose(brush, "다른.sut");
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(brushesButton());
    choose(brush, "다른.sut");
    expect(open).toHaveBeenCalledTimes(3);
    expect(close).toHaveBeenCalledOnce();
  });

  it("다른 종류를 다시 누르면 마지막 요청만 처리하고 새로 그려진 서랍의 닫기 함수를 쓴다", () => {
    const { art, brush, targets } = editorInputs();
    const previous = vi.fn();
    const current = vi.fn();
    const view = render(drawer(targets, previous));
    fireEvent.click(artworkButton());
    fireEvent.click(brushesButton());
    view.rerender(drawer({ ...targets }, current));
    choose(art, "이전.clip");
    expect(current).not.toHaveBeenCalled();
    choose(brush, "브러시.sutg");
    expect(previous).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalledOnce();
  });

  it("선택창을 연 뒤 입력 자체가 바뀌거나 잠기면 이전 입력의 변경은 무시한다", () => {
    const { art, brush, targets } = editorInputs();
    const input = { current: art };
    const close = vi.fn();
    render(drawer({ ...targets, artwork: { input, disabled: false } }, close));
    fireEvent.click(artworkButton());
    input.current = brush;
    choose(art, "교체.clip");
    fireEvent.click(brushesButton());
    brush.disabled = true;
    choose(brush, "잠금.sut");
    expect(close).not.toHaveBeenCalled();
  });

  it("기존 입력이 파일 목록을 바로 비워도 캡처 단계에서 선택을 확인한다", () => {
    const { brush, targets } = editorInputs();
    const close = vi.fn();
    brush.addEventListener("change", () => Object.defineProperty(brush, "files", { value: null }));
    vi.spyOn(brush, "click").mockImplementation(() => choose(brush, "붓.sut"));
    render(drawer(targets, close));
    fireEvent.click(brushesButton());
    expect(brush.files).toBeNull();
    expect(close).toHaveBeenCalledOnce();
  });

  it("입력 교체, 비활성화, 닫기 후에 도착한 선택으로 다른 서랍을 닫지 않는다", () => {
    const first = editorInputs();
    const second = editorInputs();
    const close = vi.fn();
    const view = render(drawer(first.targets, close));
    fireEvent.click(artworkButton());
    view.rerender(drawer(second.targets, close));
    choose(first.art, "교체.clip");
    fireEvent.click(artworkButton());
    view.rerender(drawer({ ...second.targets, artwork: { ...second.targets.artwork, disabled: true } }, close));
    expect(artworkButton().hasAttribute("disabled")).toBe(true);
    choose(second.art, "잠금.clip");
    fireEvent.click(brushesButton());
    view.unmount();
    choose(second.brush, "남은.sut");
    expect(close).not.toHaveBeenCalled();
  });

  it("입력이 비활성화되거나 열기 오류가 나면 안내하고 다시 시도할 수 있다", () => {
    const { art, targets, host } = editorInputs();
    const open = vi.spyOn(art, "click").mockImplementationOnce(() => { throw new Error("picker unavailable"); });
    const close = vi.fn();
    render(drawer(targets, close));
    art.disabled = true;
    fireEvent.click(artworkButton());
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBeTruthy();
    art.disabled = false;
    fireEvent.click(artworkButton());
    expect(screen.getByRole("status").textContent).toContain("다시");
    choose(art, "실패.clip");
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(artworkButton());
    choose(art, "재시도.clip");
    expect(close).toHaveBeenCalledOnce();
    host.unmount();
    fireEvent.click(artworkButton());
    expect(screen.getByRole("status").textContent).toBeTruthy();
    expect(close).toHaveBeenCalledOnce();
  });

  it("편집기가 없으면 작동하지 않는 단추 대신 메뉴 위치와 글꼴 예시의 한계를 알린다", () => {
    render(<StudioExpandedImportOptions />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/원고 편집기/)).toBeTruthy();
    expect(screen.getByText(/\.cxs/).textContent).toContain("예시");
  });

  it("영어 화면에서 원본 보관과 브러시 지원 범위, 글꼴 예시를 구분한다", () => {
    useI18n.setState({ lang: "en" });
    const { targets } = editorInputs();
    render(<StudioExpandedImportOptions targets={targets} />);
    expect(artworkButton().textContent).toContain("Choose");
    expect(brushesButton().textContent).toContain("Add");
    expect(screen.getByText(/keep the original/i)).toBeTruthy();
    expect(screen.getByText(/supported brushes/i)).toBeTruthy();
    expect(screen.getByText(/\.cxs/i).textContent).toContain("example");
  });
});
