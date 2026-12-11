// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportGeneratedClips } from "./generated-video-export";
import { MotionProductionContext, type MotionProductionRuntime } from "./motion-production-context";
import { buildMotionPayload, initialMotionFields, motionInputFingerprint, motionScope, type MotionJob } from "./motion-production-contract";
import { createMotionProductionManager } from "./motion-production-manager";
import { downloadMotionOriginal } from "./motion-production-original";
import { planMotionWorkflowExecution, type MotionWorkflowDocument } from "./motion-workflow";
import { motionWorkflowSourceAssetId } from "./motion-workflow-execution";
import { MotionWorkflowExecutionPanel } from "./motion-workflow-execution-panel";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("./motion-production-original", () => ({ downloadMotionOriginal: vi.fn() }));
vi.mock("./generated-video-export", () => ({ exportGeneratedClips: vi.fn() }));
vi.mock("./motion-production-store", () => ({ motionProductionRepository: {} }));
vi.mock("./motion-production-client", () => ({ submitMotionRequest: vi.fn(), readMotionTask: vi.fn(), downloadMotionArtifact: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

const encode = vi.mocked(exportGeneratedClips);
const hash = "a".repeat(64);
type Format = "mp4" | "webm";
function video(format: Format, type = "video/" + format) {
  const header = format === "webm" ? [0x1a, 0x45, 0xdf, 0xa3] : [0, 0, 0, 24, 102, 116, 121, 112];
  return new Blob([Uint8Array.from(header), new Uint8Array(64)], { type });
}
function fixture(format: Format = "webm", originalFormat: Format = "mp4", dirty = false) {
  const ownerId = "owner"; const projectId = "motion-project"; const apiKey = "fixture-not-a-real-key";
  const scope = motionScope(ownerId, projectId, apiKey);
  const operation = "text-to-video";
  const payload = buildMotionPayload(operation, { ...initialMotionFields(operation), prompt: "저녁 노을" });
  const timestamp = "2026-12-10T00:00:00.000Z";
  const blob = video(originalFormat);
  const artifact = { hash: "sha256:" + hash, bytes: blob.size, mime: `video/${originalFormat}` as const, name: "original." + originalFormat };
  const job: MotionJob = { id: crypto.randomUUID(), scope, operation, kind: "video", payload, fingerprint: motionInputFingerprint(operation, payload),
    state: "completed", providerId: "123456789", artifact, createdAt: timestamp, updatedAt: timestamp };
  const graph: MotionWorkflowDocument = {
    version: 1, id: "story", title: "완성본",
    nodes: [{ id: "source", kind: "video", label: "보관 영상", assetId: motionWorkflowSourceAssetId(job.id) },
      { id: "output", kind: "export", label: "최종 영상", media: "video", format }],
    edges: [{ id: "edge", from: "source", to: "output", input: "source" }],
  };
  const current = vi.fn(() => true);
  const manager = createMotionProductionManager({ ownerId, scope, apiKey, isCurrent: current });
  const provenance = { schemaVersion: 1, origin: "ai-generated", provider: "PixVerse", sourceSha256: hash } as const;
  const original = vi.spyOn(manager, "original").mockResolvedValue({ id: job.id, name: artifact.name, blob, provenance });
  const readWorkflowState = vi.fn<MotionProductionRuntime["readWorkflowState"]>().mockResolvedValue({ scope, jobs: [job], references: [] });
  const runtime: MotionProductionRuntime = {
    ownerId, projectId, apiKey, scope, manager, current, readWorkflowState,
    setApiKey: vi.fn(), connectionRevision: 1, state: { ready: true, busy: false, jobs: [job], error: "" },
    references: [], referencesReady: true, referencesError: "", bindWorkflowReference: vi.fn(), refresh: vi.fn(),
  };
  const stored = vi.fn<() => Promise<MotionWorkflowDocument | null>>().mockResolvedValue(graph);
  const onGenerated = vi.fn(); const onPrepare = vi.fn();
  const view = render(<MotionProductionContext.Provider value={runtime}>
    <MotionWorkflowExecutionPanel graph={graph} dirty={dirty} busy={false} captureStored={() => stored}
      plan={planMotionWorkflowExecution({ graph, targetNodeIds: ["output"], userInitiated: true })}
      onPrepare={onPrepare} onGenerated={onGenerated} onSourceSelected={vi.fn()} />
  </MotionProductionContext.Provider>);
  return { view, graph, job, artifact, blob, current, original, readWorkflowState, stored, onGenerated, onPrepare, provenance };
}
const convertButton = () => screen.getByRole("button", { name: /변환해 내려받기/ });
function holdConversion() {
  let finish: (blob: Blob) => void = () => { throw new Error("변환이 시작되지 않았어요."); };
  encode.mockImplementationOnce((_clips, _signal, progress) => {
    progress(0.45);
    return new Promise((resolve) => { finish = resolve; });
  });
  fireEvent.click(convertButton());
  return async () => { await act(async () => { finish(video("webm")); }); };
}

describe("흐름의 로컬 영상 내보내기", () => {
  it("클릭한 뒤에만 원본과 생성 표시·소리를 전달하고 변환된 WebM 파일만 내보낸다", async () => {
    const f = fixture(); const output = video("webm"); encode.mockResolvedValue(output);
    expect(f.original).not.toHaveBeenCalled(); expect(encode).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("출력 화면 비율"), { target: { value: "9:16" } });
    fireEvent.change(screen.getByLabelText("출력 해상도"), { target: { value: "1080p" } });
    fireEvent.click(convertButton());
    await waitFor(() => expect(downloadMotionOriginal).toHaveBeenCalledOnce());
    expect(encode).toHaveBeenCalledWith([expect.objectContaining({ blob: f.blob, caption: "", provenance: f.provenance })],
      expect.any(AbortSignal), expect.any(Function), { format: "webm", includeSourceAudio: true, outputSettings: { mode: "preset", aspectRatio: "9:16", resolution: "1080p" } });
    expect(downloadMotionOriginal).toHaveBeenCalledWith(output, `toonstudio-${f.job.id}.webm`);
    expect(vi.mocked(downloadMotionOriginal).mock.calls[0]?.[0]).toBe(output);
    expect(f.onPrepare).not.toHaveBeenCalled(); expect(f.onGenerated).not.toHaveBeenCalled();
    expect(f.blob.type).toBe("video/mp4");
  });
  it("원본 소리 오류 뒤에 자동 재시도하지 않고 무음을 직접 선택해야 MP4로 출력한다", async () => {
    const f = fixture("mp4", "webm"); const output = video("mp4");
    encode.mockRejectedValueOnce(new Error("소리를 확인하지 못했어요.")).mockResolvedValueOnce(output);
    fireEvent.click(convertButton());
    expect((await screen.findByRole("alert")).textContent).toContain("소리");
    expect(encode).toHaveBeenCalledOnce(); expect(downloadMotionOriginal).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("변환할 영상의 소리"), { target: { value: "silent" } });
    fireEvent.click(convertButton());
    await waitFor(() => expect(downloadMotionOriginal).toHaveBeenCalledWith(output, `toonstudio-${f.job.id}.mp4`));
    expect(encode.mock.calls[1]?.[3]).toMatchObject({ includeSourceAudio: false, format: "mp4" });
  });
  it("형식이 맞으면 변환 없이 원본을 내보내거나 편집기로 전달한다", async () => {
    const f = fixture("mp4");
    expect(screen.queryByRole("button", { name: /변환해 내려받기/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검증 원본 내려받기" }));
    await waitFor(() => expect(downloadMotionOriginal).toHaveBeenCalledWith(f.blob, f.artifact.name));
    fireEvent.click(screen.getByRole("button", { name: "영상 편집기로 전달" }));
    await waitFor(() => expect(f.onGenerated).toHaveBeenCalledWith(expect.objectContaining({ id: f.job.id, blob: f.blob })));
    expect(encode).not.toHaveBeenCalled();
  });
  it("저장하지 않은 변경이 있으면 변환을 시작하지 않고 원본 다운로드는 유지한다", () => {
    fixture("webm", "mp4", true);
    expect(convertButton().hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "검증 원본 내려받기" }).hasAttribute("disabled")).toBe(false);
  });
  it.each(["중단", "닫기", "계정 변경", "저장 버전 변경", "경로 변경", "작품 변경", "원본 교체"])("%s 후 늦게 완료된 파일은 내려받지 않는다", async (change) => {
    const f = fixture(); const finish = holdConversion();
    await screen.findByText("45%");
    if (change === "중단") fireEvent.click(screen.getByRole("button", { name: "변환 중단" }));
    if (change === "닫기") f.view.unmount();
    if (change === "계정 변경") f.current.mockReturnValue(false);
    if (change === "저장 버전 변경") f.stored.mockResolvedValue(null);
    if (change === "경로 변경") f.stored.mockResolvedValue({ ...f.graph, nodes: f.graph.nodes.map((node) => node.kind === "export" ? { ...node, format: "mp4" } : node) });
    if (change === "작품 변경") f.readWorkflowState.mockResolvedValue({ scope: "다른 작품", jobs: [f.job], references: [] });
    if (change === "원본 교체") f.readWorkflowState.mockResolvedValue({ scope: f.job.scope, jobs: [{ ...f.job, artifact: { ...f.artifact, hash: "sha256:" + "b".repeat(64) } }], references: [] });
    if (change === "중단" || change === "닫기") expect(encode.mock.calls[0]?.[1].aborted).toBe(true);
    await finish();
    expect(downloadMotionOriginal).not.toHaveBeenCalled();
    if (change === "중단") expect(screen.getByText(/영상 변환을 중단했어요/)).toBeTruthy();
    if (!["중단", "닫기", "계정 변경"].includes(change)) expect(screen.getByRole("alert")).toBeTruthy();
  });
  it("실제 바이트가 MP4이면 WebM 확장자로 전달하지 않고 원본 다운로드를 유지한다", async () => {
    const f = fixture(); encode.mockResolvedValue(video("mp4", "video/webm"));
    fireEvent.click(convertButton()); await screen.findByRole("alert");
    expect(downloadMotionOriginal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "검증 원본 내려받기" }));
    await waitFor(() => expect(downloadMotionOriginal).toHaveBeenCalledWith(f.blob, f.artifact.name));
  });
  it("생성 이력의 원본 해시가 다르면 인코더를 호출하지 않는다", async () => {
    const f = fixture();
    f.original.mockResolvedValue({ blob: f.blob, id: f.job.id, name: f.artifact.name, provenance: { ...f.provenance, sourceSha256: "b".repeat(64) } });
    fireEvent.click(convertButton()); await screen.findByRole("alert");
    expect(encode).not.toHaveBeenCalled(); expect(downloadMotionOriginal).not.toHaveBeenCalled();
  });
});
