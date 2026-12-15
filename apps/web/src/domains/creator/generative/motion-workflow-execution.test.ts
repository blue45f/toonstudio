import { describe, expect, it, vi } from "vitest";
import { buildMotionPayload, initialMotionFields, motionInputFingerprint, motionJobSchema, motionScope, type MotionJob, type MotionOperation } from "./motion-production-contract";
import { createMotionProductionManager } from "./motion-production-manager";
import { createMotionProductionRepository } from "./motion-production-store";
import { createMotionWorkflow } from "./motion-workflow-editor";
import { assertMotionWorkflowSubmission, motionWorkflowExportSource, motionWorkflowJobForNode, motionWorkflowPathFingerprint,
  motionWorkflowSourceAssetId, prepareMotionWorkflowExecution, type MotionWorkflowExecutionPreparation, type MotionWorkflowExecutionState, type MotionWorkflowJobReference } from "./motion-workflow-execution";
import { createMotionWorkflowSubmission, verifyMotionWorkflowPreparation, type MotionWorkflowSubmissionBoundary } from "./motion-workflow-submission";
import type { MotionWorkflowDocument } from "./motion-workflow";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";

vi.mock("@/platform/api", () => ({ apiPath: (path: string) => "/api" + path, api: {} }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => "owner" }));
vi.mock("./motion-production-client", () => ({ validateMotionArtifact: vi.fn(), submitMotionRequest: vi.fn(), readMotionTask: vi.fn(), downloadMotionArtifact: vi.fn() }));
vi.mock("./generated-video-media", () => ({ probeGeneratedVideo: vi.fn() }));

const scope = motionScope("owner", "motion-project", "fixture-not-a-real-key");
const timestamp = "2026-12-10T00:00:00.000Z";
function makeJob(operation: MotionOperation, fields: Record<string, string>, overrides: Partial<MotionJob> = {}): MotionJob {
  const payload = buildMotionPayload(operation, { ...initialMotionFields(operation), ...fields });
  return { id: crypto.randomUUID(), scope, operation, kind: "video", payload, fingerprint: motionInputFingerprint(operation, payload),
    state: "completed", providerId: "123456789", artifact: { hash: "sha256:" + "a".repeat(64), bytes: 32, mime: "video/mp4", name: "original.mp4" },
    createdAt: timestamp, updatedAt: timestamp, ...overrides };
}
function reference(preparation: MotionWorkflowExecutionPreparation, job: MotionJob): MotionWorkflowJobReference {
  return { ...preparation.reference, jobId: job.id, jobFingerprint: job.fingerprint };
}
function graphWithEdit(operation: "extend" | "expand" | "upscale" | "restyle" | "sound-effect" = "extend"): MotionWorkflowDocument {
  const graph = createMotionWorkflow();
  return { ...graph, nodes: [...graph.nodes, { id: "edit", kind: "edit", label: "영상 다듬기", media: "video", operation }],
    edges: [...graph.edges.filter((edge) => edge.to !== "output"), { id: "source-edit", from: "motion", to: "edit", input: "source" },
      ...(["extend", "restyle", "sound-effect"].includes(operation) ? [{ id: "prompt-edit", from: "scene", to: "edit", input: "prompt" as const }] : []),
      { id: "edit-output", from: "edit", to: "output", input: "source" }] };
}
function completedSource(graph = graphWithEdit()) {
  const empty: MotionWorkflowExecutionState = { scope, jobs: [], references: [] };
  const prepared = prepareMotionWorkflowExecution(graph, "motion", empty);
  const job = makeJob(prepared.operation, { ...prepared.fields });
  const state: MotionWorkflowExecutionState = { scope, jobs: [job], references: [reference(prepared, job)] };
  return { graph, job, state, prepared };
}

