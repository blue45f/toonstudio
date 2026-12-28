import { describe, expect, it, vi } from "vitest";

import { emptyStudioComicWorldDocument } from "@toonstudio/contracts/studio-comic-world";

import { createStudioAgentAccountTransport } from "./studio-agent-account-transport";
import {
  buildDefaultStudioAgentPlan,
  createAgentPlanStep,
  createCustomStudioAgentPlan,
  createStudioAgentPlanRunner,
  setPlanMaxCredits,
  setStepConsent,
  type StudioAgentToolTransport,
} from "./studio-agent-plan-runner";
import { createStudioAgentReceiptStore, type AgentReceiptDatabase } from "./studio-agent-receipt-store";
import {
  appendStoryboardAssemblyStep,
  extractStoryboardPreview,
  extractStoryboardResult,
  readSavedReverseWorldviewCharacters,
} from "./studio-agent-storyboard-step";

function createInMemoryStore() {
  const map = new Map<string, string>();
  const db: AgentReceiptDatabase = {
    async kvGet(ns, key) {
      return map.get(`${ns}\0${key}`) ?? null;
    },
    async kvSet(ns, key, val) {
      map.set(`${ns}\0${key}`, val);
    },
    async kvDelete(ns, key) {
      map.delete(`${ns}\0${key}`);
    },
    async kvList(ns, opts) {
      const prefix = `${ns}\0${opts?.prefix ?? ""}`;
      return [...map.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, value]) => ({ key: k.slice(ns.length + 1), value }));
    },
  };
  return {
    store: createStudioAgentReceiptStore({
      openDatabase: async () => db,
      now: () => "2026-12-28T04:00:00.000Z",
    }),
    map,
  };
}

