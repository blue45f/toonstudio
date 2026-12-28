// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioAgentEntryPanel } from "../StudioAgentEntryPanel";
import { StudioAgentLoopDrawer } from "./StudioAgentLoopDrawer";
import { createStudioAgentReceiptStore, type AgentReceiptDatabase } from "./studio-agent-receipt-store";
import type { StudioAgentToolTransport } from "./studio-agent-plan-runner";

afterEach(cleanup);

function createReceiptStore() {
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
  return createStudioAgentReceiptStore({ openDatabase: async () => db });
}

describe("StudioAgentLoopDrawer", () => {
  it("renders flat divide-y step rows, zero-cost summary, and gates external draft execution behind preview + consent", async () => {
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>().mockImplementation(async ({ toolName, dryRun }) => ({
      ok: true,
      summaryKo: dryRun ? `${toolName} 미리보기 완료` : `${toolName} 실행 완료`,
      diffLines: dryRun ? ["마스킹 후 12자 전송 예정"] : undefined,
      externalCharCount: 12,
      estimatedCredits: 0,
    }));
    const receiptStore = createReceiptStore();

    render(
      <StudioAgentLoopDrawer
        prompt="이 컷 대사 다듬어 줘"
        activeTool="dialogue"
        imageConfigured={false}
        textConfigured={true}
        connectionLabel="연결됨"
        connectionOk={true}
        creditBalance={10}
        transport={{ invoke }}
        receiptStore={receiptStore}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId("studio-agent-loop-drawer");
    expect(drawer.textContent).toContain("도구 3개 · 예상 호출 ₩0 · 수정 전 미리보기");
    // 외부 전송 도구 추가 전에는 동의 체크박스와 maxCredits 입력을 숨긴다.
    expect(within(drawer).queryByRole("checkbox")).toBeNull();
    expect(within(drawer).queryByLabelText("최대 크레딧 상한")).toBeNull();
    const list = within(drawer).getByRole("list", { name: "계획 단계 목록" });
    expect(list.className).toContain("divide-y");

    // 텍스트 초안(외부) 단계 추가 → 동의 체크박스 + maxCredits 입력(기본 0) 노출
    fireEvent.click(within(drawer).getByRole("button", { name: /텍스트 초안 추가/u }));
    const checkbox = within(drawer).getByRole("checkbox") as HTMLInputElement;
    const capInput = within(drawer).getByLabelText("최대 크레딧 상한") as HTMLInputElement;
    expect(capInput.value).toBe("0");
    expect(checkbox.checked).toBe(false);

    const externalRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.account.generate_text"]')!;
    const executeBeforePreview = within(externalRow).getByRole("button", { name: "실행" }) as HTMLButtonElement;
    expect(executeBeforePreview.disabled).toBe(true);

    // 1) 미리보기(dryRun:true)
    fireEvent.click(within(externalRow).getByRole("button", { name: "미리보기" }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(expect.objectContaining({ toolName: "studio.account.generate_text", dryRun: true }));
    });
    // 동의 체크 전에는 실행 버튼 계속 비활성
    const executeBeforeConsent = within(externalRow).getByRole("button", { name: "실행" }) as HTMLButtonElement;
    expect(executeBeforeConsent.disabled).toBe(true);

    // 2) 외부 전송 동의 체크 → 실행 활성
    fireEvent.click(checkbox);
    const executeAfterConsent = within(externalRow).getByRole("button", { name: "실행" }) as HTMLButtonElement;
    expect(executeAfterConsent.disabled).toBe(false);
    fireEvent.click(executeAfterConsent);

    await waitFor(() => {
      expect(invoke).toHaveBeenLastCalledWith(expect.objectContaining({ toolName: "studio.account.generate_text", dryRun: false }));
    });
    await waitFor(() => {
      expect(drawer.textContent).toContain("영수증 1건 저장됨");
    });
    const receipts = await receiptStore.list({ ownerKey: "guest" });
    expect(receipts).toHaveLength(1);
    expect(receipts[0]?.status).toBe("verified");
    expect(receipts[0]?.consentGrantedAt).not.toBeNull();
  });

  it("shows conflict comparison guidance without retrying when a revision conflict occurs", async () => {
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>().mockResolvedValue({
      ok: false,
      code: "conflict",
      messageKo: "충돌 감지 — 다시 불러온 뒤 비교하세요.",
      httpStatus: 409,
      serverRevision: 7,
    });
    render(
      <StudioAgentLoopDrawer
        prompt="대사 점검"
        activeTool="dialogue"
        imageConfigured={false}
        textConfigured={true}
        connectionLabel="연결됨"
        connectionOk={true}
        transport={{ invoke }}
        receiptStore={createReceiptStore()}
        onClose={vi.fn()}
      />,
    );
    const drawer = screen.getByTestId("studio-agent-loop-drawer");
    const statusRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.account.status"]')!;
    fireEvent.click(within(statusRow).getByRole("button", { name: "실행" }));
    await waitFor(() => {
      expect(drawer.textContent).toContain("충돌 감지 — 다시 불러온 뒤 비교하세요.");
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(drawer.textContent).toContain("충돌 감지");
  });

  it("shows blocked alert with zero steps for unsafe prompts", () => {
    render(
      <StudioAgentLoopDrawer
        prompt="딥페이크 합성해줘"
        activeTool="background"
        imageConfigured={true}
        textConfigured={true}
        connectionLabel="연결됨"
        connectionOk={true}
        transport={{ invoke: vi.fn() }}
        receiptStore={createReceiptStore()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("실존 인물");
    expect(screen.queryByRole("list", { name: "계획 단계 목록" })).toBeNull();
  });

  it("aborts in-flight step execution via the 중단 button", async () => {
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>(
      ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    render(
      <StudioAgentLoopDrawer
        prompt="대사 점검"
        activeTool="dialogue"
        imageConfigured={false}
        textConfigured={true}
        connectionLabel="연결됨"
        connectionOk={true}
        transport={{ invoke }}
        receiptStore={createReceiptStore()}
        onClose={vi.fn()}
      />,
    );

    const firstRow = screen.getByTestId("studio-agent-loop-drawer").querySelector<HTMLElement>('[data-step-tool="studio.local.preflight_check"]')!;
    fireEvent.click(within(firstRow).getByRole("button", { name: "실행" }));
    const stopBtn = await screen.findByRole("button", { name: /중단/u });
    fireEvent.click(stopBtn);
    await waitFor(() => {
      expect(firstRow.textContent).toContain("중단했어요");
    });
  });

  it("opens lazily from StudioAgentEntryPanel while preserving single-route launch", async () => {
    const onOpenRoute = vi.fn();
    render(
      <StudioAgentEntryPanel
        context={{ textConfigured: true, imageConfigured: true }}
        onOpenRoute={onOpenRoute}
        activeTool="dialogue"
        connectionLabel="연결됨"
        connectionOk={true}
      />,
    );

    fireEvent.change(screen.getByLabelText("AI 지시 한 줄"), { target: { value: "대사 다듬어 줘" } });
    fireEvent.click(screen.getByTestId("studio-agent-plan-preview-button"));
    const drawer = await screen.findByTestId("studio-agent-loop-drawer");
    expect(drawer.textContent).toContain("단계별 계획 미리보기");

    // 기존 단일 경로 열기 동작도 그대로 유지
    fireEvent.click(screen.getAllByRole("button", { name: /대사 제안/u })[0]!);
    expect(onOpenRoute).toHaveBeenCalledWith("dialogue", "대사 다듬어 줘");
  });
});