describe("흐름의 입력과 기존 작업 연결", () => {
  it("텍스트 단계는 실제 지시만 준비하며 원장과 키를 그래프에 추가하지 않는다", () => {
    const graph = createMotionWorkflow(); const serialized = JSON.stringify(graph);
    const prepared = prepareMotionWorkflowExecution(graph, "motion", { scope, jobs: [], references: [] });
    expect(prepared.operation).toBe("text-to-video"); expect(prepared.sources).toEqual([]);
    expect(prepared.fields.prompt).toBe(graph.nodes.find((node) => node.kind === "prompt")?.text);
    expect(JSON.stringify(graph)).toBe(serialized); expect(serialized).not.toContain(scope);
  });
  it("이름·위치·무관한 가지는 보존하고 입력 변경만 해당 경로를 무효화한다", () => {
    const graph = graphWithEdit(); const before = motionWorkflowPathFingerprint(graph, "edit");
    const cosmetic: MotionWorkflowDocument = { ...graph, title: "이름 변경", nodes: [...graph.nodes.map((node) => ({ ...node, label: "표시 이름", position: { x: 2, y: 3 } })), { id: "separate", kind: "prompt", label: "별도", text: "다른 장면" }] };
    expect(motionWorkflowPathFingerprint(cosmetic, "edit")).toBe(before);
    const changed: MotionWorkflowDocument = { ...graph, nodes: graph.nodes.map((node) => node.kind === "prompt" ? { ...node, text: "달리는 인물" } : node) };
    expect(motionWorkflowPathFingerprint(changed, "edit")).not.toBe(before);
  });
  it.each(["extend", "expand", "upscale", "restyle", "sound-effect"] as const)("%s에 완료 원본의 공급자 ID를 정확히 연결한다", (operation) => {
    const f = completedSource(graphWithEdit(operation));
    const prepared = prepareMotionWorkflowExecution(f.graph, "edit", f.state);
    expect(prepared.fields).toMatchObject({ source_video_id: f.job.providerId, video_media_id: "" });
    expect(prepared.reference.inputJobs).toEqual([{ nodeId: "motion", jobId: f.job.id, jobFingerprint: f.job.fingerprint, artifactHash: f.job.artifact?.hash }]);
    expect(() => assertMotionWorkflowSubmission(prepared, makeJob(operation, { ...prepared.fields }))).not.toThrow();
  });
  it.each([["restyle", "restyle_prompt"], ["sound-effect", "sound_effect_content"]] as const)("%s의 전용 지시와 영상 입력을 승인 시 다시 확인한다", (operation, field) => {
    const f = completedSource(graphWithEdit(operation));
    const prepared = prepareMotionWorkflowExecution(f.graph, "edit", f.state);
    expect(prepared.fields[field]).toBe(f.prepared.fields.prompt);
    expect(prepared.fields).not.toHaveProperty("prompt");
    const changed = makeJob(operation, { ...prepared.fields, [field]: "다른 지시" });
    expect(() => assertMotionWorkflowSubmission(prepared, changed)).toThrow("실제 제작 입력");
    const upload = makeJob(operation, { ...prepared.fields, source_video_id: "", video_media_id: "42" });
    expect(() => assertMotionWorkflowSubmission(prepared, upload)).toThrow("실제 제작 입력");
    if (operation === "restyle") {
      const preset = makeJob(operation, { ...prepared.fields, restyle_id: "2", restyle_prompt: "" });
      expect(() => assertMotionWorkflowSubmission(prepared, preset)).toThrow("실제 제작 입력");
    }
  });
  it("화풍 지시 누락은 중단하고, 효과음은 설명 없이도 원본 소리를 유지한다", () => {
    for (const operation of ["restyle", "sound-effect"] as const) {
      const f = completedSource(graphWithEdit(operation));
      const graph = { ...f.graph, edges: f.graph.edges.filter((edge) => edge.id !== "prompt-edit") };
      if (operation === "restyle") {
        expect(() => prepareMotionWorkflowExecution(graph, "edit", f.state)).toThrow("장면 설명");
      } else {
        const prepared = prepareMotionWorkflowExecution(graph, "edit", f.state);
        expect(prepared.fields.sound_effect_content).toBe("");
        const job = makeJob(operation, { ...prepared.fields });
        expect(job.payload.original_sound_switch).toBe(true);
        expect(() => assertMotionWorkflowSubmission(prepared, job)).not.toThrow();
      }
    }
  });
  it("효과음 설명이 너무 길면 자르지 않고 제출 준비를 중단한다", () => {
    const original = graphWithEdit("sound-effect");
    const f = completedSource({ ...original, nodes: original.nodes.map((node) => node.kind === "prompt" ? { ...node, text: "가".repeat(2049) } : node) });
    expect(() => prepareMotionWorkflowExecution(f.graph, "edit", f.state)).toThrow("2,048");
  });
  it.each(["queued", "running", "ready", "submission-unknown"] as const)("%s 기록을 보관 원본으로 채택하지 않는다", (state) => {
    const f = completedSource();
    expect(() => prepareMotionWorkflowExecution(f.graph, "edit", { ...f.state, jobs: [{ ...f.job, state }] })).toThrow("원본 저장");
  });
  it("수동 ID 복구 결과의 입력 일치를 주장하지 않고 명시 원본 선택만 허용한다", () => {
    const f = completedSource(); const recovered = { ...f.job, recovered: true };
    const state = { ...f.state, jobs: [recovered] };
    expect(motionWorkflowJobForNode(f.graph, "motion", state)?.recovered).toBe(true);
    expect(() => prepareMotionWorkflowExecution(f.graph, "edit", state)).toThrow("직접 선택");
    const graph: MotionWorkflowDocument = { ...f.graph, nodes: [...f.graph.nodes, { id: "selected", kind: "video", label: "선택 원본", assetId: motionWorkflowSourceAssetId(recovered.id) }],
      edges: f.graph.edges.map((edge) => edge.to === "edit" && edge.input === "source" ? { ...edge, from: "selected" } : edge) };
    expect(prepareMotionWorkflowExecution(graph, "edit", state).sources).toEqual([recovered]);
  });
  it("새 upstream 결과가 같은 입력에서 만들어져도 이전 downstream을 현재 결과로 쓰지 않는다", () => {
    const f = completedSource(); const edit = prepareMotionWorkflowExecution(f.graph, "edit", f.state);
    const edited = makeJob("extend", { ...edit.fields }, { providerId: "234567890" });
    const prior = { ...f.state, jobs: [...f.state.jobs, edited], references: [...f.state.references, reference(edit, edited)] };
    expect(motionWorkflowJobForNode(f.graph, "edit", prior)?.id).toBe(edited.id);
    const newSource = { ...f.job, id: crypto.randomUUID(), providerId: "345678901", artifact: { ...f.job.artifact, hash: "sha256:" + "b".repeat(64), bytes: 32, mime: "video/mp4" as const, name: "new.mp4" } };
    const updated = { ...prior, jobs: [...prior.jobs, newSource], references: [...prior.references, reference(f.prepared, newSource)] };
    expect(motionWorkflowJobForNode(f.graph, "edit", updated)).toBeNull();
    expect(prepareMotionWorkflowExecution(f.graph, "edit", updated).fields.source_video_id).toBe(newSource.providerId);
  });
  it("로컬 자산 ID와 큰 공급자 숫자를 추정하거나 반올림하지 않는다", () => {
    const f = completedSource();
    expect(() => prepareMotionWorkflowExecution(f.graph, "edit", { ...f.state, jobs: [{ ...f.job, providerId: "18446744073709551615" }] })).toThrow("숫자 범위");
    const graph: MotionWorkflowDocument = { ...f.graph, nodes: [...f.graph.nodes, { id: "opaque", kind: "video", label: "임의 원본", assetId: "123456789" }], edges: f.graph.edges.map((edge) => edge.to === "edit" && edge.input === "source" ? { ...edge, from: "opaque" } : edge) };
    expect(() => prepareMotionWorkflowExecution(graph, "edit", f.state)).toThrow("원본 저장");
  });
  it("지원하지 않는 입력 포트와 작업을 생략하여 실행하지 않는다", () => {
    const graph = createMotionWorkflow();
    const withImage: MotionWorkflowDocument = { ...graph, nodes: [...graph.nodes, { id: "image", kind: "image", label: "이미지", assetId: "asset:image" }], edges: [...graph.edges, { id: "image-motion", from: "image", to: "motion", input: "image" }] };
    expect(() => prepareMotionWorkflowExecution(withImage, "motion", { scope, jobs: [], references: [] })).toThrow("생략하지 않고");
    const unsupported: MotionWorkflowDocument = { ...graph, nodes: graph.nodes.map((node) => node.kind === "generate" ? { ...node, operation: "clone-voice" } : node) };
    expect(() => prepareMotionWorkflowExecution(unsupported, "motion", { scope, jobs: [], references: [] })).toThrow("아직 지원");
  });
  it("다른 범위의 완료 기록과 변경한 입력 참조를 채택하지 않는다", () => {
    const f = completedSource();
    expect(motionWorkflowJobForNode(f.graph, "motion", { ...f.state, scope: motionScope("other", "motion-project", "fixture-not-a-real-key") })).toBeNull();
    const wrong = { ...f.state, references: f.state.references.map((entry) => ({ ...entry, jobFingerprint: "f".repeat(64) })) };
    expect(motionWorkflowJobForNode(f.graph, "motion", wrong)).toBeNull();
  });
  it("내보내기는 현재 검증 원본을 고르고 형식 변환을 주장하지 않는다", () => {
    const f = completedSource(createMotionWorkflow());
    const webm = { ...f.job, artifact: { hash: "sha256:" + "b".repeat(64), bytes: 64, mime: "video/webm" as const, name: "original.webm" } };
    const result = motionWorkflowExportSource(f.graph, "output", { ...f.state, jobs: [webm] });
    expect(result).toMatchObject({ job: { id: webm.id, artifact: { name: "original.webm" } }, requestedFormat: "mp4", formatMatches: false });
  });
  it("폼의 지시·원본을 바꾸면 다른 작업을 기존 흐름에 연결하지 않는다", () => {
    const f = completedSource(); const prepared = prepareMotionWorkflowExecution(f.graph, "edit", f.state);
    expect(() => assertMotionWorkflowSubmission(prepared, makeJob("extend", { ...prepared.fields, source_video_id: "9" }))).toThrow("실제 제작 입력");
    expect(() => assertMotionWorkflowSubmission(prepared, makeJob("extend", { ...prepared.fields, prompt: "다른 지시" }))).toThrow("실제 제작 입력");
  });
});

