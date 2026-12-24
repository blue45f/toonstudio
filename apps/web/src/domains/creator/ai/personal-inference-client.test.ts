import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GenerativeAiOffError, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import {
  cancelPersonalInferenceJob,
  downloadPersonalInferenceArtifact,
  isPersonalInferenceRequestPath,
  listPersonalInferenceJobs,
  lookupPersonalInferenceJob,
  PersonalInferenceError,
  submitPersonalInferenceJob,
  uploadPersonalInferenceAsset,
  validatePersonalInferenceJob,
  type PersonalInferenceRequest,
} from "./personal-inference-client";

vi.mock("@/shared/ai/unified-ai-settings", async (original) => ({
  ...await original<typeof import("@/shared/ai/unified-ai-settings")>(),
  getUnifiedAiAuxSettings: () => ({ creatorRuntimeBaseUrl: "https://runtime.example", creatorRuntimeToken: "token", creatorRuntimeOwner: "owner" }),
}));

describe("personal inference request path", () => {
  it("accepts only bounded absolute API segments", () => {
    expect(isPersonalInferenceRequestPath("/capabilities")).toBe(true);
    expect(isPersonalInferenceRequestPath("/uploads/0123456789abcdef0123456789abcdef/chunks/12")).toBe(true);
    expect(isPersonalInferenceRequestPath("/jobs/a_b-c.1/cancel")).toBe(true);
  });

  it.each([
    "", "/", "capabilities", "/uploads//chunks/1", "/uploads/../secret",
    "/uploads/%2e%2e/secret", "/jobs/id?admin=1", "/jobs/id#fragment",
    `/jobs/${"-".repeat(129)}`, `/jobs/${"a".repeat(513)}`,
  ])("rejects unsafe or unbounded path %s", (path) => {
    expect(isPersonalInferenceRequestPath(path)).toBe(false);
  });
});

describe("personal inference error codes (T3)", () => {
  it("검증 실패는 PersonalInferenceError + code로 던져지고 메시지는 기존 한국어 문구다", () => {
    let caught: unknown;
    try {
      validatePersonalInferenceJob(null);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PersonalInferenceError);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as PersonalInferenceError).code).toBe("invalid_job");
    expect((caught as PersonalInferenceError).message).toBe("클라우드 추론 작업 응답이 올바르지 않아요.");
  });
});

describe("생성형 AI를 꺼 두었을 때의 개인 추론 서버", () => {
  const JOB_ID = "0123456789abcdef0123456789abcdef"; const KEY = "personal-request-0001";
  const artifact = { name: "result.png", bytes: 3, mime: "image/png", sha256: "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81" };
  const job = { id: JOB_ID, mode: "image-to-video" as const, state: "succeeded" as const, progress: 100, stage: "done", error: null, artifacts: [artifact] };
  const request: PersonalInferenceRequest = { mode: "image-to-video", assets: [JOB_ID], prompt: "움직임", negativePrompt: "", captions: [], seed: 1, frames: 16, steps: 20, strength: 0.5, yaw: 0 };
  const file = new File([new Uint8Array(3 * 1024 * 1024)], "a.png", { type: "image/png" });
  const network = vi.fn<typeof fetch>();
  const sent = () => network.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${String(url).replace("https://runtime.example", "")}`);
  const live = () => new AbortController().signal;

  beforeEach(() => {
    vi.stubGlobal("fetch", network);
    network.mockReset().mockImplementation(async (url, init) => {
      const path = String(url);
      if (path.endsWith("/uploads") && init?.method === "POST") return Response.json({ id: JOB_ID, chunkBytes: 1024 * 1024, chunks: 3 });
      if (path.includes("/artifacts/")) return new Response(new Uint8Array([1, 2, 3]));
      if (path.endsWith("/jobs") && init?.method !== "POST") return Response.json({ jobs: [job] });
      if (path.includes("/by-key/")) return Response.json({ job });
      return Response.json(path.includes("/jobs") ? job : {});
    });
  });
  afterEach(() => { setGenerativeAiOn(true); vi.unstubAllGlobals(); });

  it("그림을 올리거나 새 작업을 접수하지 않는다", async () => {
    setGenerativeAiOn(false);
    await expect(uploadPersonalInferenceAsset(file, live(), vi.fn())).rejects.toBeInstanceOf(GenerativeAiOffError);
    await expect(submitPersonalInferenceJob(request, KEY, live())).rejects.toBeInstanceOf(GenerativeAiOffError);
    expect(sent()).toEqual([]);
  });

  it("올리는 중에 끄면 다음 조각을 보내지 않고 올리던 것을 지운다", async () => {
    await expect(uploadPersonalInferenceAsset(file, live(), () => { setGenerativeAiOn(false); })).rejects.toBeInstanceOf(GenerativeAiOffError);
    expect(sent()).toEqual(["POST /uploads", `PUT /uploads/${JOB_ID}/chunks/0`, `DELETE /uploads/${JOB_ID}`]);
  });

  it("이미 접수한 작업의 확인, 결과 받기, 취소는 그대로 된다", async () => {
    setGenerativeAiOn(false);
    expect(await listPersonalInferenceJobs()).toEqual([job]);
    expect(await lookupPersonalInferenceJob(KEY, live())).toEqual(job);
    expect((await downloadPersonalInferenceArtifact(job, artifact, live(), vi.fn())).size).toBe(3);
    expect(await cancelPersonalInferenceJob(JOB_ID)).toEqual(job);
  });

  it("보내던 접수는 끊지 않아 접수한 작업을 받는다", async () => {
    let receive: (response: Response) => void = () => undefined;
    network.mockImplementation(() => new Promise((resolve) => { receive = resolve; }));
    const caller = new AbortController(); const submitting = submitPersonalInferenceJob(request, KEY, caller.signal);
    expect(sent()).toEqual(["POST /jobs"]);
    setGenerativeAiOn(false);
    expect(network.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    receive(Response.json(job));
    expect(await submitting).toEqual(job);
  });
});
