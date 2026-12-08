// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DirectionCameraLab } from "./DirectionCameraLab";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("카메라·구도 연출 실습", () => {
  it("샷 선택과 방향키 탐색이 실제 크롭과 설명을 함께 바꾼다", () => {
    render(<DirectionCameraLab mode="shots" />);
    const startingBox = screen.getByRole("img").getAttribute("viewBox");
    const face = screen.getByRole("button", { name: "얼굴", exact: true });
    fireEvent.click(face);
    expect(screen.getByRole("img").getAttribute("viewBox")).not.toBe(startingBox);
    expect(face.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(face, { key: "ArrowRight" });
    const eyes = screen.getByRole("button", { name: "눈", exact: true });
    expect(eyes.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(eyes);
    expect(screen.getByRole("img").getAttribute("viewBox")).toBe("287 167 66 41.25");
    fireEvent.keyDown(eyes, { key: "Home" });
    expect(screen.getByRole("button", { name: "원경", exact: true }).getAttribute("aria-pressed")).toBe("true");
  });

  it("앵글과 눈높이·비스듬한 투시를 서로 독립적으로 비교한다", () => {
    const { container } = render(<DirectionCameraLab mode="angles" />);
    fireEvent.click(screen.getByRole("button", { name: "수직으로 위에서" }));
    expect(container.querySelector("[data-camera-angle]")?.getAttribute("data-camera-angle")).toBe("bird");
    fireEvent.change(screen.getByRole("slider", { name: /눈높이/u }), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "비스듬히 35°" }));
    expect(container.querySelector("[data-horizon]")?.getAttribute("data-horizon")).toBe("90");
    expect(container.querySelector("[data-perspective]")?.getAttribute("data-perspective")).toBe("oblique");
    expect(container.querySelector("[data-camera-angle]")?.getAttribute("data-camera-angle")).toBe("bird");
    fireEvent.click(screen.getByRole("button", { name: "다른 위치에서 비교" }));
    expect(screen.getByRole("button", { name: "다른 위치에서 비교" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("머리 위 여백을 바꾸고 기준값으로 되돌린다", () => {
    render(<DirectionCameraLab mode="framing" />);
    fireEvent.change(screen.getByRole("slider", { name: /머리 위 여백/u }), { target: { value: "88" } });
    expect(screen.getByRole("img").getAttribute("data-headroom")).toBe("88");
    expect(screen.getByText(/인물 위 공간이 넓어졌어요/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "삼분할선" }));
    expect(screen.getByRole("button", { name: "삼분할선" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "기준으로 복귀" }));
    expect(screen.getByRole("img").getAttribute("data-headroom")).toBe("25");
  });

  it("카메라 프리셋·키보드·드래그가 축 반전과 실제 화면 순서에 연결된다", () => {
    vi.stubGlobal("PointerEvent", MouseEvent);
    const { container } = render(<DirectionCameraLab mode="space" />);
    expect(container.querySelector("[data-screen-order]")?.getAttribute("data-screen-order")).toBe("same");
    const presets = screen.getByRole("group", { name: "카메라 위치 프리셋" });
    fireEvent.click(within(presets).getByRole("button", { name: "반대편" }));
    expect(container.querySelector("[data-screen-order]")?.getAttribute("data-screen-order")).toBe("opposite");
    const orbit = screen.getByRole<HTMLDivElement>("slider", { name: "카메라 위치를 드래그하거나 방향키로 이동" });
    fireEvent.keyDown(orbit, { key: "Home" });
    expect(orbit.getAttribute("aria-valuenow")).toBe("0");
    expect(container.querySelector("[data-screen-order]")?.getAttribute("data-screen-order")).toBe("aligned");
    fireEvent.keyDown(orbit, { key: "ArrowLeft" });
    expect(orbit.getAttribute("aria-valuenow")).toBe("355");
    vi.spyOn(orbit, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 440, 300));
    fireEvent.pointerDown(orbit, { clientX: 220, clientY: 38, buttons: 1 });
    fireEvent.pointerUp(orbit);
    expect(orbit.getAttribute("aria-valuenow")).toBe("90");
    expect(container.querySelector("[data-screen-order]")?.getAttribute("data-screen-order")).toBe("opposite");
    expect(document.activeElement).toBe(orbit);
  });

  it("카메라 움직임은 조작한 위치와 장면을 표시하며 자동 재생하지 않는다", () => {
    render(<DirectionCameraLab mode="space" />);
    const current = () => screen.getByRole("img", { name: /^움직이는 카메라의 화면/u }).getAttribute("viewBox");
    const starting = current();
    fireEvent.click(screen.getByRole("button", { name: "마지막 보기" }));
    expect(current()).not.toBe(starting);
    fireEvent.click(screen.getByRole("button", { name: "줌 인 · 가까이" }));
    expect(screen.getByRole<HTMLInputElement>("slider", { name: /카메라 재생 위치/u }).value).toBe("0");
    const zoomStart = current();
    fireEvent.change(screen.getByRole("slider", { name: /카메라 재생 위치/u }), { target: { value: "50" } });
    expect(current()).not.toBe(zoomStart);
    fireEvent.click(screen.getByRole("button", { name: "정원", exact: true }));
    expect(screen.getByRole("button", { name: "정원", exact: true }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "일시정지" })).toBeNull();
  });

  it("실습이 숨겨지면 재생을 멈추고 예약 프레임을 해제한다", () => {
    const cancel = vi.fn();
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("requestAnimationFrame", () => 42);
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const result = render(<DirectionCameraLab mode="space" active />);
    fireEvent.click(screen.getByRole("button", { name: "움직임 재생" }));
    expect(screen.getByRole("button", { name: "일시정지" })).toBeTruthy();
    result.rerender(<DirectionCameraLab mode="space" active={false} />);
    expect(screen.queryByRole("button", { name: "일시정지" })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "움직임 재생" }).disabled).toBe(true);
    expect(cancel).toHaveBeenCalledWith(42);
    result.rerender(<DirectionCameraLab mode="space" active />);
    expect(screen.queryByRole("button", { name: "일시정지" })).toBeNull();
  });

  it("동작 줄이기 설정에서도 단계·슬라이더로 모든 위치를 확인한다", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const request = vi.fn();
    vi.stubGlobal("requestAnimationFrame", request);
    render(<DirectionCameraLab mode="space" />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "움직임 재생" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "마지막 보기" }));
    expect(screen.getByRole<HTMLInputElement>("slider", { name: /카메라 재생 위치/u }).value).toBe("100");
    expect(request).not.toHaveBeenCalled();
  });
});
