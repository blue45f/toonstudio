import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { ScenarioNodeDispatchResponse, ScenarioNodeProjectResponse } from "@toonstudio/contracts/scenario-node-pipeline";
import { describe, expect, it, vi } from "vitest";

import { StudioScenarioNodeService } from "./studio-scenario-node.service";
import { ScenarioProjectConflict, type ScenarioProjectRepository } from "./studio-scenario-project.repository";
import { StudioScenarioRuntimeGateway, validateScenarioRuntimeBaseUrl } from "./studio-scenario-runtime-gateway";
import { readScenarioRuntimeJson } from "./studio-scenario-runtime-network";

const SCRIPT = "S#1. 중앙역 (낮)\n주은: 원고를 지켜.\n\nS#2. 열차 (노을)\n도윤: 함께 가자.\n\nS#3. 광장 (낮)\n주은: 이 대사를 바꾸지 마.";
const env = { NODE_ENV: "production", STUDIO_COMFYUI_API_URL: "https://comfy.example.com", STUDIO_INTERNAL_LLM_URL: "https://llm.example.com", STUDIO_INTERNAL_T2V_URL: "https://video.example.com" };
function fixture() {
  const projects = new Map<string, ScenarioNodeProjectResponse>();
  const jobs = new Map<string, { hash: string; receipt: ScenarioNodeDispatchResponse }>();
  const repository: ScenarioProjectRepository = {
    ready: vi.fn(async () => {}),
    get: vi.fn(async (user, id) => projects.get(`${user}:${id}`) ?? null),
    list: vi.fn(async () => ({ projects: [] })),
    save: vi.fn(async (user, graph, revision) => {
      const key = `${user}:${graph.projectId}`; const old = projects.get(key);
      if ((old?.revision ?? 0) !== revision) throw new ScenarioProjectConflict("revision-conflict");
      const saved = { graph, revision: revision + 1, updatedAtIso: new Date().toISOString() }; projects.set(key, saved); return saved;
    }),
    claimDispatch: vi.fn(async (input) => {
      const key = `${input.userId}:${input.keyHash}`; const old = jobs.get(key);
      if (old) { if (old.hash !== input.requestHash) throw new ScenarioProjectConflict("key-reused"); return { ...old.receipt, replayed: true }; }
      const receipt: ScenarioNodeDispatchResponse = { requestId: `request-${jobs.size}`, state: "submitting", promptId: null, origin: null, replayed: false, receiptStored: true };
      jobs.set(key, { hash: input.requestHash, receipt }); return receipt;
    }),
    completeDispatch: vi.fn(async (_user, id, result) => {
      const job = [...jobs.values()].find((item) => item.receipt.requestId === id); if (!job) throw new Error("missing fixture job");
      job.receipt = { ...job.receipt, state: result ? "accepted" : "unknown", promptId: result?.promptId ?? null, origin: result?.origin ?? null }; return job.receipt;
    }),
    getDispatch: vi.fn(async (_user, id) => [...jobs.values()].find((item) => item.receipt.requestId === id)?.receipt ?? null),
  };
  const gateway = new StudioScenarioRuntimeGateway();
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith("/object_info")) return Response.json({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [["toonstudio_webtoon_xl_base.safetensors"]] } } } });
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "studio-llm-instruct" }] });
    if (url.endsWith("/prompt")) return Response.json({ prompt_id: "comfy-job-7788" });
    return Response.json({ system: { os: "linux" } });
  });
  gateway.setFetchForTesting(fetch);
  return { service: new StudioScenarioNodeService(repository, gateway), repository, gateway, fetch };
}

