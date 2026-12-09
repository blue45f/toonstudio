// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { Blob as BinaryBlob } from "node:buffer";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMotionCloudDialogue } from "./use-motion-cloud-dialogue";
import { MotionWebtoonExportPanel } from "./MotionWebtoonExportPanel";
import { motionDialogueDeviceRepository as repository, withMotionDialogueLock, type MotionStoredDialogue, type MotionDialogueWaveResult } from "./motion-dialogue-device-store";
import { renderMotionCloudDialogue } from "./motion-dialogue-cloud-renderer";
import { exportMotionEpisode } from "./motion-webtoon-export";
import type { MotionEpisode } from "./motion-webtoon-model";
import { encodeMonoPcm16Wave } from "../promo/promo-cloud-voice";
import { decodeMotionDialogueWave } from "./motion-dialogue-wave";
import { motionDialogueRecoveryStore as recoveries } from "./motion-dialogue-recovery";
import { MotionDialogueError } from "./motion-dialogue-cloud-model";
import { MotionCloudDialogueControls } from "./MotionCloudDialogueControls";

const auth = vi.hoisted(() => ({ owner: "voice-owner" }));
const customLibrary = vi.hoisted(() => ({ configured: false, voices: [] as import("@toonstudio/contracts/custom-voice").CustomVoice[] }));
vi.mock("./use-custom-voice-library", () => ({ useCustomVoiceLibrary: () => ({ kind: "ready", ...customLibrary, busy: false, failedAction: false, reload: vi.fn(), create: vi.fn(), refresh: vi.fn(), remove: vi.fn() }) }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: () => ({ ready: true, data: auth.owner ? { user: { id: auth.owner } } : null }) }));
vi.mock("./motion-dialogue-device-store", () => ({
  motionDialogueDeviceRepository: { loadSettings: vi.fn(), saveSettings: vi.fn(), load: vi.fn(), save: vi.fn() },
  withMotionDialogueLock: vi.fn(async (_key: string, run: () => Promise<unknown>) => run()),
}));
vi.mock("./motion-dialogue-cloud-renderer", () => ({ renderMotionCloudDialogue: vi.fn() }));
vi.mock("./motion-webtoon-export", async (original) => ({ ...(await original<typeof import("./motion-webtoon-export")>()), exportMotionEpisode: vi.fn() }));

function episode(id = "voice-episode", text = "원문 대사"): MotionEpisode {
  return { id, titleKo: "대사", titleEn: "Dialogue", characters: [{ id: "speaker", nameKo: "화자", nameEn: "Speaker", presetId: "narrator" }],
    cuts: [{ id: "cut", imageUrl: "/original.png", altKo: "그림", altEn: "Image", direction: { cameraMove: "zoom-in", durationSeconds: 4, intensity: 0.4 },
      transitionIn: "fade", bgm: { sceneMood: "daily", crossfadeSeconds: 0.2 },
      dialogues: [{ id: "line", characterId: "speaker", text, startOffsetSeconds: 0 }] }] };
}
function audio(fingerprint: string): MotionStoredDialogue {
  const samples = Float32Array.of(0, 0.5, 0);
  return { fingerprint, blob: encodeMonoPcm16Wave(samples, 24000), pcm: { samples, sampleRate: 24000 }, generatedClipCount: 1, overrunClipIds: [] };
}
function deferred<T>() { let resolve: (value: T) => void = () => {}; const promise = new Promise<T>((done) => { resolve = done; }); return { resolve, promise }; }
const stored = new Map<string, MotionDialogueWaveResult>();
beforeEach(() => {
  vi.resetAllMocks(); auth.owner = "voice-owner"; stored.clear();
  customLibrary.configured = false; customLibrary.voices = [];
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Blob", BinaryBlob);
  URL.createObjectURL = vi.fn(() => "blob:audio"); URL.revokeObjectURL = vi.fn();
  vi.mocked(repository.loadSettings).mockResolvedValue({});
  vi.mocked(repository.saveSettings).mockResolvedValue(undefined);
  vi.mocked(withMotionDialogueLock).mockImplementation(async (_key, run) => run());
  vi.mocked(repository.load).mockImplementation(async (scope, fingerprint) => {
    const result = stored.get(JSON.stringify([scope, fingerprint]));
    return result ? { ...result, pcm: decodeMotionDialogueWave(new Uint8Array(await result.blob.arrayBuffer())) } : null;
  });
  vi.mocked(repository.save).mockImplementation(async (scope, result) => { stored.set(JSON.stringify([scope, result.fingerprint]), result); });
  vi.mocked(renderMotionCloudDialogue).mockImplementation(async (_scope, fingerprint) => audio(fingerprint));
});
afterEach(() => {
  cleanup();
  for (const ownerId of ["voice-owner", "next-owner"]) for (const episodeId of ["voice-episode", "other-episode"]) {
    const target = { ownerId, episodeId }; const slot = recoveries.read(target);
    if (slot?.result) recoveries.clear(target, slot.fingerprint, slot.result.blob);
    else if (slot) recoveries.releaseReservation(slot);
  }
  vi.unstubAllGlobals();
});

