// @vitest-environment jsdom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CUSTOM_VOICE_CONSENT_POLICY, type CustomVoice } from "@toonstudio/contracts/custom-voice";
import { CustomVoiceConversionControl } from "./CustomVoiceConversionControl";

const mocks = vi.hoisted(() => ({ convert: vi.fn(), owner: "owner" as string | null, revision: 1, listeners: new Set<() => void>() }));
// 초기 로케일 경계는 CreatorMediaLocaleBoundary.test.tsx에서 실제 컴포넌트로 검증한다.
vi.mock("../localization/CreatorMediaLocaleBoundary", () => ({ CreatorMediaLocaleBoundary: ({ children }: { readonly children: import("react").ReactNode }) => children }));
vi.mock("@/shared/lib/i18n", () => ({ useT: () => (key: string) => key }));
vi.mock("./custom-voice-client", () => ({ customVoiceClient: { convert: mocks.convert } }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => mocks.owner, getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners }));
const voice: CustomVoice = { id: "bf5800ad-d15b-4dc1-b17a-cccd74931321", name: "등록 음성", provider: "elevenlabs", state: "ready",
  consentPolicy: CUSTOM_VOICE_CONSENT_POLICY, consentAtIso: "2026-12-10T00:00:00.000Z", revokedAtIso: null, createdAtIso: "2026-12-10T00:00:00.000Z", updatedAtIso: "2026-12-10T00:00:00.000Z" };
function file(): File {
  const bytes = new Uint8Array(44 + 48000); const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => Array.from(value).forEach((char, i) => { bytes[at + i] = char.charCodeAt(0); });
  text(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); text(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true); view.setUint32(28, 48000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, 48000, true);
  const value = new File([bytes], "recording.wav", { type: "audio/wav" }); Object.defineProperty(value, "arrayBuffer", { value: async () => bytes.buffer.slice(0) }); return value;
}
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
function consentAndStart() {
  fireEvent.change(screen.getByLabelText("creatorMedia.voiceConversion.source"), { target: { files: [file()] } });
  fireEvent.click(screen.getByRole("checkbox", { name: "creatorMedia.voiceConversion.consent" }));
  fireEvent.click(screen.getByRole("button", { name: "creatorMedia.voiceConversion.convert" }));
}
const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL"); const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
beforeEach(() => {
  vi.clearAllMocks(); mocks.convert.mockReset(); mocks.owner = "owner"; mocks.revision = 1; mocks.listeners.clear();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:converted-wave") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup();
  if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate); else Reflect.deleteProperty(URL, "createObjectURL");
  if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke); else Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("사용자가 동의한 등록 음성 오디오 변환", () => {
  it("동의한 파일만 요청하고 검증된 응답 Blob으로 듣기·다운로드를 제공한다", async () => {
    const blob = new Blob(["validated-client-boundary"], { type: "audio/wav" }); mocks.convert.mockResolvedValue({ blob });
    const view = render(createElement(CustomVoiceConversionControl, { voice, disabled: false }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.voiceConversion.convert" })); expect(mocks.convert).not.toHaveBeenCalled();
    consentAndStart(); await screen.findByRole("link", { name: "creatorMedia.voiceConversion.download" });
    expect(mocks.convert).toHaveBeenCalledWith(voice.id, expect.objectContaining({ expectedOwnerId: "owner", consent: {
      ownOrAuthorizedSource: true, allowVoiceConversion: true, allowProviderProcessing: true,
    } }), expect.stringMatching(/^custom-voice-convert-/u), expect.any(AbortSignal));
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob); expect(screen.getByRole("link").getAttribute("href")).toBe("blob:converted-wave");
    view.unmount(); expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:converted-wave");
  });
  it("성공한 WAV는 다른 음성 작업과 중복 클릭 중에도 유지하고 동의 철회 때 폐기한다", async () => {
    mocks.convert.mockResolvedValue({ blob: new Blob(["converted"], { type: "audio/wav" }) });
    const view = render(createElement(CustomVoiceConversionControl, { voice, disabled: false }));
    consentAndStart();
    const link = await screen.findByRole("link", { name: "creatorMedia.voiceConversion.download" });
    for (const disabled of [true, false]) {
      view.rerender(createElement(CustomVoiceConversionControl, { voice, disabled }));
      const button = screen.getByRole("button", { name: "creatorMedia.voiceConversion.convert" });
      expect(button.hasAttribute("disabled")).toBe(true);
      fireEvent.click(button);
      expect(screen.getByRole("link")).toBe(link);
      expect(link.getAttribute("href")).toBe("blob:converted-wave");
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
      expect(mocks.convert).toHaveBeenCalledTimes(1);
    }
    fireEvent.click(screen.getByRole("checkbox", { name: "creatorMedia.voiceConversion.consent" }));
    expect(screen.queryByRole("link")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:converted-wave");
  });
  it("동일 입력의 명시적 재시도는 동일 요청 키를 유지하고 자동 재시도하지 않는다", async () => {
    mocks.convert.mockRejectedValueOnce(new Error("unknown outcome")).mockResolvedValueOnce({ blob: new Blob(["validated-client-boundary"]) });
    render(createElement(CustomVoiceConversionControl, { voice, disabled: false })); consentAndStart(); await screen.findByRole("alert");
    expect(mocks.convert).toHaveBeenCalledTimes(1); const key = mocks.convert.mock.calls[0]?.[2];
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.voiceConversion.convert" }));
    await waitFor(() => expect(mocks.convert).toHaveBeenCalledTimes(2)); expect(mocks.convert.mock.calls[1]?.[2]).toBe(key);
  });
  it.each(["cancel", "revoke", "auth", "unmount"] as const)("%s 후 늦게 받은 응답의 오디오 URL을 만들지 않는다", async (change) => {
    const pending = deferred<{ blob: Blob }>(); mocks.convert.mockReturnValue(pending.promise);
    const view = render(createElement(CustomVoiceConversionControl, { voice, disabled: false })); consentAndStart();
    await waitFor(() => expect(mocks.convert).toHaveBeenCalledTimes(1)); const signal: AbortSignal | undefined = mocks.convert.mock.calls[0]?.[3];
    if (change === "cancel") fireEvent.click(screen.getByRole("button", { name: "creatorMedia.voiceConversion.cancel" }));
    else if (change === "revoke") view.rerender(createElement(CustomVoiceConversionControl, { voice: { ...voice, revokedAtIso: "2026-12-10T00:00:01.000Z", state: "delete-pending" }, disabled: false }));
    else if (change === "auth") act(() => { mocks.owner = "other"; mocks.revision += 1; for (const listener of [...mocks.listeners]) listener(); });
    else view.unmount();
    expect(signal?.aborted).toBe(true); await act(async () => { pending.resolve({ blob: new Blob(["late"]) }); await pending.promise; });
    expect(URL.createObjectURL).not.toHaveBeenCalled(); expect(screen.queryByRole("link")).toBeNull();
  });
});
