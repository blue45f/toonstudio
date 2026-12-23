// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { loadStudioI18nNamespaces } from "../localization/studio-i18n-priority-loader";
import { StudioMultiDeviceGuidePage } from "../multi-device-peripherals/StudioMultiDeviceGuidePage";
import { DEFAULT_STUDIO_DEVICE_INPUT, readStudioDeviceInput, STUDIO_DEVICE_INPUT_STORAGE_KEY } from "./studio-device-input-settings";
import { StudioDeviceInputPanel } from "./StudioDeviceInputPanel";

vi.mock("../localization/studio-i18n-priority-loader", () => ({ loadStudioI18nNamespaces: vi.fn(() => Promise.resolve()) }));

const tap = (code: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: code, code, bubbles: true, cancelable: true, ...init });
  act(() => { document.body.dispatchEvent(event); });
  act(() => { document.body.dispatchEvent(new KeyboardEvent("keyup", { key: code, code, bubbles: true })); });
  return event;
};
const row = (input: string) => document.querySelector<HTMLElement>(`[data-device-input="${input}"]`);
const heard = () => screen.getByRole("status").textContent;

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: "ko" }));
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "requestMIDIAccess");
  Reflect.deleteProperty(navigator, "getGamepads");
});

describe("보조 기기 연결", () => {
  it("밟은 페달과 그 페달이 할 일을 보여 주고, 바꾼 일은 저장한다", () => {
    render(<StudioDeviceInputPanel />);
    expect(heard()).toContain("기기의 단추를 눌러 보세요");
    tap("F13");
    expect(heard()).toBe("F13 키 → 누르는 동안 지우개");
    fireEvent.change(within(row("key:F13")!).getByRole("combobox"), { target: { value: "tool-lasso" } });
    expect(heard()).toBe("F13 키 → 올가미 선택");
    expect(readStudioDeviceInput().buttons["key:F13"]).toBe("tool-lasso");
  });

  it("처음 보는 단추는 바로 할 일을 고르게 하고, 고르면 목록에 넣는다", () => {
    render(<StudioDeviceInputPanel />);
    tap("F20");
    expect(heard()).toBe("F20 키 → 할 일을 골라 주세요");
    expect(row("key:F20")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "F20 키 · 할 일" }), { target: { value: "redo" } });
    expect(row("key:F20")).not.toBeNull();
    fireEvent.click(within(row("key:F20")!).getByRole("button", { name: "F20 키 · 지우기" }));
    expect(row("key:F20")).toBeNull();
    expect(readStudioDeviceInput().buttons).toEqual(DEFAULT_STUDIO_DEVICE_INPUT.buttons);
  });

  it("보통 키는 «다른 키 잇기»를 켰을 때만 받고, 편집기가 쓰는 키는 바꾸라고 알린다", () => {
    render(<StudioDeviceInputPanel />);
    const learn = screen.getByRole("button", { name: "다른 키 잇기" });
    expect(tap("KeyB", { key: "b" }).defaultPrevented).toBe(false);
    fireEvent.click(learn);
    tap("KeyB", { key: "b" });
    expect(heard()).toContain("B 키 · 편집기가 이미 쓰는 키예요");
    expect(tap("Tab").defaultPrevented).toBe(false);
    tap("F9");
    expect(heard()).toBe("F9 키 → 할 일을 골라 주세요");
    expect(learn.getAttribute("aria-pressed")).toBe("false");
  });

  it("작가가 단축키 설정에서 쓰는 키도 겹치지 않게 막는다", () => {
    localStorage.setItem("toonstudio-studio-app-settings:v1", JSON.stringify({ shortcuts: { "tool-pen": "F9" } }));
    render(<StudioDeviceInputPanel />);
    fireEvent.click(screen.getByRole("button", { name: "다른 키 잇기" }));
    tap("F9");
    expect(heard()).toContain("편집기가 이미 쓰는 키예요");
  });

  it("처음 설정으로 돌린 뒤 바꾸기 전으로 되돌릴 수 있다", () => {
    render(<StudioDeviceInputPanel />);
    fireEvent.change(within(row("pad:0")!).getByRole("combobox"), { target: { value: "" } });
    const before = readStudioDeviceInput();
    expect(before.buttons["pad:0"]).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "처음 설정으로" }));
    expect(readStudioDeviceInput()).toEqual(DEFAULT_STUDIO_DEVICE_INPUT);
    fireEvent.click(screen.getByRole("button", { name: "바꾸기 전으로" }));
    expect(readStudioDeviceInput()).toEqual(before);
  });

  it("저장이 막힌 브라우저에서는 편집기에 적용되지 않는다고 알린다", () => {
    render(<StudioDeviceInputPanel />);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    fireEvent.change(within(row("stick:left")!).getByRole("combobox"), { target: { value: "zoom" } });
    expect(screen.getByRole("alert").textContent).toContain("편집기에는 적용되지 않아요");
  });

  it("다른 탭에서 바꾼 설정을 따른다", () => {
    render(<StudioDeviceInputPanel />);
    localStorage.setItem(STUDIO_DEVICE_INPUT_STORAGE_KEY, JSON.stringify({ buttons: { "key:F16": "undo" }, turns: {} }));
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: STUDIO_DEVICE_INPUT_STORAGE_KEY })); });
    expect([...document.querySelectorAll("[data-device-input]")].map((item) => item.getAttribute("data-device-input"))).toEqual(["key:F16"]);
  });

  it("연결된 게임패드의 이름과 누른 단추를 보여 준다", async () => {
    const buttons = Array.from({ length: 17 }, (_, index) => ({ pressed: index === 0, touched: false, value: 0 }));
    const pad = { index: 0, id: "Test Pad (STANDARD GAMEPAD)", connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons };
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
    render(<StudioDeviceInputPanel />);
    await waitFor(() => expect(heard()).toBe("아래 단추 (A · ✕) → 실행취소"));
    expect(screen.getByText("Test Pad")).toBeTruthy();
    expect(row("pad:0")!.className).toContain("border-accent");
  });

  it("MIDI를 허용하지 않으면 어디서 허용하는지 알리고, 허용하면 기기 이름을 보여 준다", async () => {
    const input = Object.assign(new EventTarget(), { name: "Test Knobs", state: "connected" });
    const access = Object.assign(new EventTarget(), { inputs: new Map([["1", input]]) });
    const request = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValue(access);
    Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: request });
    render(<StudioDeviceInputPanel />);
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "MIDI 기기 허용" }));
    expect(await screen.findByText(/사이트 권한에서 MIDI를 허용해 주세요/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "MIDI 기기 허용" }));
    expect(await screen.findByText("Test Knobs")).toBeTruthy();
    act(() => {
      input.dispatchEvent(Object.assign(new Event("midimessage"), { data: new Uint8Array([0xb0, 7, 10]) }));
      input.dispatchEvent(Object.assign(new Event("midimessage"), { data: new Uint8Array([0xb0, 7, 12]) }));
    });
    expect(heard()).toBe("MIDI 노브 7 → 할 일을 골라 주세요");
    fireEvent.change(screen.getByRole("combobox", { name: "MIDI 노브 7 · 할 일" }), { target: { value: "opacity" } });
    expect(readStudioDeviceInput().turns["cc:7"]).toBe("opacity");
  });

  it("영어 화면에 한국어가 남지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const { container } = render(<StudioDeviceInputPanel />);
    expect(loadStudioI18nNamespaces).toHaveBeenCalledWith(["settings"], expect.objectContaining({ locale: "en" }));
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    expect([...container.querySelectorAll("[aria-label], optgroup")].map((item) => item.getAttribute("aria-label") ?? item.getAttribute("label") ?? "").join(" ")).not.toMatch(/[가-힣]/u);
  });
});

describe("기기 안내 페이지", () => {
  it("연결되지 않는 기기를 연결된다고 하지 않는다", () => {
    render(<MemoryRouter><StudioMultiDeviceGuidePage /></MemoryRouter>);
    const text = document.body.textContent ?? "";
    expect(text).toContain("휴대폰, 스마트워치, 전자잉크 태블릿으로는 다른 기기에서 열어 둔 편집기를 조작할 수 없어요");
    expect(text).not.toMatch(/QR|크라운|입력 지연|터미널/u);
    expect(document.querySelector("[data-devices-not-connected]")?.textContent).not.toContain("페어링");
    expect(screen.getByText("로컬 GPU 브리지 상태 확인")).toBeTruthy();
  });
});