describe("클라우드 대사 생성·복원·내보내기", () => {
  it("생성 음성의 길이가 넘으면 시간 조정을 안내하고 WAV 저장 성공을 만들지 않는다", async () => {
    const source = episode();
    vi.mocked(renderMotionCloudDialogue).mockRejectedValue(new MotionDialogueError("generated-timing"));
    const { result } = renderHook(() => useMotionCloudDialogue(source));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    await act(async () => { await result.current.generate(); });
    expect(result.current.issue).toBe("generated-timing"); expect(result.current.audio).toBeNull();
    expect(result.current.kind).toBe("error"); expect(result.current.result).toBeUndefined(); expect(repository.save).not.toHaveBeenCalled();
    render(<MotionCloudDialogueControls episode={source} controller={result.current} disabled={false} />);
    expect(screen.getByText(/생성된 음성이 배정 구간보다 길어요/u)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /WAV/u })).toBeNull();
  });
  it("복제 동의를 철회해도 기존 WAV를 복원하고 수정 대사의 새 유료 합성은 막는다", async () => {
    const id = "bf5800ad-d15b-4dc1-b17a-cccd74931321";
    const time = "2026-12-09T00:00:00.000Z";
    const voice = { id, name: "내 목소리", provider: "elevenlabs", state: "ready", consentPolicy: "own-voice-synthesis-consent", consentAtIso: time, revokedAtIso: null, createdAtIso: time, updatedAtIso: time } as const;
    customLibrary.configured = true; customLibrary.voices = [voice];
    vi.mocked(repository.loadSettings).mockResolvedValue({ speaker: `custom:${id}` });
    const source = episode();
    const first = renderHook(() => useMotionCloudDialogue(source));
    await waitFor(() => expect(first.result.current.kind).toBe("idle"));
    await act(async () => { await first.result.current.generate(); });
    const original = first.result.current.result?.blob;
    customLibrary.voices = [{ ...voice, state: "deleted", revokedAtIso: time }];
    first.rerender();
    expect(first.result.current.validationIssue).toBe("custom-voice");
    expect(first.result.current.result?.blob).toBe(original);
    expect(first.result.current.audio?.samples[1]).toBe(0.5);
    first.unmount();
    const restored = renderHook(({ value }) => useMotionCloudDialogue(value), { initialProps: { value: source } });
    await waitFor(() => expect(restored.result.current.kind).toBe("ready"));
    expect(restored.result.current.result?.blob).toBe(original);
    expect(restored.result.current.validationIssue).toBe("custom-voice");
    restored.rerender({ value: episode("voice-episode", "철회 뒤 새 대사") });
    await waitFor(() => expect(restored.result.current.kind).toBe("idle"));
    await act(async () => { await restored.result.current.generate(); });
    expect(restored.result.current.audio).toBeNull();
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });

  it("클릭 전 합성하지 않고 생성 결과를 다음 마운트에서 다시 과금하지 않고 복원한다", async () => {
    const source = episode();
    const first = renderHook(() => useMotionCloudDialogue(source));
    await waitFor(() => expect(first.result.current.kind).toBe("idle"));
    expect(renderMotionCloudDialogue).not.toHaveBeenCalled();
    await act(async () => { await first.result.current.generate(); });
    expect(first.result.current.saved).toBe(true);
    await act(async () => { await first.result.current.generate(); });
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
    first.unmount();
    const second = renderHook(() => useMotionCloudDialogue(source));
    await waitFor(() => expect(second.result.current.kind).toBe("ready"));
    expect(second.result.current.audio?.samples[1]).toBe(0.5);
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });

  it("생성 후 저장 실패를 명시하고 원본을 유지하며 저장 재시도는 재합성하지 않는다", async () => {
    vi.mocked(repository.save).mockRejectedValueOnce(new Error("disk full"));
    const { result } = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    await act(async () => { await result.current.generate(); });
    expect(result.current.kind).toBe("ready"); expect(result.current.saved).toBe(false);
    expect(result.current.result?.blob.type).toBe("audio/wav");
    await act(async () => { await result.current.retrySave(); });
    expect(result.current.saved).toBe(true);
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });

  it("저장 실패 뒤 대사를 바꿔도 이전 WAV를 보존하고 현재 mux·새 유료 생성과 분리한다", async () => {
    vi.mocked(repository.save).mockRejectedValueOnce(new Error("disk full"));
    const view = renderHook(({ source }) => useMotionCloudDialogue(source), { initialProps: { source: episode() } });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    await act(async () => { await view.result.current.generate(); });
    const completed = view.result.current.result;
    view.rerender({ source: episode("voice-episode", "수정한 대사") });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    expect(view.result.current.audio).toBeNull();
    expect(view.result.current.recovery?.blob).toBe(completed?.blob);
    expect(view.result.current.recoveryBlocked).toBe(true);
    await act(async () => { await view.result.current.generate(); });
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
    await act(async () => { await view.result.current.retryRecoverySave(); });
    expect(view.result.current.recovery).toBeNull();
    expect(view.result.current.audio).toBeNull();
    expect(view.result.current.recoveryBlocked).toBe(false);
    expect(repository.save).toHaveBeenLastCalledWith({ ownerId: "voice-owner", episodeId: "voice-episode" }, expect.objectContaining({ fingerprint: completed?.fingerprint }));
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });

  it("음색을 되돌리면 기기에 저장되지 않은 원본 WAV를 현재 탭에서 과금 없이 복구한다", async () => {
    vi.mocked(repository.save).mockRejectedValue(new Error("disk full"));
    const { result } = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    await act(async () => { await result.current.generate(); });
    const completed = result.current.result;
    act(() => result.current.changeVoice("speaker", "Puck"));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    expect(result.current.audio).toBeNull();
    expect(result.current.recovery?.blob).toBe(completed?.blob);
    act(() => result.current.changeVoice("speaker", "Charon"));
    await waitFor(() => expect(result.current.kind).toBe("ready"));
    expect(result.current.result?.blob).toBe(completed?.blob);
    expect(result.current.audio?.samples[1]).toBe(0.5);
    expect(result.current.saved).toBe(false);
    expect(result.current.recovery).toBeNull();
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });

  it("회차 이동·마운트 해제 후에도 원본과 종료 경고를 유지하며 다른 계정에는 노출하지 않는다", async () => {
    vi.mocked(repository.save).mockRejectedValue(new Error("disk full"));
    const view = renderHook(({ source }) => useMotionCloudDialogue(source), { initialProps: { source: episode() } });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    await act(async () => { await view.result.current.generate(); });
    const completed = view.result.current.result;
    view.rerender({ source: episode("other-episode") });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    expect(view.result.current.recovery).toBeNull();
    expect(view.result.current.audio).toBeNull();
    view.unmount();
    const leaving = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    auth.owner = "next-owner";
    const next = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(next.result.current.kind).toBe("idle"));
    expect(next.result.current.recovery).toBeNull();
    expect(next.result.current.audio).toBeNull();
    auth.owner = "voice-owner"; next.rerender();
    await waitFor(() => expect(next.result.current.kind).toBe("ready"));
    expect(next.result.current.result?.blob).toBe(completed?.blob);
    expect(next.result.current.saved).toBe(false);
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });

  it("이전 복구본 저장 재시도 중 계정이 바뀌어도 원래 계정에만 저장한다", async () => {
    vi.mocked(repository.save).mockRejectedValueOnce(new Error("disk full"));
    const view = renderHook(({ source }) => useMotionCloudDialogue(source), { initialProps: { source: episode() } });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    await act(async () => { await view.result.current.generate(); });
    view.rerender({ source: episode("voice-episode", "새 대사") });
    await waitFor(() => expect(view.result.current.recovery).not.toBeNull());
    const gate = deferred<void>(); vi.mocked(repository.save).mockImplementationOnce(() => gate.promise);
    let pending: Promise<void> = Promise.resolve(); act(() => { pending = view.result.current.retryRecoverySave(); });
    auth.owner = "next-owner"; view.rerender({ source: episode("voice-episode", "새 대사") });
    await act(async () => { gate.resolve(); await pending; });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    expect(repository.save).toHaveBeenLastCalledWith({ ownerId: "voice-owner", episodeId: "voice-episode" }, expect.any(Object));
    expect(view.result.current.recovery).toBeNull();
    expect(view.result.current.audio).toBeNull();
    expect(view.result.current.recoverySaving).toBe(false);
  });

  it("이전 WAV 다운로드 뒤 사용자가 보관을 확인해야 복구본을 해제하고 새 생성이 열린다", async () => {
    vi.mocked(repository.save).mockRejectedValue(new Error("disk full"));
    const view = render(<MotionWebtoonExportPanel episode={episode()} />);
    await waitFor(() => expect(screen.getByTestId("mw-cloud-dialogue-generate").hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByTestId("mw-cloud-dialogue-generate"));
    await screen.findByRole("link", { name: "대사 원본 WAV 다운로드" });
    view.rerender(<MotionWebtoonExportPanel episode={episode("voice-episode", "새 대사")} />);
    const recover = await screen.findByTestId("mw-dialogue-recovery");
    expect(recover.textContent).toContain("현재 탭에만");
    expect(recover.textContent).toContain("현재 대사 내보내기에 자동으로 넣지 않아요");
    const release = screen.getByRole("button", { name: "파일 보관 확인 · 복구본 해제" });
    expect(release.hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("mw-cloud-dialogue-generate").hasAttribute("disabled")).toBe(true);
    const download = screen.getByRole("link", { name: "이전 음성 WAV 다운로드" });
    download.addEventListener("click", (event) => event.preventDefault()); // jsdom의 실제 탐색만 막고 다운로드 확인 UI를 검사한다.
    fireEvent.click(download);
    expect(release.hasAttribute("disabled")).toBe(false);
    fireEvent.click(release);
    await waitFor(() => expect(screen.getByTestId("mw-cloud-dialogue-generate").hasAttribute("disabled")).toBe(false));
    expect(screen.queryByTestId("mw-dialogue-recovery")).toBeNull();
    const leaving = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(false);
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });

  it("이전 저장 재시도의 늦은 성공이 같은 지문으로 새로 생성 중인 복구 예약을 지우지 않는다", async () => {
    const saving = deferred<void>(); const rendering = deferred<MotionStoredDialogue>();
    vi.mocked(repository.save).mockRejectedValueOnce(new Error("disk full"))
      .mockImplementationOnce(() => saving.promise).mockRejectedValueOnce(new Error("still full"));
    const { result } = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    await act(async () => { await result.current.generate(); });
    const fingerprint = result.current.result?.fingerprint;
    if (!fingerprint) throw new Error("Missing completed fixture");
    let retry: Promise<void> = Promise.resolve(); act(() => { retry = result.current.retrySave(); });
    act(() => result.current.changeVoice("speaker", "Puck"));
    await waitFor(() => expect(result.current.recovery).not.toBeNull());
    // UI의 파일 다운로드·보관 확인을 마친 뒤 같은 입력으로 돌아온 상황이다.
    act(() => result.current.dismissRecovery());
    act(() => result.current.changeVoice("speaker", "Charon"));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    vi.mocked(renderMotionCloudDialogue).mockImplementationOnce(() => rendering.promise);
    let generation: Promise<void> = Promise.resolve(); act(() => { generation = result.current.generate(); });
    await waitFor(() => expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(2));
    await act(async () => { saving.resolve(); await retry; });
    const newest = audio(fingerprint);
    await act(async () => { rendering.resolve(newest); await generation; });
    expect(result.current.kind).toBe("ready");
    expect(result.current.saved).toBe(false);
    expect(result.current.result?.blob).toBe(newest.blob);
    expect(recoveries.read({ ownerId: "voice-owner", episodeId: "voice-episode" })?.result?.blob).toBe(newest.blob);
  });

  it("실제 직렬화 lock에서는 저장 재시도 뒤 동일입력 생성이 기존 WAV를 확인해 중복 과금하지 않는다", async () => {
    const real = await vi.importActual<typeof import("./motion-dialogue-device-store")>("./motion-dialogue-device-store");
    vi.mocked(withMotionDialogueLock).mockImplementation(real.withMotionDialogueLock);
    vi.mocked(repository.save).mockRejectedValueOnce(new Error("disk full"));
    const { result } = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    await act(async () => { await result.current.generate(); });
    const first = result.current.result;
    const gate = deferred<void>();
    vi.mocked(repository.save).mockImplementationOnce(async (scope, value) => {
      await gate.promise; stored.set(JSON.stringify([scope, value.fingerprint]), value);
    });
    let retry: Promise<void> = Promise.resolve(); act(() => { retry = result.current.retrySave(); });
    await waitFor(() => expect(repository.save).toHaveBeenCalledTimes(2));
    act(() => result.current.changeVoice("speaker", "Puck"));
    await waitFor(() => expect(result.current.recovery).not.toBeNull());
    act(() => result.current.dismissRecovery());
    act(() => result.current.changeVoice("speaker", "Charon"));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    let generation: Promise<void> = Promise.resolve(); act(() => { generation = result.current.generate(); });
    await act(async () => { gate.resolve(); await retry; await generation; });
    expect(result.current.kind).toBe("ready");
    expect(result.current.saved).toBe(true);
    expect(result.current.result?.blob).toBe(first?.blob);
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });

  it("회차·원문 변경 중 늦은 결과는 새 편집에 붙지 않고 원래 입력에만 저장한다", async () => {
    const gate = deferred<MotionStoredDialogue>();
    let fingerprint = "";
    vi.mocked(renderMotionCloudDialogue).mockImplementation(async (_scope, fp) => { fingerprint = fp; return gate.promise; });
    const view = renderHook(({ source }) => useMotionCloudDialogue(source), { initialProps: { source: episode() } });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    let request: Promise<void> = Promise.resolve();
    act(() => { request = view.result.current.generate(); });
    await waitFor(() => expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1));
    view.rerender({ source: episode("other-episode", "수정한 대사") });
    await act(async () => { gate.resolve(audio(fingerprint)); await request; });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    expect(view.result.current.audio).toBeNull();
    expect(repository.save).toHaveBeenCalledWith({ ownerId: "voice-owner", episodeId: "voice-episode" }, expect.objectContaining({ fingerprint }));
  });

  it("설정 변경을 계정·회차에 보관하고 생성 중 취소를 명시한다", async () => {
    vi.mocked(renderMotionCloudDialogue).mockImplementation(async (_scope, _fp, _request, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
    }));
    const { result } = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    act(() => result.current.changeVoice("speaker", "Puck"));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    expect(repository.saveSettings).toHaveBeenCalledWith({ ownerId: "voice-owner", episodeId: "voice-episode" }, { speaker: "Puck" });
    let request: Promise<void> = Promise.resolve(); act(() => { request = result.current.generate(); });
    await waitFor(() => expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1));
    await act(async () => { result.current.cancel(); await request; });
    expect(result.current.issue).toBe("cancelled");
    expect(result.current.audio).toBeNull();
  });

  it("기존 유료 결과 확인 실패 시 합성을 시작하지 않는다", async () => {
    vi.mocked(repository.load).mockRejectedValue(new Error("storage blocked"));
    const { result } = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(result.current.issue).toBe("storage"));
    await act(async () => { await result.current.generate(); });
    expect(renderMotionCloudDialogue).not.toHaveBeenCalled();
  });

  it("생성 중 화자 설정을 바꾸면 늦은 음성을 붙이지 않고 새 설정을 보존한다", async () => {
    const gate = deferred<MotionStoredDialogue>(); let fingerprint = "";
    vi.mocked(renderMotionCloudDialogue).mockImplementation(async (_scope, fp) => { fingerprint = fp; return gate.promise; });
    const { result } = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    let pending: Promise<void> = Promise.resolve(); act(() => { pending = result.current.generate(); });
    await waitFor(() => expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1));
    act(() => result.current.changeVoice("speaker", "Puck"));
    await act(async () => { gate.resolve(audio(fingerprint)); await pending; });
    await waitFor(() => expect(result.current.kind).toBe("idle"));
    expect(result.current.voices.speaker).toBe("Puck"); expect(result.current.audio).toBeNull();
    expect(repository.saveSettings).toHaveBeenLastCalledWith({ ownerId: "voice-owner", episodeId: "voice-episode" }, { speaker: "Puck" });
  });

  it("계정 전환 뒤 늦은 결과는 원래 계정에만 저장한다", async () => {
    const gate = deferred<MotionStoredDialogue>(); let fingerprint = "";
    vi.mocked(renderMotionCloudDialogue).mockImplementation(async (_scope, fp) => { fingerprint = fp; return gate.promise; });
    const view = renderHook(() => useMotionCloudDialogue(episode()));
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    let pending: Promise<void> = Promise.resolve(); act(() => { pending = view.result.current.generate(); });
    await waitFor(() => expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1));
    auth.owner = "next-owner"; view.rerender();
    await act(async () => { gate.resolve(audio(fingerprint)); await pending; });
    await waitFor(() => expect(view.result.current.kind).toBe("idle"));
    expect(view.result.current.audio).toBeNull();
    expect(repository.save).toHaveBeenCalledWith({ ownerId: "voice-owner", episodeId: "voice-episode" }, expect.any(Object));
  });

  it("실제 패널에서 생성한 PCM만 export로 전달하고 overrun·다운로드·저장 실패를 표시한다", async () => {
    vi.mocked(repository.save).mockRejectedValue(new Error("storage failed"));
    vi.mocked(renderMotionCloudDialogue).mockImplementation(async (_scope, fp) => ({ ...audio(fp), overrunClipIds: ["cut:line"] }));
    vi.mocked(exportMotionEpisode).mockRejectedValue(new Error("encoder fixture"));
    render(<MotionWebtoonExportPanel episode={episode()} />);
    const generate = screen.getByTestId("mw-cloud-dialogue-generate");
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    expect(generate.textContent).toContain("유료 공급자 요청");
    expect(renderMotionCloudDialogue).not.toHaveBeenCalled();
    fireEvent.click(generate);
    await screen.findByRole("link", { name: "대사 원본 WAV 다운로드" });
    expect(screen.getByText(/음성은 생성됐지만 기기에 저장하지 못했어요/)).toBeTruthy();
    expect(screen.getByText(/1개 대사가 배정 구간보다 길어 잘렸어요/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("mw-export-start-btn"));
    await waitFor(() => expect(exportMotionEpisode).toHaveBeenCalled());
    expect(vi.mocked(exportMotionEpisode).mock.calls[0]?.[1].dialogueAudio?.samples[1]).toBe(0.5);
    expect(renderMotionCloudDialogue).toHaveBeenCalledTimes(1);
  });
});