function boundaryFixture() {
  const f = completedSource(); const preparation = prepareMotionWorkflowExecution(f.graph, "edit", f.state);
  let graph = f.graph; let dirty = false; let saved: MotionWorkflowDocument | null = f.graph; let current = true;
  const readState = vi.fn(async () => f.state);
  const original = vi.fn(async () => ({ id: f.job.id, blob: new Blob(["original"]), name: "original.mp4" }));
  const bind = vi.fn(async (_reference: MotionWorkflowJobReference) => undefined);
  const boundary: MotionWorkflowSubmissionBoundary = { scope, preparation, current: () => current, draft: () => ({ graph, dirty }), stored: async () => saved, readState, original, bind };
  const job = makeJob("extend", { ...preparation.fields }, { state: "submission-unknown", providerId: undefined, artifact: undefined });
  return { ...f, preparation, boundary, bind, original, readState, submitted: job,
    change: (next: MotionWorkflowDocument) => { graph = next; }, changeSaved: (next: MotionWorkflowDocument) => { saved = next; },
    unsaved: () => { dirty = true; }, loseSaved: () => { saved = null; }, leave: () => { current = false; } };
}
describe("전송 직전의 흐름과 원본 재검증", () => {
  it("검증된 원본을 다시 읽은 뒤 실제 사전 작업 ID에 참조를 저장한다", async () => {
    const f = boundaryFixture(); await createMotionWorkflowSubmission(f.boundary)(f.submitted);
    expect(f.original).toHaveBeenCalledWith(f.job.id); expect(f.readState).toHaveBeenCalledTimes(2);
    expect(f.bind).toHaveBeenCalledWith(reference(f.preparation, f.submitted));
  });
  it.each(["edit", "logout"])("저장소 재조회 도중 %s 상태가 바뀌면 원본·참조에 접근하지 않는다", async (change) => {
    const f = boundaryFixture();
    const stored = async () => {
      const saved = await f.boundary.stored();
      if (change === "edit") f.unsaved(); else f.leave();
      return saved;
    };
    const submitted = createMotionWorkflowSubmission({ ...f.boundary, stored })(f.submitted);
    if (change === "edit") await expect(submitted).rejects.toThrow("흐름");
    else await expect(submitted).rejects.toMatchObject({ name: "AbortError" });
    expect(f.original).not.toHaveBeenCalled(); expect(f.bind).not.toHaveBeenCalled();
  });
  it("참조 저장 뒤 SQLite 재조회가 실패하면 전송을 허용하지 않는다", async () => {
    const f = boundaryFixture();
    const stored = async () => {
      if (f.bind.mock.calls.length) throw new Error("저장소 읽기 실패");
      return f.boundary.stored();
    };
    await expect(createMotionWorkflowSubmission({ ...f.boundary, stored })(f.submitted)).rejects.toThrow("저장소 읽기 실패");
    expect(f.bind).toHaveBeenCalledOnce();
  });
  it.each(["dirty", "missing", "changed", "stored-changed"])("%s 흐름은 참조 저장 전에 중단한다", async (reason) => {
    const f = boundaryFixture();
    if (reason === "dirty") f.unsaved(); else if (reason === "missing") f.loseSaved();
    else {
      const changed: MotionWorkflowDocument = { ...f.graph, nodes: f.graph.nodes.map((node) => node.kind === "prompt" ? { ...node, text: "새 지시" } : node) };
      if (reason === "stored-changed") f.changeSaved(changed); else f.change(changed);
    }
    await expect(createMotionWorkflowSubmission(f.boundary)(f.submitted)).rejects.toThrow("흐름"); expect(f.bind).not.toHaveBeenCalled();
  });
  it("원본을 읽는 동안 계정·연결이 바뀌면 늦은 결과를 채택하지 않는다", async () => {
    const f = boundaryFixture(); f.original.mockImplementationOnce(async () => { f.leave(); return { id: f.job.id, blob: new Blob(["old"]), name: "old.mp4" }; });
    await expect(createMotionWorkflowSubmission(f.boundary)(f.submitted)).rejects.toMatchObject({ name: "AbortError" });
    expect(f.bind).not.toHaveBeenCalled();
  });
  it("원본 검증 뒤 앞 단계의 새 결과가 생기면 기존 원본으로 접수하지 않는다", async () => {
    const f = boundaryFixture(); const newer = { ...f.job, id: crypto.randomUUID(), providerId: "987654321" };
    f.readState.mockResolvedValueOnce(f.state).mockResolvedValueOnce({ ...f.state, jobs: [...f.state.jobs, newer], references: [...f.state.references, reference(f.prepared, newer)] });
    await expect(createMotionWorkflowSubmission(f.boundary)(f.submitted)).rejects.toThrow("앞 단계"); expect(f.bind).not.toHaveBeenCalled();
  });
  it("CAS 원본 조회 실패와 참조 저장 실패를 완료로 바꾸지 않는다", async () => {
    const f = boundaryFixture(); f.original.mockRejectedValueOnce(new Error("CAS hash mismatch"));
    await expect(verifyMotionWorkflowPreparation(f.boundary)).rejects.toThrow("CAS hash"); expect(f.bind).not.toHaveBeenCalled();
    f.bind.mockRejectedValueOnce(new Error("reference unavailable"));
    await expect(createMotionWorkflowSubmission(f.boundary)(f.submitted)).rejects.toThrow("reference unavailable");
  });
  it("참조 저장 중 흐름 변경도 POST 이전 단계에서 중단한다", async () => {
    const f = boundaryFixture(); f.bind.mockImplementationOnce(async () => { f.unsaved(); });
    await expect(createMotionWorkflowSubmission(f.boundary)(f.submitted)).rejects.toThrow("흐름");
  });
});

