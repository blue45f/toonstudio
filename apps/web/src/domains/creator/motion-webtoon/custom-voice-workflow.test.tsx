// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CUSTOM_VOICE_CONSENT_POLICY, type CustomVoice, type CustomVoiceList } from "@toonstudio/contracts/custom-voice";
import { useI18n } from "@/shared/lib/i18n";
import { customVoiceClient } from "./custom-voice-client";
import { useCustomVoiceLibrary } from "./use-custom-voice-library";
import { MotionCustomVoiceLibrary } from "./MotionCustomVoiceLibrary";

vi.mock("./custom-voice-client", () => ({ customVoiceClient: { list: vi.fn(), create: vi.fn(), refresh: vi.fn(), remove: vi.fn() } }));
const now = "2026-12-09T00:00:00.000Z";
function voice(name: string): CustomVoice { return { id: crypto.randomUUID(), name, provider: "elevenlabs", state: "ready", consentPolicy: CUSTOM_VOICE_CONSENT_POLICY, consentAtIso: now, revokedAtIso: null, createdAtIso: now, updatedAtIso: now }; }
const list = (voices: CustomVoice[] = []): CustomVoiceList => ({ voices, configured: true, paidProvider: true, walletBilling: false });
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => { vi.resetAllMocks(); useI18n.setState({ lang: "ko" }); vi.mocked(customVoiceClient.list).mockResolvedValue(list()); });
afterEach(() => cleanup());

describe("실제 복제 음성 컨트롤의 계정 수명", () => {
  it("이전 계정의 늦은 목록과 등록 결과를 현재 계정에 표시하지 않는다", async () => {
    const loadA = deferred<CustomVoiceList>(); const createA = deferred<CustomVoice>();
    vi.mocked(customVoiceClient.list).mockReturnValueOnce(loadA.promise).mockResolvedValueOnce(list([voice("B 음성")]));
    const view = renderHook(({ owner }) => useCustomVoiceLibrary(owner), { initialProps: { owner: "A" } });
    view.rerender({ owner: "B" }); await waitFor(() => expect(view.result.current.kind).toBe("ready"));
    await act(async () => loadA.resolve(list([voice("A 음성")])));
    expect(view.result.current.voices.map((item) => item.name)).toEqual(["B 음성"]);
    vi.mocked(customVoiceClient.create).mockReturnValueOnce(createA.promise);
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => { pending = view.result.current.create({ requestId: crypto.randomUUID(), name: "B 생성", sampleBase64: "fixture", consent: { policy: CUSTOM_VOICE_CONSENT_POLICY, ownVoice: true, allowSynthesis: true, allowProviderProcessing: true } }); });
    expect(vi.mocked(customVoiceClient.create).mock.calls[0]?.[0].expectedOwnerId).toBe("B");
    view.rerender({ owner: "C" }); await waitFor(() => expect(view.result.current.kind).toBe("ready"));
    await act(async () => { createA.resolve(voice("B 늦은 생성")); await pending; });
    expect(view.result.current.voices).toEqual([]);
  });
  it("등록 결과가 모호하면 자동 재등록하지 않고 목록 조회만 제공한다", async () => {
    vi.mocked(customVoiceClient.create).mockRejectedValue(new Error("network uncertain"));
    const view = renderHook(() => useCustomVoiceLibrary("owner")); await waitFor(() => expect(view.result.current.kind).toBe("ready"));
    await act(async () => { await view.result.current.create({ requestId: crypto.randomUUID(), name: "등록", sampleBase64: "fixture", consent: { policy: CUSTOM_VOICE_CONSENT_POLICY, ownVoice: true, allowSynthesis: true, allowProviderProcessing: true } }); });
    expect(view.result.current.failedAction).toBe(true); expect(customVoiceClient.create).toHaveBeenCalledTimes(1);
    act(() => view.result.current.reload()); await waitFor(() => expect(customVoiceClient.list).toHaveBeenCalledTimes(2));
    expect(customVoiceClient.create).toHaveBeenCalledTimes(1);
  });
  it("동의 전에는 등록 버튼을 비활성화하고 파일 읽기 중 화면을 떠나면 등록하지 않는다", async () => {
    const fileRead = deferred<ArrayBuffer>(); const create = vi.fn(async () => true);
    const library = { kind: "ready" as const, configured: true, voices: [], busy: false, failedAction: false, reload: vi.fn(), create, refresh: vi.fn(), remove: vi.fn() };
    const view = render(<MotionCustomVoiceLibrary library={library} signedIn onRevoke={vi.fn()} />);
    fireEvent.click(screen.getByText("내 목소리 등록·삭제 (ElevenLabs)"));
    fireEvent.change(screen.getByLabelText("음성 이름"), { target: { value: "본인 음성" } });
    const file = new File([new Uint8Array(60)], "sample.wav", { type: "audio/wav" });
    Object.defineProperty(file, "arrayBuffer", { value: () => fileRead.promise });
    fireEvent.change(screen.getByLabelText("내 목소리 WAV 녹음"), { target: { files: [file] } });
    const button = screen.getByRole("button", { name: "동의하고 내 목소리 등록 · 유료 요청" });
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("checkbox")); expect(button.hasAttribute("disabled")).toBe(false);
    fireEvent.click(button); view.unmount();
    await act(async () => fileRead.resolve(new ArrayBuffer(60)));
    expect(create).not.toHaveBeenCalled();
  });
});