describe("studio-agent-plan-runner", () => {
  it("blocks unsafe prompts at planning stage with zero steps", () => {
    const plan = buildDefaultStudioAgentPlan({
      prompt: "딥페이크 만들어줘",
      activeTool: "background",
      imageConfigured: true,
      textConfigured: true,
      connectionLabel: "연결됨",
      connectionOk: true,
    });
    expect(plan.phase).toBe("blocked");
    expect(plan.steps).toHaveLength(0);
    expect(plan.blockedReasonsKo[0]).toContain("실존 인물");
  });

  it("enforces dryRun preview before executing any mutation step", async () => {
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>().mockResolvedValue({
      ok: true,
      summaryKo: "미리보기 완료",
      diffLines: ["본문 12자 수정"],
      savedRevision: 5,
    });
    const readRevision = vi.fn<NonNullable<StudioAgentToolTransport["readRevision"]>>().mockResolvedValue({
      ok: true,
      revision: 5,
    });
    const { store } = createInMemoryStore();
    const runner = createStudioAgentPlanRunner({ transport: { invoke, readRevision }, receiptStore: store });

    const step = createAgentPlanStep({
      toolName: "studio.account.save_story",
      expectedRevision: 4,
      args: {
        sessionId: "sess-1",
        expectedRevision: 4,
        title: "1화 콘티",
        storyText: "주인공이 문을 연다.",
        language: "ko",
        artStyleId: "webtoon-clean",
      },
    });
    let plan = createCustomStudioAgentPlan({ prompt: "저장", steps: [step] });

    // 미리보기 없이 executeStep 직접 호출 → fail-closed 차단
    const blocked = await runner.executeStep(plan, step.id);
    expect(blocked.steps[0]!.status).toBe("blocked");
    expect(blocked.steps[0]!.errorCode).toBe("dry_run_required");
    expect(invoke).not.toHaveBeenCalled();

    // advanceStep은 dryRun:true 미리보기만 수행하고 awaiting-approval에서 정지
    plan = await runner.advanceStep(plan, step.id);
    expect(invoke).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }));
    expect(plan.phase).toBe("awaiting-approval");
    expect(plan.steps[0]!.status).toBe("previewed");

    // 이제 사용자 명시 실행 → 호출 후 revision 검증 완료
    plan = await runner.executeStep(plan, step.id);
    expect(invoke).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: false }));
    expect(readRevision).toHaveBeenCalledWith(expect.objectContaining({ kind: "session", id: "sess-1" }));
    expect(plan.steps[0]!.status).toBe("verified");
    expect(plan.steps[0]!.resultSummaryKo).toBe("저장 revision 4 → 5 확인 완료");
    expect(plan.phase).toBe("done");
  });

  it("blocks external transfer without consent and enforces maxCredits default 0", async () => {
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>().mockImplementation(async ({ dryRun }) => ({
      ok: true,
      summaryKo: dryRun ? "외부 전송 10자" : "초안 생성 완료",
      estimatedCredits: 3,
      externalCharCount: 10,
      billing: {
        version: 1,
        maxCredits: 5,
        reservedCredits: 5,
        chargedCredits: 3,
        status: "captured",
      },
    }));
    const { store } = createInMemoryStore();
    const runner = createStudioAgentPlanRunner({ transport: { invoke }, receiptStore: store });
    const step = createAgentPlanStep({
      toolName: "studio.account.generate_text",
      paidCallRequired: true,
      args: {
        presetId: "webtoon-dialogue",
        language: "ko",
        values: { scene: "비 오는 골목 재회" },
        maxCredits: 0,
      },
    });
    let plan = createCustomStudioAgentPlan({ prompt: "대사 생성", steps: [step], creditBalance: 4 });
    plan = await runner.previewStep(plan, step.id);

    // 동의 미체크 → fail-closed
    const noConsent = await runner.executeStep(plan, step.id);
    expect(noConsent.steps[0]!.errorCode).toBe("external_consent_required");
    expect(invoke).toHaveBeenCalledTimes(1);

    // 동의는 체크했으나 maxCredits === 0 (₩0 기본) → paidCall 차단
    plan = setStepConsent(plan, step.id, true);
    const zeroCap = await runner.executeStep(plan, step.id);
    expect(zeroCap.steps[0]!.errorCode).toBe("credit_limit_required");

    // 보유 크레딧(4) 초과 상한(10) → 차단
    plan = setPlanMaxCredits(plan, 10);
    const overBalance = await runner.executeStep(plan, step.id);
    expect(overBalance.steps[0]!.errorCode).toBe("insufficient_credits");

    // 보유 크레딧(4) 내 유효 상한(4) → 실행 허용
    plan = setPlanMaxCredits(plan, 4);
    const ok = await runner.executeStep(plan, step.id);
    expect(ok.steps[0]!.status).toBe("verified");
    expect(invoke).toHaveBeenCalledTimes(2);
    const receipt = await store.get(step.operationId);
    expect(receipt?.consentGrantedAt).not.toBeNull();
  });

  it("stops on 409 conflict without retrying or overwriting", async () => {
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>()
      .mockResolvedValueOnce({ ok: true, summaryKo: "미리보기", diffLines: ["장소 1개"] })
      .mockResolvedValueOnce({ ok: false, code: "conflict", messageKo: "충돌 감지", httpStatus: 409, serverRevision: 9 });
    const { store } = createInMemoryStore();
    const runner = createStudioAgentPlanRunner({ transport: { invoke }, receiptStore: store });
    const step = createAgentPlanStep({
      toolName: "studio.account.save_world",
      expectedRevision: 7,
      args: {
        expectedOwnerId: "owner-1",
        baseRevision: 7,
        document: emptyStudioComicWorldDocument(),
      },
    });
    let plan = createCustomStudioAgentPlan({ prompt: "세계관 저장", steps: [step] });
    plan = await runner.previewStep(plan, step.id);
    plan = await runner.executeStep(plan, step.id);

    expect(invoke).toHaveBeenCalledTimes(2); // dryRun 1 + 실행 1, 재시도 0
    expect(plan.phase).toBe("conflict");
    expect(plan.steps[0]!.status).toBe("conflict");
    expect(plan.steps[0]!.conflictInfo?.expectedRevision).toBe(7);
    expect(plan.steps[0]!.conflictInfo?.serverRevision).toBe(9);
    expect((await store.get(step.operationId))?.status).toBe("conflict");
  });

  it("cancels immediately when AbortSignal is triggered", async () => {
    const controller = new AbortController();
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>(
      ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const { store } = createInMemoryStore();
    const runner = createStudioAgentPlanRunner({ transport: { invoke }, receiptStore: store });
    const plan = buildDefaultStudioAgentPlan({
      prompt: "대사 점검",
      activeTool: "dialogue",
      imageConfigured: false,
      textConfigured: true,
      connectionLabel: "연결됨",
      connectionOk: true,
    });
    const stepId = plan.steps[0]!.id;
    const promise = runner.executeStep(plan, stepId, controller.signal);
    controller.abort();
    const result = await promise;
    expect(result.phase).toBe("blocked");
    expect(result.steps[0]!.status).toBe("aborted");
  });

  it("sends dryRun previews locally and marks real generate_text requests with Idempotency-Key and allowTrainingProviders:false", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ content: "좋아, 출발하자.", billing: { version: 1, maxCredits: 0, reservedCredits: 0, chargedCredits: 0, status: "not_charged" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const transport = createStudioAgentAccountTransport({ fetchImpl: fetchMock });

    const preview = await transport.invoke({
      toolName: "studio.account.generate_text",
      args: { presetId: "webtoon-dialogue", language: "ko", values: { scene: "연락처 010-1234-5678" }, maxCredits: 0 },
      operationId: "agent-op-0123456789abcdef",
      dryRun: true,
      signal: new AbortController().signal,
    });
    expect(preview.ok).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    const executed = await transport.invoke({
      toolName: "studio.account.generate_text",
      args: { presetId: "webtoon-dialogue", language: "ko", values: { scene: "비 오는 날 인사" }, maxCredits: 0 },
      operationId: "agent-op-0123456789abcdef",
      dryRun: false,
      signal: new AbortController().signal,
    });
    expect(executed.ok).toBe(true);
    if (executed.ok) {
      expect((executed.output as { content?: string }).content).toBe("좋아, 출발하자.");
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body.allowTrainingProviders).toBe(false);
    expect(body.maxCredits).toBe(0);
    expect(new Headers(init?.headers).get("Idempotency-Key")).toBe("agent-op-0123456789abcdef");
  });

  it("flags revision mismatch on readback verification as conflict", async () => {
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>()
      .mockResolvedValueOnce({ ok: true, summaryKo: "미리보기" })
      .mockResolvedValueOnce({ ok: true, summaryKo: "저장 완료", savedRevision: 3 });
    const readRevision = vi.fn().mockResolvedValue({ ok: true, revision: 4 });
    const runner = createStudioAgentPlanRunner({ transport: { invoke, readRevision } });
    const step = createAgentPlanStep({
      toolName: "studio.account.save_world",
      expectedRevision: 2,
      args: { expectedOwnerId: "u1", baseRevision: 2, document: emptyStudioComicWorldDocument() },
    });
    let plan = createCustomStudioAgentPlan({ prompt: "세계관 저장", steps: [step] });
    plan = await runner.previewStep(plan, step.id);
    plan = await runner.executeStep(plan, step.id);
    expect(plan.phase).toBe("conflict");
    expect(plan.steps[0]!.verificationStatus).toBe("conflict");
  });

  it("surfaces generatedText on generate_text step completion while keeping raw text out of receipts", async () => {
    const { store, map } = createInMemoryStore();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ content: "서준: 옥상에서 만나.\n유나: 알겠어요." }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const transport = createStudioAgentAccountTransport({ fetchImpl: fetchMock });
    const runner = createStudioAgentPlanRunner({ transport, receiptStore: store });
    const step = createAgentPlanStep({
      toolName: "studio.account.generate_text",
      args: {
        presetId: "webtoon-dialogue",
        language: "ko",
        values: { scene: "옥상 약속" },
        maxCredits: 0,
      },
    });
    let plan = createCustomStudioAgentPlan({ prompt: "대사 생성", steps: [step] });
    plan = await runner.previewStep(plan, step.id);
    plan = setStepConsent(plan, step.id, true);
    plan = await runner.executeStep(plan, step.id);

    expect(plan.steps[0]!.status).toBe("verified");
    expect(plan.steps[0]!.generatedText).toBe("서준: 옥상에서 만나.\n유나: 알겠어요.");
    const storedReceiptJson = [...map.values()].join("\n");
    expect(storedReceiptJson).not.toContain("옥상에서 만나");
  });

  it("gates studio.local.assemble_storyboard_cuts behind dryRun preview and returns nextPage + previousPageSnapshot after approval", async () => {
    const basePage = {
      id: "page-runner-1",
      bg: "#ffffff",
      bgGrad: null,
      canvasW: 720,
      canvasH: 1080,
      elements: [],
    };
    const transport = createStudioAgentAccountTransport({
      fetchImpl: vi.fn<typeof fetch>(),
      activePage: basePage,
      storyboardContext: {
        listLocations: async () => [],
        listPosePresets: async () => [],
        listSerialMetadata: async () => [],
        loadWorldviewCharacters: () => [],
      },
    });
    const runner = createStudioAgentPlanRunner({ transport });
    let plan = createCustomStudioAgentPlan({ prompt: "1컷\n서준: 출발하자.", steps: [] });
    plan = appendStoryboardAssemblyStep(plan, { scriptText: "1컷\n서준: 출발하자.\n\n2컷\n유나: 네!" });
    const stepId = plan.steps[0]!.id;

    // 미리보기 없이 실행 시 차단
    const blocked = await runner.executeStep(plan, stepId);
    expect(blocked.steps[0]!.errorCode).toBe("dry_run_required");

    // dryRun 미리보기
    plan = await runner.previewStep(plan, stepId);
    expect(plan.steps[0]!.status).toBe("previewed");
    expect(extractStoryboardPreview(plan.steps[0]!.dryRunPreview?.previewData)?.addedFrameCount).toBe(2);

    // 명시 승인 실행
    plan = await runner.executeStep(plan, stepId);
    expect(plan.steps[0]!.status).toBe("verified");
    const result = extractStoryboardResult(plan.steps[0]!.resultOutput);
    expect(result?.addedFrameCount).toBe(2);
    expect(result?.previousPageSnapshot).toEqual(basePage);
  });

  it("reads saved reverse-worldview character hints from storage cleanly and falls back safely on corrupt JSON", () => {
    const kv = new Map<string, string>();
    const fakeStorage: Storage = {
      get length() {
        return kv.size;
      },
      clear: () => kv.clear(),
      getItem: (key) => kv.get(key) ?? null,
      key: (index) => [...kv.keys()][index] ?? null,
      removeItem: (key) => {
        kv.delete(key);
      },
      setItem: (key, value) => {
        kv.set(key, value);
      },
    };

    kv.set("toonstudio:reverse-worldview-snapshot", "{not-json");
    expect(readSavedReverseWorldviewCharacters(fakeStorage)).toEqual([]);

    kv.set(
      "toonstudio:reverse-worldview-snapshot",
      JSON.stringify({
        voiceFingerprints: [{ characterName: "유나", dominantRegister: "해요체" }],
        characters: [{ name: "서준" }],
      }),
    );
    expect(readSavedReverseWorldviewCharacters(fakeStorage)).toEqual([
      { name: "유나", dominantRegister: "해요체" },
      { name: "서준" },
    ]);
  });
});