function repositoryFixture() {
  const records = new Map<string, string>();
  const metadata: StudioAsyncKeyValueStore = { get: vi.fn(async (key) => records.get(key) ?? null), set: vi.fn(async (key, value) => { records.set(key, value); }), delete: vi.fn(async (key) => { records.delete(key); }) };
  const repository = createMotionProductionRepository({ acquireMetadata: async () => metadata });
  const graph = createMotionWorkflow(); const prepared = prepareMotionWorkflowExecution(graph, "motion", { scope, jobs: [], references: [] });
  const job = makeJob("text-to-video", { ...prepared.fields }, { state: "submission-unknown", providerId: undefined, artifact: undefined });
  return { records, metadata, repository, graph, prepared, job, reference: reference(prepared, job) };
}
describe("기존 제작 원장과 별도 실행 참조 인덱스", () => {
  it("strict 작업 직렬화는 확장하지 않고 기존 원장을 그대로 읽는다", async () => {
    const f = repositoryFixture(); await f.repository.upsert(scope, f.job);
    await f.repository.bindWorkflowReference(scope, f.reference);
    const ledger = [...f.records].find(([key]) => key.startsWith("jobs:"))?.[1];
    expect(ledger).toBeDefined(); expect(JSON.parse(ledger ?? "{}").jobs[0]).toEqual(motionJobSchema.parse(f.job));
    expect(ledger).not.toContain("workflowId"); expect(JSON.stringify([...f.records])).not.toContain("fixture-not-a-real-key");
    expect(await f.repository.listWorkflowReferences(scope)).toEqual([f.reference]);
  });
  it("사전 기록 없는 참조·다른 범위·변경된 참조를 거절한다", async () => {
    const f = repositoryFixture(); await expect(f.repository.bindWorkflowReference(scope, f.reference)).rejects.toThrow("접수 전");
    await f.repository.upsert(scope, f.job); await f.repository.bindWorkflowReference(scope, f.reference);
    await expect(f.repository.bindWorkflowReference(scope, { ...f.reference, nodeId: "another" })).rejects.toThrow("바꿀 수");
    expect(await f.repository.listWorkflowReferences(motionScope("another", "motion-project", "fixture-not-a-real-key"))).toEqual([]);
  });
  it.each(["queued", "running", "ready"] as const)("다른 탭의 같은 단계 %s 작업에 추가 접수를 연결하지 않는다", async (state) => {
    const f = repositoryFixture(); await f.repository.upsert(scope, f.job); await f.repository.bindWorkflowReference(scope, f.reference);
    await f.repository.upsert(scope, { ...f.job, state, providerId: "111" });
    const another = makeJob("text-to-video", { ...f.prepared.fields, duration: "8" }, { state: "submission-unknown", providerId: undefined, artifact: undefined });
    expect(another.fingerprint).not.toBe(f.job.fingerprint); await f.repository.upsert(scope, another);
    await expect(f.repository.bindWorkflowReference(scope, reference(f.prepared, another))).rejects.toThrow("진행 중");
  });
  it("64개 원장 한도를 넘겨도 기존 작업·참조를 자동 삭제하지 않는다", async () => {
    const f = repositoryFixture();
    for (let index = 0; index < 64; index += 1) {
      const job = { ...f.job, id: crypto.randomUUID() };
      await f.repository.upsert(scope, job);
      await f.repository.bindWorkflowReference(scope, { ...f.reference, nodeId: "node-" + index, jobId: job.id });
      await f.repository.upsert(scope, { ...job, state: "rejected" });
    }
    const before = [...f.records];
    await expect(f.repository.upsert(scope, f.job)).rejects.toThrow();
    expect([...f.records]).toEqual(before);
    expect(await f.repository.list(scope)).toHaveLength(64);
    expect(await f.repository.listWorkflowReferences(scope)).toHaveLength(64);
  });
  it("손상된 참조를 초기화하거나 기존 제작 원장을 덮어쓰지 않는다", async () => {
    const f = repositoryFixture(); await f.repository.upsert(scope, f.job); await f.repository.bindWorkflowReference(scope, f.reference);
    const key = [...f.records.keys()].find((entry) => entry.startsWith("workflow-references:"));
    if (!key) throw new Error("missing index"); f.records.set(key, "broken reference");
    await expect(f.repository.listWorkflowReferences(scope)).rejects.toThrow();
    expect(f.records.get(key)).toBe("broken reference"); expect(await f.repository.list(scope)).toEqual([motionJobSchema.parse(f.job)]);
  });
  it("참조 쓰기와 재읽기를 확인하기 전에는 실제 POST를 보내지 않는다", async () => {
    const f = repositoryFixture(); const calls: string[] = [];
    const submit = vi.fn(async () => { calls.push("post"); expect(await f.repository.listWorkflowReferences(scope)).toHaveLength(1); return { id: "111", kind: "video" as const }; });
    const manager = createMotionProductionManager({ ownerId: "owner", scope, apiKey: "fixture-not-a-real-key", isCurrent: () => true, currentOwner: () => "owner", repository: f.repository, submit, lock: async (_scope, run) => run() });
    await manager.initialize();
    await manager.start({ operation: "text-to-video", payload: f.job.payload, costConfirmed: true, beforeSubmit: async (job) => { await f.repository.bindWorkflowReference(scope, reference(f.prepared, job)); calls.push("bound"); } });
    expect(calls).toEqual(["bound", "post"]); expect(manager.getSnapshot().jobs[0]?.state).toBe("queued");
  });
  it("사전 기록 쓰기 뒤 재읽기만 실패해도 미전송을 확정하고 다음 시도를 허용한다", async () => {
    const f = repositoryFixture(); let failFirstReadback = true;
    vi.mocked(f.metadata.get).mockImplementation(async (key) => {
      if (failFirstReadback && key.startsWith("jobs:") && f.records.has(key)) {
        failFirstReadback = false;
        throw new Error("temporary readback failure");
      }
      return f.records.get(key) ?? null;
    });
    const submit = vi.fn(async () => ({ id: "111", kind: "video" as const }));
    const manager = createMotionProductionManager({ ownerId: "owner", scope, apiKey: "fixture-not-a-real-key", isCurrent: () => true, currentOwner: () => "owner", repository: f.repository, submit, lock: async (_scope, run) => run() });
    const beforeSubmit = vi.fn((job: MotionJob) => f.repository.bindWorkflowReference(scope, reference(f.prepared, job)));
    const input = { operation: "text-to-video" as const, payload: f.job.payload, costConfirmed: true, beforeSubmit };
    await manager.initialize(); await manager.start(input);
    expect(failFirstReadback).toBe(false); expect(submit).not.toHaveBeenCalled(); expect(beforeSubmit).not.toHaveBeenCalled();
    expect((await f.repository.list(scope)).map((job) => job.state)).toEqual(["rejected"]);
    expect(await f.repository.listWorkflowReferences(scope)).toEqual([]);
    await manager.start(input);
    expect(submit).toHaveBeenCalledTimes(1); expect(beforeSubmit).toHaveBeenCalledTimes(1);
    expect((await f.repository.list(scope)).map((job) => job.state)).toEqual(["rejected", "queued"]);
    expect(await f.repository.listWorkflowReferences(scope)).toHaveLength(1);
  });
  it("같은 노드의 설정을 바꿔도 활성 작업이 있으면 두 번째 유료 POST를 막는다", async () => {
    const f = repositoryFixture(); const submit = vi.fn(async () => ({ id: "111", kind: "video" as const }));
    const manager = createMotionProductionManager({ ownerId: "owner", scope, apiKey: "fixture-not-a-real-key", isCurrent: () => true, currentOwner: () => "owner", repository: f.repository, submit, lock: async (_scope, run) => run() });
    const beforeSubmit = (job: MotionJob) => f.repository.bindWorkflowReference(scope, reference(f.prepared, job));
    await manager.initialize();
    await manager.start({ operation: "text-to-video", payload: f.job.payload, costConfirmed: true, beforeSubmit });
    const changed = buildMotionPayload("text-to-video", { ...initialMotionFields("text-to-video"), ...f.prepared.fields, duration: "8" });
    await manager.start({ operation: "text-to-video", payload: changed, costConfirmed: true, beforeSubmit });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(manager.getSnapshot().jobs.map((job) => job.state)).toEqual(["queued", "rejected"]);
    expect(await f.repository.listWorkflowReferences(scope)).toHaveLength(1);
  });
  it.each(["write", "readback"])("참조 %s 실패는 미전송 거절로 남기고 과금 요청을 보내지 않는다", async (failure) => {
    const f = repositoryFixture();
    if (failure === "write") vi.mocked(f.metadata.set).mockImplementation(async (key, value) => { if (key.startsWith("workflow-references:")) throw new Error("full"); f.records.set(key, value); });
    else vi.mocked(f.metadata.get).mockImplementation(async (key) => key.startsWith("workflow-references:") ? null : f.records.get(key) ?? null);
    const submit = vi.fn(async () => ({ id: "111", kind: "video" as const }));
    const manager = createMotionProductionManager({ ownerId: "owner", scope, apiKey: "fixture-not-a-real-key", isCurrent: () => true, currentOwner: () => "owner", repository: f.repository, submit, lock: async (_scope, run) => run() });
    await manager.initialize(); await manager.start({ operation: "text-to-video", payload: f.job.payload, costConfirmed: true, beforeSubmit: (job) => f.repository.bindWorkflowReference(scope, reference(f.prepared, job)) });
    expect(submit).not.toHaveBeenCalled(); expect(manager.getSnapshot().jobs[0]?.state).toBe("rejected");
  });
  it("응답 유실 후 재열기·재클릭은 새 POST 없이 기존 ID 조회로 복구한다", async () => {
    const f = repositoryFixture(); const submit = vi.fn(async (): Promise<{ id: string; kind: "video" }> => { throw new Error("connection lost"); });
    const read = vi.fn(async (id: string) => ({ id, kind: "video" as const, state: "succeeded" as const }));
    const options = { ownerId: "owner", scope, apiKey: "fixture-not-a-real-key", isCurrent: () => true, currentOwner: () => "owner", repository: f.repository, submit, read, lock: async <T,>(_scope: string, run: () => Promise<T>) => run() };
    const first = createMotionProductionManager(options); await first.initialize();
    const input = { operation: "text-to-video" as const, payload: f.job.payload, costConfirmed: true, beforeSubmit: (job: MotionJob) => f.repository.bindWorkflowReference(scope, reference(f.prepared, job)) };
    await first.start(input); first.dispose();
    const reopened = createMotionProductionManager(options); await reopened.initialize(); await reopened.start(input);
    expect(submit).toHaveBeenCalledTimes(1);
    const pending = reopened.getSnapshot().jobs[0]; if (!pending) throw new Error("missing pending job");
    expect(pending.state).toBe("submission-unknown"); expect(await f.repository.listWorkflowReferences(scope)).toHaveLength(1);
    await reopened.recover(pending.id, "7654321"); expect(read).toHaveBeenCalledTimes(1); expect(submit).toHaveBeenCalledTimes(1);
    expect(reopened.getSnapshot().jobs[0]).toMatchObject({ state: "ready", recovered: true, providerId: "7654321" });
  });
});
