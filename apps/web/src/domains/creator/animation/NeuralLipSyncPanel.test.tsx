// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NeuralLipSyncPanel } from "./NeuralLipSyncPanel";
import { neuralTestGate, neuralTestInput } from "./neural-lip-sync-test-fixtures";
import type { createNeuralLipSyncManager } from "./neural-lip-sync-manager";
import type { NeuralLipSyncJob } from "./neural-lip-sync-repository";

const state = vi.hoisted(() => ({ key: "unit-key-not-real", owner: "owner-one", revision: 1, calls: [] as unknown[], starts: vi.fn(), initializations: vi.fn(), original: vi.fn<() => Promise<{ blob: Blob; name: string } | null>>(), jobs: [] as NeuralLipSyncJob[], listeners: new Set<() => void>() }));
vi.mock("../ai/studio-lora-fal", () => ({ loadStudioFalApiKey: () => state.key }));
vi.mock("../ai/studio-lora-job-scope", () => ({ studioLoraAccountScope: () => "fal:key-fingerprint", subscribeStudioLoraConnection: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); } }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => state.owner, getAuthSessionRevision: () => state.revision }));
vi.mock("./neural-lip-sync-manager", () => ({ createNeuralLipSyncManager: (options: Parameters<typeof createNeuralLipSyncManager>[0]) => {
  state.calls.push(options);
  const snapshot = { jobs: state.jobs, busy: false, ready: true, error: "", unsavedReceipts: [] };
  return { getSnapshot: () => snapshot, subscribe: () => () => undefined, initialize: state.initializations,
    start: (input: unknown, guard: () => boolean) => { if (options.isCurrent() && guard()) state.starts(input); }, original: state.original, dispose: vi.fn(), stopWaiting: vi.fn() };
} }));
beforeEach(() => { state.key = "unit-key-not-real"; state.owner = "owner-one"; state.revision = 1; state.calls.length = 0; state.jobs = []; state.starts.mockReset(); state.initializations.mockReset(); state.original.mockReset(); });
afterEach(() => { cleanup(); state.listeners.clear(); vi.restoreAllMocks(); });
function completedJob(): NeuralLipSyncJob {
  const reference = { hash: "sha256:" + "a".repeat(64), bytes: 8, mime: "audio/wav" };
  return { id: "123e4567-e89b-42d3-a456-426614174000", scope: JSON.stringify([state.owner, "project", "fal:key-fingerprint"]), fingerprint: "b".repeat(64), prompt: ".", audioName: "대사.wav", durationSec: 1,
    inputs: { image: { ...reference, mime: "image/png" }, originalAudio: reference, submittedAudio: reference }, state: "completed", cancelIntent: false, providerRequestId: "known-request", artifact: { ...reference, mime: "video/webm" }, createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z" };
}

describe("실제 립싱크 입력과 비용 동의 UI", () => {
  it("기준 그림·음성과 명시적 비용 동의가 있어야 접수하며 입모양 PNG를 요구하지 않는다", () => {
    const input = neuralTestInput(); const view = render(<NeuralLipSyncPanel projectId="project" image={input.image} audio={input.audio} />);
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "AI 립싱크 생성 요청" });
    expect(button.disabled).toBe(true); fireEvent.click(button); expect(state.starts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox")); expect(button.disabled).toBe(false); fireEvent.click(button);
    expect(state.starts).toHaveBeenCalledOnce(); expect(state.starts.mock.calls[0]?.[0]).toMatchObject({ image: input.image, audio: input.audio, costConfirmed: true });
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    view.rerender(<NeuralLipSyncPanel projectId="project" image={{ ...input.image }} audio={input.audio} />);
    expect(button.disabled).toBe(true);
  });
  it("렌더 전 계정 revision 변경과 같은 계정 재로그인은 오래된 클릭을 거부한다", () => {
    const input = neuralTestInput(); render(<NeuralLipSyncPanel projectId="project" image={input.image} audio={input.audio} />);
    fireEvent.click(screen.getByRole("checkbox")); state.owner = "other-owner"; state.revision++; state.owner = "owner-one"; state.revision++;
    fireEvent.click(screen.getByRole("button", { name: "AI 립싱크 생성 요청" })); expect(state.starts).not.toHaveBeenCalled();
    act(() => { for (const listener of state.listeners) listener(); });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "AI 립싱크 생성 요청" }).disabled).toBe(true);
  });
  it("키 없음·20초 초과·읽기 전용에는 접수를 막고 입력 처리 후 새 manager를 준비한다", () => {
    const input = neuralTestInput(); state.key = "";
    const view = render(<NeuralLipSyncPanel projectId="project" image={input.image} audio={input.audio} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "AI 립싱크 생성 요청" }).disabled).toBe(true);
    expect(screen.getByRole("link", { name: "API 키 설정" }).getAttribute("href")).toBe("/settings/ai");
    state.key = "unit-key-not-real"; act(() => { for (const listener of state.listeners) listener(); });
    view.rerender(<NeuralLipSyncPanel projectId="project" image={input.image} audio={{ ...input.audio, durationSec: 21 }} />);
    fireEvent.click(screen.getByRole("checkbox")); expect(screen.getByRole<HTMLButtonElement>("button", { name: "AI 립싱크 생성 요청" }).disabled).toBe(true);
    view.rerender(<NeuralLipSyncPanel projectId="project" image={input.image} audio={input.audio} readOnly />);
    expect(screen.getByRole<HTMLInputElement>("checkbox").disabled).toBe(true);
    const before = state.initializations.mock.calls.length;
    view.rerender(<NeuralLipSyncPanel projectId="project" image={input.image} audio={input.audio} />);
    expect(state.initializations.mock.calls.length).toBeGreaterThan(before); expect(state.starts).not.toHaveBeenCalled();
  });
  it("보관 원본을 실제 다시 읽은 다음에만 프로젝트 편집기로 넘긴다", async () => {
    const input = neuralTestInput(); const completed = completedJob(); state.jobs = [completed];
    const gate = neuralTestGate<{ blob: Blob; name: string } | null>(); state.original.mockReturnValue(gate.promise);
    const onGenerated = vi.fn(); const output = { blob: new Blob(["verified"], { type: "video/webm" }), name: "verified.webm" };
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:verified-original"); vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined); vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    render(<NeuralLipSyncPanel projectId="project" image={input.image} audio={input.audio} onGenerated={onGenerated} />);
    fireEvent.click(screen.getByRole("button", { name: "프로젝트 영상 편집에 추가" })); expect(onGenerated).not.toHaveBeenCalled();
    await act(async () => gate.resolve(output)); expect(onGenerated).toHaveBeenCalledExactlyOnceWith({ id: completed.id, ...output });
    expect(screen.getByRole("link", { name: "AI 립싱크 원본 다운로드" }).getAttribute("href")).toBe("blob:verified-original");
    expect(state.starts).not.toHaveBeenCalled();
  });
  it("원본 읽기 도중 계정이 바뀌면 늦은 결과를 표시하거나 다른 편집기로 넘기지 않는다", async () => {
    const input = neuralTestInput(); state.jobs = [completedJob()]; const gate = neuralTestGate<{ blob: Blob; name: string } | null>(); state.original.mockReturnValue(gate.promise);
    const onGenerated = vi.fn(); render(<NeuralLipSyncPanel projectId="project" image={input.image} audio={input.audio} onGenerated={onGenerated} />);
    fireEvent.click(screen.getByRole("button", { name: "프로젝트 영상 편집에 추가" })); state.owner = "another-owner"; state.revision++;
    await act(async () => gate.resolve({ blob: new Blob(["verified"], { type: "video/webm" }), name: "verified.webm" }));
    expect(onGenerated).not.toHaveBeenCalled(); expect(screen.queryByRole("link", { name: "AI 립싱크 원본 다운로드" })).toBeNull();
  });
});
