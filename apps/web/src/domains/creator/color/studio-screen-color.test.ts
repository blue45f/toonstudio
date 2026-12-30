// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { pickStudioScreenColor, supportsStudioScreenColor } from "./studio-screen-color";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const open = vi.fn<({ signal }: { signal: AbortSignal }) => Promise<{ sRGBHex: string }>>();
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("EyeDropper", class { open = open; });
  return { open, controller: new AbortController() };
}

it("보안 환경과 브라우저 지원을 모두 확인하고, 사용자 동작이 없으면 열지 않는다", async () => {
  const { open, controller } = setup();
  vi.stubGlobal("isSecureContext", false);
  expect(supportsStudioScreenColor()).toBe(false);
  await pickStudioScreenColor(controller.signal);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", { userActivation: { isActive: false } });
  await pickStudioScreenColor(controller.signal);
  vi.stubGlobal("EyeDropper", undefined);
  expect(supportsStudioScreenColor()).toBe(false);
  expect(open).not.toHaveBeenCalled();
});

it("클릭한 시점에 바로 열고 여섯 자리 sRGB만 색상 편집기 형식으로 돌려준다", async () => {
  const { open, controller } = setup();
  open.mockResolvedValue({ sRGBHex: "#A0b1Cc" });
  const result = pickStudioScreenColor(controller.signal);
  expect(open).toHaveBeenCalledExactlyOnceWith({ signal: controller.signal });
  await expect(result).resolves.toEqual({ status: "picked", color: "#a0b1cc" });
});

it.each(["#abc", "#00ff3399", "aabbcc", "invalid", ""])("잘못된 응답 %s에 임의의 색을 반환하지 않는다", async (sRGBHex) => {
  const { open, controller } = setup();
  open.mockResolvedValue({ sRGBHex });
  await expect(pickStudioScreenColor(controller.signal)).resolves.toEqual({ status: "failed" });
});

it("사용자 취소, 중복 요청, 브라우저 예외를 구분해 처리한다", async () => {
  const { open, controller } = setup();
  open.mockRejectedValueOnce(new DOMException("", "AbortError"))
    .mockRejectedValueOnce(new DOMException("", "InvalidStateError"))
    .mockImplementationOnce(() => { throw new Error("blocked"); });
  await expect(pickStudioScreenColor(controller.signal)).resolves.toEqual({ status: "cancelled" });
  await expect(pickStudioScreenColor(controller.signal)).resolves.toEqual({ status: "failed" });
  await expect(pickStudioScreenColor(controller.signal)).resolves.toEqual({ status: "failed" });
});

it("취소 신호를 무시한 늦은 응답을 버리고, 이미 취소했다면 새로 열지 않는다", async () => {
  const { open, controller } = setup();
  open.mockResolvedValue({ sRGBHex: "#123456" });
  const pending = pickStudioScreenColor(controller.signal);
  controller.abort();
  await expect(pending).resolves.toEqual({ status: "cancelled" });
  await expect(pickStudioScreenColor(controller.signal)).resolves.toEqual({ status: "cancelled" });
  expect(open).toHaveBeenCalledOnce();
});
