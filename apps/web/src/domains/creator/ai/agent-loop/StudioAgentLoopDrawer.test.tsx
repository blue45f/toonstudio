// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";
import { useApp } from "@/shared/lib/store";

import type { SerialReverseAssetMetadata } from "../../assets/serial-reverse-asset-store";
import type { PageState } from "../../project/page-state";
import type { RecurringLocationRecord } from "../../reverse-kit/recurring-location-bank-store";
import type { UserPosePresetRecord } from "../../reverse-kit/user-pose-preset-store";
import { StudioAgentEntryPanel } from "../StudioAgentEntryPanel";
import { StudioAgentLoopDrawer, type StudioAgentLoopDrawerProps } from "./StudioAgentLoopDrawer";
import { createStudioAgentReceiptStore, studioAgentReceiptStore, type AgentReceiptDatabase } from "./studio-agent-receipt-store";
import type { StudioAgentToolTransport } from "./studio-agent-plan-runner";
import {
  AGENT_ASSEMBLED_PAGE_HANDOFF_KEY,
  executeLocalStoryboardAssemblyStep,
} from "./studio-agent-storyboard-step";

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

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

  it("production entry scopes receipts and the whole plan to the current account, excluding historical guest receipts", async () => {
    const auth = useApp.getState();
    const savedAuth = { userId: auth.userId, authGeneration: auth.authGeneration, sessionToken: auth.sessionToken };
    const store = createReceiptStore();
    await store.record({ operationId: "agent-op-history-guest-0001", planId: "old-plan", toolName: "studio.local.preflight_check",
      riskClass: "read-only", status: "verified" }, "guest");
    const record = vi.spyOn(studioAgentReceiptStore, "record").mockImplementation(store.record);
    const list = vi.spyOn(studioAgentReceiptStore, "list").mockImplementation(store.list);
    try {
      useApp.setState({ userId: "receipt-owner-a", authGeneration: savedAuth.authGeneration + 1, sessionToken: null });
      render(<StudioAgentEntryPanel context={{ textConfigured: false, imageConfigured: false }} onOpenRoute={vi.fn()}
        activeTool="dialogue" connectionLabel="로컬" connectionOk={true} />);
      const open = async (prompt: string) => {
        fireEvent.change(screen.getByLabelText("AI 지시 한 줄"), { target: { value: prompt } });
        fireEvent.click(screen.getByTestId("studio-agent-plan-preview-button"));
        return screen.findByTestId("studio-agent-loop-drawer");
      };
      const drawerA = await open("첫 계정 대사 점검");
      await waitFor(() => expect(list).toHaveBeenCalledWith({ ownerKey: "account:receipt-owner-a", limit: 100 }));
      expect(drawerA.textContent).toContain("영수증 0건 저장됨");
      const rowA = drawerA.querySelector<HTMLElement>('[data-step-tool="studio.local.preflight_check"]')!;
      fireEvent.click(within(rowA).getByRole("button", { name: "실행" }));
      await waitFor(() => expect(drawerA.textContent).toContain("영수증 1건 저장됨"));
      expect(record).toHaveBeenCalledWith(expect.anything(), "account:receipt-owner-a");
      expect(await store.list({ ownerKey: "account:receipt-owner-a" })).toHaveLength(1);

      act(() => useApp.setState({ userId: "receipt-owner-b", authGeneration: savedAuth.authGeneration + 2 }));
      expect(screen.queryByTestId("studio-agent-loop-drawer")).toBeNull();
      expect((screen.getByLabelText("AI 지시 한 줄") as HTMLInputElement).value).toBe("");
      const drawerB = await open("둘째 계정 대사 점검");
      await waitFor(() => expect(list).toHaveBeenCalledWith({ ownerKey: "account:receipt-owner-b", limit: 100 }));
      expect(drawerB.textContent).toContain("영수증 0건 저장됨");

      act(() => useApp.setState({ userId: null, authGeneration: savedAuth.authGeneration + 3 }));
      const anonymous = await open("비로그인 대사 점검");
      await waitFor(() => expect(list).toHaveBeenCalledWith({ ownerKey: "device-guest:scoped", limit: 100 }));
      expect(anonymous.textContent).toContain("영수증 0건 저장됨");
      expect(await store.list({ ownerKey: "guest" })).toHaveLength(1);
      expect(list).not.toHaveBeenCalledWith({ ownerKey: "guest", limit: 100 });

      act(() => useApp.setState({ userId: "receipt-owner-a", authGeneration: savedAuth.authGeneration + 4 }));
      const sameAccount = await open("첫 계정으로 돌아옴");
      await waitFor(() => expect(sameAccount.textContent).toContain("영수증 1건 저장됨"));
    } finally {
      cleanup();
      useApp.setState(savedAuth);
      list.mockRestore();
      record.mockRestore();
    }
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

  it("surfaces generated text draft, chains into Draft-to-Canvas preview + approval, and restores previousPageSnapshot on 1-click rollback", async () => {
    const basePage: PageState = {
      id: "page-ui-1",
      name: "1화 원고",
      bg: "#ffffff",
      bgGrad: null,
      canvasW: 720,
      canvasH: 1080,
      elements: [
        {
          id: "orig-frame-1",
          type: "frame",
          x: 24,
          y: 24,
          width: 672,
          height: 360,
          name: "원본 컷",
        },
      ],
    };
    const serialMeta: SerialReverseAssetMetadata = {
      assetId: "bg-rooftop-1",
      contentHash: `sha256:${"b".repeat(64)}`,
      name: "학교 옥상",
      role: "serial-bg",
      episode: "1화",
      tags: ["옥상"],
      palette: ["#334155"],
      sourceRights: createPanelImportRights({
        confirmed: true,
        attestedAt: "2026-12-28T02:00:00.000Z",
        source: {
          fileName: "rooftop.png",
          mimeType: "image/png",
          sha256: "b".repeat(64),
          sizeBytes: 1024,
          width: 720,
          height: 400,
        },
      }),
      savedAt: 1_760_000_000_000,
    };
    const location: RecurringLocationRecord = {
      locationId: "school-rooftop",
      nameKo: "학교 옥상",
      appearances: [1],
      appearanceCount: 1,
      basis: "measured",
      bgAssetIds: ["bg-rooftop-1"],
      paletteHex: ["#334155"],
      lightingNote: "노을",
      sourceRightsSummary: "자기 확인 1건",
      verifiedCommercial: false,
      updatedAt: 1_760_000_000_000,
    };
    const pose: UserPosePresetRecord = {
      id: "pose-cu-1",
      name: "옥상 역광 대치",
      note: "시선 집중",
      cameraLensId: "85mm",
      cameraFovDeg: 28,
      shotId: "close-up",
      jointSolverId: "ik",
      posePresetId: null,
      bodyPresetId: "slim",
      expressionId: "serious",
      lightingMoodId: "rim-sunset",
      handGripId: "relaxed",
      createdAt: 1_760_000_000_000,
    };

    const generatedDraft = "1컷 [학교 옥상]\n서준: 열쇠는 어디 있어?\n유나: 옥상 난간에 숨겼어요.\n\n2컷 [클로즈업]\n옥상 역광 대치\n서준: 지금 찾으러 가자.";
    const invoke = vi.fn<StudioAgentToolTransport["invoke"]>().mockImplementation(async ({ toolName, args, dryRun }) => {
      if (toolName === "studio.local.assemble_storyboard_cuts") {
        return executeLocalStoryboardAssemblyStep({
          args,
          dryRun,
          activePage: basePage,
          contextDeps: {
            listLocations: async () => [location],
            listPosePresets: async () => [pose],
            listAssets: async () => [],
            listSerialMetadata: async () => [serialMeta],
            loadWorldviewCharacters: () => [{ name: "유나", dominantRegister: "해요체" }],
          },
        });
      }
      if (toolName === "studio.account.generate_text") {
        if (dryRun) {
          return { ok: true, summaryKo: "외부 전송 미리보기 완료", diffLines: ["마스킹 후 15자"], externalCharCount: 15, estimatedCredits: 0 };
        }
        return {
          ok: true,
          summaryKo: `텍스트 초안 ${generatedDraft.length}자를 받았어요.`,
          output: { content: generatedDraft, charCount: generatedDraft.length, redactedCount: 0, truncated: false },
        };
      }
      return { ok: true, summaryKo: "확인 완료" };
    });

    const onCommitAssembledPage = vi.fn<(page: PageState) => void>();

    render(
      <StudioAgentLoopDrawer
        prompt="옥상 대치 장면 초안 써 줘"
        activeTool="dialogue"
        imageConfigured={false}
        textConfigured={true}
        connectionLabel="연결됨"
        connectionOk={true}
        activePage={basePage}
        onCommitAssembledPage={onCommitAssembledPage}
        transport={{ invoke }}
        receiptStore={createReceiptStore()}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId("studio-agent-loop-drawer");

    // 1) 외부 텍스트 초안 생성 실행
    fireEvent.click(within(drawer).getByRole("button", { name: /텍스트 초안 추가/u }));
    const textRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.account.generate_text"]')!;
    fireEvent.click(within(textRow).getByRole("button", { name: "미리보기" }));
    await waitFor(() => expect(within(textRow).getByRole("button", { name: "실행" })).toBeTruthy());
    fireEvent.click(within(drawer).getByRole("checkbox"));
    fireEvent.click(within(textRow).getByRole("button", { name: "실행" }));

    // 생성된 장면 초안 원문 확인 및 원클릭 콘티 조립 연결
    const draftBox = await within(drawer).findByTestId("studio-agent-generated-draft-review");
    expect(draftBox.textContent).toContain("열쇠는 어디 있어?");
    fireEvent.click(within(draftBox).getByTestId("studio-agent-assemble-from-draft-button"));

    // 2) 콘티 컷 조립 단계: 미리보기 전에는 실행 버튼 비활성
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    expect((within(assembleRow).getByRole("button", { name: "실행" }) as HTMLButtonElement).disabled).toBe(true);

    // 3) 미리보기 클릭 → 컷별 Diff 미리보기 카드 확인
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    const previewCard = await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");
    expect(previewCard.textContent).toContain("컷 2개");
    expect(previewCard.textContent).toContain("학교 옥상");
    expect(previewCard.textContent).toContain("옥상 역광 대치");
    expect(previewCard.textContent).toContain("권리 BOM");

    // 4) 승인 실행 → onCommitAssembledPage로 조립 페이지 반영 + 되돌리기 버튼 노출
    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    await waitFor(() => expect(onCommitAssembledPage).toHaveBeenCalledTimes(1));
    const committedPage = onCommitAssembledPage.mock.calls[0]![0];
    expect(committedPage.elements.length).toBeGreaterThan(basePage.elements.length);
    expect(committedPage.elements.some((el) => el.id === "orig-frame-1")).toBe(true);

    const rollbackBtn = await within(drawer).findByTestId("studio-agent-rollback-storyboard-button");
    expect(rollbackBtn.textContent).toContain("방금 조립 되돌리기");
    expect(rollbackBtn.className).toContain("min-h-11");

    // 5) 원클릭 되돌리기 → 직전 basePage 스냅샷 그대로 복원
    fireEvent.click(rollbackBtn);
    expect(onCommitAssembledPage).toHaveBeenCalledTimes(2);
    expect(onCommitAssembledPage.mock.calls[1]![0]).toEqual(basePage);
    expect(within(drawer).queryByTestId("studio-agent-rollback-storyboard-button")).toBeNull();
  });

  it("stages assembled page to sessionStorage when onCommitAssembledPage is omitted and rolls back cleanly", async () => {
    const basePage: PageState = {
      id: "page-handoff-1",
      bg: "#ffffff",
      bgGrad: null,
      canvasW: 720,
      canvasH: 1080,
      elements: [],
    };
    render(
      <StudioAgentLoopDrawer
        prompt="1컷\n서준: 출발하자."
        activeTool="dialogue"
        imageConfigured={false}
        textConfigured={false}
        connectionLabel="기기 안"
        connectionOk={true}
        activePage={basePage}
        storyboardContext={{
          listLocations: async () => [],
          listPosePresets: async () => [],
          listAssets: async () => [],
          listSerialMetadata: async () => [],
          loadWorldviewCharacters: () => [],
        }}
        receiptStore={createReceiptStore()}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;

    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");

    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    const rollbackBtn = await within(drawer).findByTestId("studio-agent-rollback-storyboard-button");

    const stagedRaw = window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY);
    expect(stagedRaw).not.toBeNull();
    const stagedPayload = JSON.parse(stagedRaw!) as { page: PageState; restored?: boolean };
    expect(stagedPayload.page.elements.length).toBeGreaterThan(0);
    expect(drawer.textContent).toContain("sessionStorage");

    fireEvent.click(rollbackBtn);
    const restoredRaw = window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY);
    const restoredPayload = JSON.parse(restoredRaw!) as { page: PageState; restored?: boolean };
    expect(restoredPayload.restored).toBe(true);
    expect(restoredPayload.page).toEqual(basePage);
  });

  it("다른 페이지로 이동한 상태에서 캔버스 되돌리기를 누르면 차단 안내만 띄우고 rollbackState를 유지하며, 다시 계획 시 초기화한다", async () => {
    const page1: PageState = {
      id: "page-a",
      name: "1화 1쪽",
      bg: "#ffffff",
      bgGrad: null,
      canvasW: 720,
      canvasH: 1080,
      elements: [],
    };
    const page2: PageState = {
      id: "page-b",
      name: "1화 2쪽",
      bg: "#ffffff",
      bgGrad: null,
      canvasW: 720,
      canvasH: 1080,
      elements: [],
    };
    const onCommitAssembledPage = vi.fn<(page: PageState) => void>();
    const receiptStore = createReceiptStore();
    const onClose = vi.fn();

    const makeProps = (activePage: PageState) => ({
      prompt: "1컷\n서준: 출발하자.",
      activeTool: "dialogue" as const,
      imageConfigured: false,
      textConfigured: false,
      connectionLabel: "기기 안",
      connectionOk: true,
      activePage,
      onCommitAssembledPage,
      storyboardContext: {
        listLocations: async () => [],
        listPosePresets: async () => [],
        listAssets: async () => [],
        listSerialMetadata: async () => [],
        loadWorldviewCharacters: () => [],
      },
      receiptStore,
      onClose,
    });

    const { rerender } = render(<StudioAgentLoopDrawer {...makeProps(page1)} />);
    const drawer = screen.getByTestId("studio-agent-loop-drawer");

    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");
    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    await within(drawer).findByTestId("studio-agent-rollback-storyboard-button");
    expect(onCommitAssembledPage).toHaveBeenCalledTimes(1);

    // 다른 페이지(page-b)로 전환한 뒤 되돌리기 시도 → 커밋 차단 + 안내 + rollbackState 유지
    rerender(<StudioAgentLoopDrawer {...makeProps(page2)} />);
    fireEvent.click(within(drawer).getByTestId("studio-agent-rollback-storyboard-button"));
    expect(onCommitAssembledPage).toHaveBeenCalledTimes(1);
    expect(drawer.textContent).toContain("조립한 페이지가 아닌 다른 페이지가 열려 있어요");
    expect(within(drawer).getByTestId("studio-agent-rollback-storyboard-button")).toBeTruthy();

    // 다시 계획 클릭 → rollbackState가 초기화되어 배너가 사라진다
    fireEvent.click(within(drawer).getByRole("button", { name: /다시 계획/u }));
    expect(within(drawer).queryByTestId("studio-agent-rollback-storyboard-button")).toBeNull();
  });

  it("onCommitAssembledPage가 false를 반환하면 실행·되돌리기 성공으로 표시하지 않는다", async () => {
    const basePage: PageState = {
      id: "page-lock",
      name: "잠긴 페이지",
      bg: "#ffffff",
      bgGrad: null,
      canvasW: 720,
      canvasH: 1080,
      elements: [],
    };
    const onCommitAssembledPage = vi.fn<(page: PageState) => boolean>()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);
    const receiptStore = createReceiptStore();
    const record = vi.spyOn(receiptStore, "record");

    render(
      <StudioAgentLoopDrawer
        prompt={"1컷\n민지: 잠깐만!"}
        activeTool="dialogue"
        imageConfigured={false}
        textConfigured={false}
        connectionLabel="기기 안"
        connectionOk={true}
        activePage={basePage}
        onCommitAssembledPage={onCommitAssembledPage}
        storyboardContext={{
          listLocations: async () => [],
          listPosePresets: async () => [],
          listAssets: async () => [],
          listSerialMetadata: async () => [],
          loadWorldviewCharacters: () => [],
        }}
        receiptStore={receiptStore}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");

    // 1) 커밋 거절(false) → 롤백 배너 미노출 + 실패 안내 + 같은 단계 재시도 가능 복원
    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    await waitFor(() => expect(assembleRow.getAttribute("data-step-status")).toBe("failed"));
    expect(onCommitAssembledPage).toHaveBeenCalledTimes(1);
    const rejectedReceipts = record.mock.calls.map(([receipt]) => receipt)
      .filter(receipt => receipt.toolName === "studio.local.assemble_storyboard_cuts");
    expect(rejectedReceipts.some(receipt => receipt.status === "verified" || receipt.status === "executed")).toBe(false);
    expect(rejectedReceipts.at(-1)).toMatchObject({ status: "failed", errorCode: "canvas_commit_rejected", outputDigest: null });
    expect((await receiptStore.list()).find(receipt => receipt.toolName === "studio.local.assemble_storyboard_cuts"))
      .toMatchObject({ status: "failed", outputDigest: null });
    expect(drawer.textContent).toContain("현재 캔버스에 콘티를 반영하지 못했어요");
    expect(assembleRow.getAttribute("data-step-status")).toBe("failed");
    expect(assembleRow.textContent).not.toContain("조립을 완료했어요");
    expect(within(assembleRow).getByRole<HTMLButtonElement>("button", { name: "실행" }).disabled).toBe(false);
    expect(within(drawer).queryByTestId("studio-agent-rollback-storyboard-button")).toBeNull();
    expect(window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY)).toBeNull();

    // 2) 다시 계획 없이 같은 단계에서 바로 재실행 성공(true) 후 되돌리기 거절(false) → 롤백 배너 유지 + 실패 안내
    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    const rollbackBtn = await within(drawer).findByTestId("studio-agent-rollback-storyboard-button");
    expect(onCommitAssembledPage).toHaveBeenCalledTimes(2);
    expect(assembleRow.getAttribute("data-step-status")).toBe("verified");
    expect((await receiptStore.list()).find(receipt => receipt.toolName === "studio.local.assemble_storyboard_cuts"))
      .toMatchObject({ status: "verified", errorCode: null });

    fireEvent.click(rollbackBtn);
    expect(onCommitAssembledPage).toHaveBeenCalledTimes(3);
    expect(drawer.textContent).toContain("직전 페이지 상태로 되돌리지 못했어요");
    expect(within(drawer).getByTestId("studio-agent-rollback-storyboard-button")).toBeTruthy();
  });
  it("준비된 활성 페이지가 없으면 조립을 실행하지 않고 실패 영수증만 남긴다", async () => {
    const basePage: PageState = {
      id: "page-lock", name: "잠긴 페이지", bg: "#ffffff", bgGrad: null,
      canvasW: 720, canvasH: 1080, elements: [],
    };
    const onPrepareActivePage = vi.fn<NonNullable<StudioAgentLoopDrawerProps["onPrepareActivePage"]>>()
      .mockReturnValueOnce(null).mockReturnValueOnce(basePage);
    const onCommitAssembledPage = vi.fn(() => true);
    const listLocations = vi.fn(async () => []);
    const receiptStore = createReceiptStore();
    const record = vi.spyOn(receiptStore, "record");
    render(
      <StudioAgentLoopDrawer prompt={"1컷\n민지: 잠깐만!"} activeTool="dialogue"
        imageConfigured={false} textConfigured={false} connectionLabel="기기 안" connectionOk={true}
        activePage={basePage} onPrepareActivePage={onPrepareActivePage} onCommitAssembledPage={onCommitAssembledPage}
        storyboardContext={{ listLocations, listPosePresets: async () => [], listAssets: async () => [],
          listSerialMetadata: async () => [], loadWorldviewCharacters: () => [] }}
        receiptStore={receiptStore} onClose={vi.fn()} />,
    );
    const drawer = screen.getByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const row = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(row).getByRole("button", { name: "미리보기" }));
    await within(row).findByTestId("studio-draft-to-canvas-preview-card");
    expect(onPrepareActivePage).not.toHaveBeenCalled();
    listLocations.mockClear();
    fireEvent.click(within(row).getByRole("button", { name: "실행" }));
    await waitFor(() => expect(row.getAttribute("data-step-status")).toBe("failed"));
    expect(onPrepareActivePage).toHaveBeenCalledWith(basePage.id);
    expect(listLocations).not.toHaveBeenCalled();
    expect(onCommitAssembledPage).not.toHaveBeenCalled();
    expect(record.mock.calls.map(([receipt]) => receipt)
      .filter(receipt => receipt.toolName === "studio.local.assemble_storyboard_cuts")
      .map(receipt => receipt.status)).toEqual(["dry-run", "failed"]);
    expect((await receiptStore.list()).find(receipt => receipt.toolName === "studio.local.assemble_storyboard_cuts"))
      .toMatchObject({ status: "failed", errorCode: "canvas_commit_rejected", outputDigest: null });
    expect(window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY)).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "실행" }));
    await within(drawer).findByTestId("studio-agent-rollback-storyboard-button");
    expect(listLocations).toHaveBeenCalledTimes(1);
    expect(onCommitAssembledPage).toHaveBeenCalledTimes(1);
  });

});