/** 저장 경쟁과 재시작 보존은 별도 실제 Postgres suite에서 검사한다. 이 파일은 서비스 경계를 격리한다. */
describe("시나리오 서비스의 검증·편집·실행 계약", () => {
  it("원본의 다섯 모듈 흐름을 유지하며 씬 격리와 리테이크 기록을 보존한다", async () => {
    const { service } = fixture();
    await expect(service.parseScenario("owner", { title: "빈 원고", rawScenarioText: " " })).rejects.toBeInstanceOf(BadRequestException);
    const parsed = await service.parseScenario("owner", { title: "열차", rawScenarioText: SCRIPT, genre: "modern-thriller" });
    expect(parsed.graph.scenes).toHaveLength(3); expect(parsed.yieldMetrics.totalPlannedTakes).toBe(3);
    await expect(service.chatEditScene("other", { projectId: parsed.graph.projectId, expectedRevision: 1, chatInstruction: "3씬 밤으로" })).rejects.toBeInstanceOf(NotFoundException);
    const edited = await service.chatEditScene("owner", { projectId: parsed.graph.projectId, expectedRevision: 1, chatInstruction: "3씬 밤으로 어둡고 불안하게" });
    expect(edited.untouchedSceneNumbers).toEqual([1, 2]); expect(edited.graph.scenes[2]?.timeOfDay).toBe("night");
    expect(edited.graph.scenes[2]?.mood).toBe("uneasy-dark"); expect(edited.graph.scenes[2]?.dialogues[0]?.line).toBe("이 대사를 바꾸지 마.");
    const writer = await service.batchGenerateWriterBeats("owner", { projectId: parsed.graph.projectId, expectedRevision: 2, customToneProfile: { id: "custom-noir", fileName: "cinema.ton", labelKo: "누아르", sentenceCadence: "concise-hardboiled", endingRegister: "plain-narrative", sensoryDensity: 0.88, signatureDirectivesKo: "조명 대비" } });
    expect(writer.appliedToneProfile.fileName).toBe("cinema.ton");
    const conti = await service.batchGenerateContiCuts("owner", { projectId: parsed.graph.projectId, expectedRevision: 3, cameraRule: "extreme-closeup" });
    expect(conti.comfyWorkflowJson).toContain("CheckpointLoaderSimple");
    const appended = await service.manageDirectorShotRetake("owner", { projectId: parsed.graph.projectId, expectedRevision: 4, shotId: "scene-3-shot-1", action: "append", variationNoteKo: "카메라 흔들림 억제" });
    expect(appended.graph.scenes[2]?.shots[0]?.retakes).toHaveLength(3); expect(appended.yieldMetrics.totalPlannedTakes).toBe(5);
    const selected = await service.manageDirectorShotRetake("owner", { projectId: parsed.graph.projectId, expectedRevision: 5, shotId: "scene-3-shot-1", action: "select", versionIndex: 0 });
    expect(selected.graph.scenes[2]?.shots[0]?.activeRetakeIndex).toBe(0);
    expect(selected.graph.sourceText).toBe(SCRIPT);
  });

  it("사용자 문체를 파싱과 씬 편집에도 적용하고 저장한다", async () => {
    const { service } = fixture();
    const customToneProfile = { id: "custom-local-tone", fileName: "my-style.ton", labelKo: "내 문체", sentenceCadence: "concise-hardboiled", endingRegister: "plain-narrative", sensoryDensity: 0.8, signatureDirectivesKo: "고유한 빛과 그림자를 묘사" };
    const parsed = await service.parseScenario("owner", { rawScenarioText: SCRIPT, toneProfileId: customToneProfile.id, customToneProfile });
    expect(parsed.graph.scenes[0]?.beats[0]?.toneProfileId).toBe(customToneProfile.id);
    expect(parsed.graph.scenes[0]?.beats[0]?.generatedProse).toContain(customToneProfile.signatureDirectivesKo);
    const updatedTone = { ...customToneProfile, id: "custom-second-tone", signatureDirectivesKo: "새 문체로 어두운 빛을 묘사" };
    const edited = await service.chatEditScene("owner", { projectId: parsed.graph.projectId, expectedRevision: 1, chatInstruction: "1씬 밤으로", toneProfileId: updatedTone.id, customToneProfile: updatedTone });
    expect(edited.revision).toBe(2);
    expect(edited.graph.scenes[0]?.beats[0]?.generatedProse).toContain(updatedTone.signatureDirectivesKo);
    expect(edited.graph.scenes[1]).toEqual(parsed.graph.scenes[1]);
    expect((await service.getProject("owner", parsed.graph.projectId)).graph).toEqual(edited.graph);
    expect(edited.graph.sourceText).toBe(SCRIPT);
  });
  it("없는 문체와 선택 ID가 다른 사용자 문체는 기본 문체로 대체하거나 저장하지 않는다", async () => {
    const { service, repository } = fixture();
    const customToneProfile = { id: "custom-local-tone", fileName: "my-style.ton", labelKo: "내 문체", sentenceCadence: "concise-hardboiled", endingRegister: "plain-narrative", sensoryDensity: 0.8, signatureDirectivesKo: "고유한 문체 지침" };
    await expect(service.parseScenario("owner", { rawScenarioText: SCRIPT, toneProfileId: "missing-profile" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.parseScenario("owner", { rawScenarioText: SCRIPT, toneProfileId: "other-profile", customToneProfile })).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.save).not.toHaveBeenCalled();
    const saved = await service.parseScenario("owner", { rawScenarioText: SCRIPT });
    const mutation = { projectId: saved.graph.projectId, expectedRevision: 1, toneProfileId: "other-profile", customToneProfile };
    await expect(service.chatEditScene("owner", { ...mutation, chatInstruction: "1씬 밤으로" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.batchGenerateWriterBeats("owner", mutation)).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it("잘못된 문자열 숫자·계정 주입·ID 불일치·stale revision은 저장하지 않는다", async () => {
    const { service, repository } = fixture(); const saved = await service.parseScenario("owner", { rawScenarioText: SCRIPT });
    await expect(service.manageDirectorShotRetake("owner", { projectId: saved.graph.projectId, expectedRevision: 1, shotId: "scene-1-shot-1", action: "select", versionIndex: "NaN" })).rejects.toBeInstanceOf(BadRequestException);
    expect(() => service.saveProject("owner", saved.graph.projectId, { graph: saved.graph, expectedRevision: 1, ownerUserId: "other" })).toThrow(BadRequestException);
    expect(() => service.saveProject("owner", "other-project", { graph: saved.graph, expectedRevision: 1 })).toThrow(BadRequestException);
    await expect(service.saveProject("owner", saved.graph.projectId, { graph: { ...saved.graph, title: "새 제목" }, expectedRevision: 0 })).rejects.toBeInstanceOf(ConflictException);
    expect(repository.save).toHaveBeenCalledTimes(2);
  });
  it("DB가 없으면 메모리 저장으로 성공을 가장하지 않는다", async () => {
    const { service, repository } = fixture(); vi.mocked(repository.ready).mockRejectedValue(new Error("private-db-secret"));
    await expect(service.parseScenario("owner", { rawScenarioText: SCRIPT })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(repository.save).not.toHaveBeenCalled();
  });
  it("설정된 세 런타임의 상태·모델을 읽고 멱등키 재시도는 생성 POST를 한 번만 보낸다", async () => {
    const { service, fetch } = fixture();
    const status = await service.runtimeStatus(env); expect(status.endpoints).toHaveLength(3);
    expect(status.endpoints[0]?.discoveredModels).toEqual(["toonstudio_webtoon_xl_base.safetensors"]);
    expect(status.endpoints[1]?.discoveredModels).toEqual(["studio-llm-instruct"]);
    const saved = await service.parseScenario("owner", { rawScenarioText: SCRIPT }); const input = { projectId: saved.graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1" };
    const a = await service.dispatchComfyContiWorkflow("owner", input, "same-key-123", undefined, env);
    const b = await service.dispatchComfyContiWorkflow("owner", input, "same-key-123", undefined, env);
    expect(a).toMatchObject({ state: "accepted", promptId: "comfy-job-7788", receiptStored: true }); expect(b.replayed).toBe(true);
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/prompt"))).toHaveLength(1);
    await expect(service.dispatchComfyContiWorkflow("owner", { ...input, cutId: "scene-2-cut-1" }, "same-key-123", undefined, env)).rejects.toBeInstanceOf(ConflictException);
  });
  it("없는 컷은 첫 컷으로 대체 제출하지 않는다", async () => {
    const { service, repository, fetch } = fixture(); const saved = await service.parseScenario("owner", { rawScenarioText: SCRIPT });
    await expect(service.dispatchComfyContiWorkflow("owner", { projectId: saved.graph.projectId, expectedRevision: 1, cutId: "missing" }, "cut-key-123", undefined, env)).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.claimDispatch).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("제공자 timeout·취소 이후 같은 키는 모호한 상태를 재제출하지 않는다", async () => {
    const { service, gateway } = fixture(); const submit = vi.spyOn(gateway, "submitComfyWorkflow").mockRejectedValue(new Error("timeout"));
    const saved = await service.parseScenario("owner", { rawScenarioText: SCRIPT }); const input = { projectId: saved.graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1" };
    expect((await service.dispatchComfyContiWorkflow("owner", input, "uncertain-key", undefined, env)).state).toBe("unknown");
    expect((await service.dispatchComfyContiWorkflow("owner", input, "uncertain-key", undefined, env)).state).toBe("unknown"); expect(submit).toHaveBeenCalledTimes(1);
  });
  it("실제 응답 후 DB 저장이 실패해도 제공자 영수증은 반환하고 미저장 상태를 표시한다", async () => {
    const { service, repository } = fixture(); vi.mocked(repository.completeDispatch).mockRejectedValue(new Error("db down"));
    const saved = await service.parseScenario("owner", { rawScenarioText: SCRIPT });
    const result = await service.dispatchComfyContiWorkflow("owner", { projectId: saved.graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1" }, "receipt-key", undefined, env);
    expect(result).toMatchObject({ state: "accepted", promptId: "comfy-job-7788", receiptStored: false });
  });
  it("이미 취소된 요청은 생성도 영수증 claim도 시작하지 않는다", async () => {
    const { service, repository, fetch } = fixture(); const saved = await service.parseScenario("owner", { rawScenarioText: SCRIPT });
    const abort = new AbortController(); abort.abort();
    await expect(service.dispatchComfyContiWorkflow("owner", { projectId: saved.graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1" }, "cancel-key", abort.signal, env)).rejects.toMatchObject({ name: "AbortError" });
    expect(repository.claimDispatch).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
});

describe("시나리오 런타임의 URL·응답 경계", () => {
  it.each(["https://127.0.0.2", "https://localhost.", "https://[::ffff:127.0.0.1]", "https://169.254.169.254", "https://10.1.1.1", "https://[fc00::1]", "https://service.internal", "https://u:p@comfy.example.com", "https://comfy.example.com/?key=x"])("운영의 비공개·자격정보 URL %s를 차단한다", (url) => {
    expect(() => validateScenarioRuntimeBaseUrl(url, { NODE_ENV: "production", STUDIO_ALLOW_LOCAL_INFERENCE: "true" })).toThrow(BadRequestException);
  });
  it("정상 fd.* 도메인은 허용하고 loopback은 명시 개발 설정에서만 허용한다", () => {
    expect(validateScenarioRuntimeBaseUrl("https://fd.example.com", { NODE_ENV: "production" })).toBe("https://fd.example.com");
    expect(() => validateScenarioRuntimeBaseUrl("http://localhost:8188", { NODE_ENV: "development" })).toThrow();
    expect(validateScenarioRuntimeBaseUrl("http://localhost:8188/", { NODE_ENV: "development", STUDIO_ALLOW_LOCAL_INFERENCE: "true" })).toBe("http://localhost:8188");
  });
  it("Content-Length 없는 한글 응답도 UTF-8 2MiB에서 중단한다", async () => {
    await expect(readScenarioRuntimeJson(Response.json({ value: "가".repeat(800_000) }))).rejects.toThrow("response-too-large");
  });
  it("거짓 길이·불완전 JSON·상한 초과 스트림을 거절하고 초과 스트림을 취소한다", async () => {
    await expect(readScenarioRuntimeJson(new Response("{}", { headers: { "content-length": "1" } }))).rejects.toThrow("response-incomplete");
    await expect(readScenarioRuntimeJson(new Response("{"))).rejects.toThrow();
    const cancel = vi.fn(); const stream = new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(new Uint8Array(1_100_000)); }, cancel });
    await expect(readScenarioRuntimeJson(new Response(stream))).rejects.toThrow("response-too-large"); expect(cancel).toHaveBeenCalledTimes(1);
  });
  it("기본 media cloud 주소를 지원하지 않는 T2V/Comfy 서버로 임의 사용하지 않는다", async () => {
    const { gateway, fetch } = fixture(); const results = await gateway.probeAllConfiguredRuntimes({ STUDIO_MEDIA_CLOUD_API_URL: "https://media.example.com" });
    expect(results.every((item) => !item.configured)).toBe(true); expect(fetch).not.toHaveBeenCalled();
  });
  it("ComfyUI 커스텀 노드 템플릿 준비 상태를 점검하고 미설치 노드는 제출 전에 차단하며 설치 시 통과한다", async () => {
    const { service, gateway, fetch } = fixture();
    const saved = await service.parseScenario("owner", { rawScenarioText: SCRIPT });
    const missingRes = await service.dispatchComfyContiWorkflow(
      "owner",
      { projectId: saved.graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1", templateId: "controlnet-lineart" },
      "cn-missing-key",
      undefined,
      env,
    );
    expect(missingRes.state).toBe("unknown");
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/prompt"))).toHaveLength(0);

    gateway.setFetchForTesting(
      vi.fn(async (url: string) => {
        if (url.endsWith("/object_info")) {
          return Response.json({
            CheckpointLoaderSimple: { input: { required: { ckpt_name: [["toonstudio_webtoon_xl_base.safetensors"]] } } },
            CLIPTextEncode: {},
            EmptyLatentImage: {},
            KSampler: {},
            VAEDecode: {},
            SaveImage: {},
            LoadImage: { input: { required: { image: [["guide.png"]] } } },
            ControlNetLoader: { input: { required: { control_net_name: [["cn_lineart_xl.safetensors"]] } } },
            LineArtPreprocessor: {},
            ControlNetApplyAdvanced: {},
            UNETLoader: { input: { required: { unet_name: [["wan2.2_ti2v_5B_fp16.safetensors"]] } } },
            CLIPLoader: {},
            VAELoader: {},
            Wan22ImageToVideoLatent: {},
            ModelSamplingSD3: {},
            SaveWEBM: {},
          });
        }
        if (url.endsWith("/prompt")) return Response.json({ prompt_id: "comfy-custom-9901" });
        return Response.json({});
      }),
    );

    const status = await service.runtimeStatus(env);
    expect(status.endpoints[0]?.controlNetModels).toEqual(["cn_lineart_xl.safetensors"]);
    expect(status.endpoints[0]?.wanUnetModels).toEqual(["wan2.2_ti2v_5B_fp16.safetensors"]);
    expect(status.endpoints[0]?.comfyTemplates?.["controlnet-lineart"].ready).toBe(true);
    expect(status.endpoints[0]?.comfyTemplates?.["wanvideo-i2v"].ready).toBe(true);
    expect(status.endpoints[0]?.comfyTemplates?.["ipadapter-faceid"].ready).toBe(false);

    const cnAccepted = await service.dispatchComfyContiWorkflow(
      "owner",
      { projectId: saved.graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1", templateId: "controlnet-lineart" },
      "cn-ready-key",
      undefined,
      env,
    );
    expect(cnAccepted).toMatchObject({ state: "accepted", promptId: "comfy-custom-9901" });

    const wanAccepted = await service.dispatchComfyContiWorkflow(
      "owner",
      { projectId: saved.graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1", templateId: "wanvideo-i2v" },
      "wan-ready-key",
      undefined,
      env,
    );
    expect(wanAccepted).toMatchObject({ state: "accepted", promptId: "comfy-custom-9901" });
  });
  it("서버 이미지 업로드는 현재 원고 소유권과 revision을 확인하고 덮어쓰기를 막는다", async () => {
    const { service, gateway } = fixture();
    const saved = await service.parseScenario("owner", { title: "업로드", rawScenarioText: SCRIPT });
    const upload = vi.spyOn(gateway, "uploadComfyInputImage").mockResolvedValue({ savedName: "guide_nonce.png", mime: "image/png", width: 2, height: 2, origin: env.STUDIO_COMFYUI_API_URL });
    const input = { projectId: saved.graph.projectId, expectedRevision: saved.revision, fileName: "guide.png", imageBase64: "AQID" };
    await expect(service.uploadComfyInputImage("other", input, undefined, env)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.uploadComfyInputImage("owner", { ...input, expectedRevision: saved.revision + 1 }, undefined, env)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.uploadComfyInputImage("owner", { ...input, imageBase64: "AB==" }, undefined, env)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.uploadComfyInputImage("owner", { ...input, overwrite: true }, undefined, env)).rejects.toBeInstanceOf(BadRequestException);
    expect(upload).not.toHaveBeenCalled();
    const signal = new AbortController().signal;
    await expect(service.uploadComfyInputImage("owner", input, signal, env)).resolves.toMatchObject({ savedName: "guide_nonce.png" });
    expect(upload).toHaveBeenCalledWith({ bytes: Buffer.from([1, 2, 3]), rawFileName: "guide.png", overwrite: false }, env, signal);
  });
  it("ComfyUI /upload/image 업로드 시 래스터 헤더와 응답 파일명을 검증한다", async () => {
    const { gateway } = fixture();
    const validPng = new Uint8Array(
      Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGP4z8DwH4QZYAwAR8oH+WdZbrcAAAAASUVORK5CYII=", "base64"),
    );

    await expect(
      gateway.uploadComfyInputImage({ bytes: new TextEncoder().encode("not-a-png"), rawFileName: "fake.png" }, env),
    ).rejects.toBeInstanceOf(BadRequestException);

    let uploadedForm: FormData | null = null;
    gateway.setFetchForTesting(
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/upload/image")) {
          uploadedForm = (init?.body as FormData) ?? null;
          return Response.json({ name: "jueun_sheet_ab12cd34.png", subfolder: "", type: "input" });
        }
        return Response.json({});
      }),
    );

    const ok = await gateway.uploadComfyInputImage(
      { bytes: validPng, rawFileName: "jueun_sheet (정면).png", uniqueTag: "ab12cd34" },
      env,
    );
    expect(ok).toEqual({
      savedName: "jueun_sheet_ab12cd34.png",
      mime: "image/png",
      width: 2,
      height: 2,
      origin: "https://comfy.example.com",
    });
    expect(uploadedForm?.get("type")).toBe("input");
    expect(uploadedForm?.get("overwrite")).toBe("false");

    gateway.setFetchForTesting(
      vi.fn(async () => Response.json({ name: "../escape.png", subfolder: "nested" })),
    );
    await expect(
      gateway.uploadComfyInputImage({ bytes: validPng, rawFileName: "ok.png" }, env),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
