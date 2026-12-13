// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { saveStudioFalApiKey } from "../ai/studio-lora-fal";
import { createInitialWorkbenchState } from "../generative/layered-stage-canvas-engine";
import { IllustrationFalRequestsPanel } from "./IllustrationFalRequestsPanel";
import { IllustrationToolsPanel } from "./IllustrationToolsPanel";
import { ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT, illustrationFalReceiptKey } from "./illustration-fal-queue";
import type { IllustrationFalQueryResult, IllustrationFalReceiptRow } from "./illustration-fal-recovery";
import { connectTrainedModelAccount, TRAINED_PNG_DATA_URL } from "./illustration-trained-models.test-fixtures";

const calls = vi.hoisted(() => ({
  query: vi.fn<typeof import("./illustration-fal-recovery").queryIllustrationFalReceipt>(),
  cancel: vi.fn<typeof import("./illustration-fal-recovery").cancelIllustrationFalReceipt>(),
  generation: vi.fn<typeof import("./illustration-generation").runIllustrationGeneration>(),
  local: vi.fn<typeof import("./illustration-local-operations").runLocalIllustrationOperation>(),
  capture: vi.fn<typeof import("./illustration-workbench-bridge").captureIllustrationSource>(),
  prepare: vi.fn<typeof import("./illustration-workbench-bridge").prepareIllustrationLayers>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./illustration-fal-recovery", async (importOriginal) => ({
  ...await importOriginal<typeof import("./illustration-fal-recovery")>(), queryIllustrationFalReceipt: calls.query, cancelIllustrationFalReceipt: calls.cancel,
}));
vi.mock("./illustration-generation", () => ({ runIllustrationGeneration: calls.generation }));
vi.mock("./illustration-local-operations", () => ({ runLocalIllustrationOperation: calls.local }));
vi.mock("./illustration-workbench-bridge", async (importOriginal) => ({
  ...await importOriginal<typeof import("./illustration-workbench-bridge")>(), captureIllustrationSource: calls.capture, prepareIllustrationLayers: calls.prepare,
}));

type PanelProps = ComponentProps<typeof IllustrationFalRequestsPanel>;
let accountScope = "";
function props(): PanelProps {
  return { actorId: "actor-a", document: createInitialWorkbenchState(2, 2), documentIdentity: "document-a", revision: 0,
    region: { kind: "rect", x: 0, y: 0, width: 2, height: 2 }, locked: false,
    onRecover: (scope, operationId) => calls.query(scope, operationId), onBusyChange: vi.fn() };
}
function seed(operationId = "operation-one", changes: Partial<IllustrationFalReceiptRow> = {}): IllustrationFalReceiptRow {
  const row: IllustrationFalReceiptRow = { actorId: "actor-a", accountScope, operationId, requestId: "request-" + operationId,
    modelId: "fal-ai/flux-lora", state: "submitted", access: "current", ...changes };
  localStorage.setItem(illustrationFalReceiptKey(row), JSON.stringify({ ...row, version: row.accountScope === null ? 1 : 2, fingerprint: "a".repeat(64) }));
  return row;
}
function completed(receipt = seed()): IllustrationFalQueryResult {
  return { state: "completed", assertReceiptCurrent: vi.fn(), receipt, result: { dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1, model: receipt.modelId } };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}
function toolsProps(): ComponentProps<typeof IllustrationToolsPanel> {
  const initial = props();
  return { actorId: "actor-a", document: initial.document, documentIdentity: initial.documentIdentity, revision: initial.revision,
    region: initial.region, locked: false, onApply: vi.fn(), onBusyChange: initial.onBusyChange,
    generationDisabledReason: "관리형 생성 미설정", referenceDisabledReason: "참고 생성 미설정" };
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); vi.resetAllMocks();
  accountScope = connectTrainedModelAccount();
  calls.query.mockImplementation(async () => completed());
  calls.cancel.mockImplementation(async () => ({ state: "requested", receipt: seed() }));
  calls.capture.mockReturnValue({ dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1 });
  calls.prepare.mockResolvedValue(createInitialWorkbenchState(2, 2).layers);
  calls.local.mockResolvedValue({ previewDataUrl: TRAINED_PNG_DATA_URL, model: "local-shading", layers: [
    { name: "음영", dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1, blendMode: "normal" },
  ] });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("이 UI 검사에서 외부 호출 금지"); }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("접수된 fal 작업 패널의 실제 연결", () => {
  it("로그인과 키가 있어야 기록을 표시하며 키 연결 후 수동 버튼이 활성화된다", () => {
    seed(); saveStudioFalApiKey(sessionStorage, "");
    const initial = props(); const view = render(<IllustrationFalRequestsPanel {...initial} />);
    expect(screen.getByText(/내 AI 키 설정에서 fal 키를 연결/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "상태·결과 조회" })).toBeNull();
    act(() => { connectTrainedModelAccount(); });
    expect(screen.getByRole("button", { name: "상태·결과 조회" }).hasAttribute("disabled")).toBe(false);
    view.rerender(<IllustrationFalRequestsPanel {...initial} actorId="actor-b" />);
    expect(screen.getByText(/로그인한 현재 계정/)).toBeTruthy();
    expect(screen.queryByText("요청 ID: request-operation-one")).toBeNull();
    expect(calls.query).not.toHaveBeenCalled(); expect(calls.cancel).not.toHaveBeenCalled();
  });

  it("다른 키와 구형 영수증을 명확한 상태로 표시하고 원격 버튼을 잠근다", () => {
    seed("other-key", { accountScope: "fal:" + "b".repeat(64) }); seed("legacy", { accountScope: null });
    render(<IllustrationFalRequestsPanel {...props()} />);
    expect(screen.getByText("다른 fal 키에서 접수된 기록")).toBeTruthy();
    expect(screen.getByText("소유 범위를 확인할 수 없는 이전 기록")).toBeTruthy();
    for (const row of screen.getAllByRole("listitem")) {
      expect(within(row).getByRole("button", { name: "상태·결과 조회" }).hasAttribute("disabled")).toBe(true);
      expect(within(row).getByRole("button", { name: "제공자 작업 취소" }).hasAttribute("disabled")).toBe(true);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("조회 중 다른 원격 행동을 잠그고 로컬 대기만 중단하며 부모 busy를 원복한다", async () => {
    seed(); const wait = deferred<IllustrationFalQueryResult>(); calls.query.mockReturnValueOnce(wait.promise);
    const initial = props(); render(<IllustrationFalRequestsPanel {...initial} />);
    fireEvent.click(screen.getByRole("button", { name: "상태·결과 조회" }));
    expect(screen.getByRole("button", { name: "제공자 작업 취소" }).hasAttribute("disabled")).toBe(true);
    expect(initial.onBusyChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "조회 대기 중단" }));
    expect(initial.onBusyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByText(/조회 대기만 중단했어요/)).toBeTruthy();
    expect(calls.cancel).not.toHaveBeenCalled(); expect(calls.query.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    await act(async () => { wait.resolve(completed()); await wait.promise; });
    expect(screen.queryByText(/복구한 결과를 미리보기에 열었어요/)).toBeNull();
  });

  it("취소 접수와 취소 확인을 구별하고 같은 원격 취소 요청을 자동 반복하지 않는다", async () => {
    const row = seed(); calls.cancel.mockImplementationOnce(async () => {
      const updated = seed(row.operationId, { recoveryState: "cancel-requested", checkedAtIso: "2026-12-09T00:00:00.000Z" });
      window.dispatchEvent(new CustomEvent(ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT, { detail: { actorId: row.actorId } }));
      return { state: "requested", receipt: updated };
    });
    const initial = props(); render(<IllustrationFalRequestsPanel {...initial} />);
    fireEvent.click(screen.getByRole("button", { name: "제공자 작업 취소" }));
    expect(await screen.findByText("취소 요청 접수 · 완료 미확인")).toBeTruthy();
    // The receipt event may render before the provider action clears its pending state.
    expect((await screen.findByRole("button", { name: "제공자 작업 취소" })).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "상태·결과 조회" }).hasAttribute("disabled")).toBe(false);
    expect(screen.queryByText("제공자 취소 완료")).toBeNull();
    expect(calls.cancel).toHaveBeenCalledOnce(); expect(calls.query).not.toHaveBeenCalled();
  });

  it("관리형 생성·참고·프롬프트·선택 모델이 없어도 기록을 복구하고 명시적 적용 전에 원고를 보존한다", async () => {
    seed(); const initial = toolsProps(); const original = JSON.stringify(initial.document);
    render(<MemoryRouter><IllustrationToolsPanel {...initial} /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "작화 실행" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "상태·결과 조회" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "상태·결과 조회" }));
    await waitFor(() => expect(within(screen.getByRole("region", { name: "작화 결과 미리보기" })).getByText("복구한 fal 생성 결과")).toBeTruthy());
    expect(screen.getByText("1개 레이어 · fal-ai/flux-lora")).toBeTruthy();
    expect(initial.onApply).not.toHaveBeenCalled(); expect(JSON.stringify(initial.document)).toBe(original);
    expect(calls.capture).not.toHaveBeenCalled(); expect(calls.generation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "원고에 레이어로 적용" }));
    await waitFor(() => expect(initial.onApply).toHaveBeenCalledOnce());
    expect(calls.query).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
  });

  it("자동 음영 예약은 복구 클릭에서 소비되어 완료 미리보기를 뒤늦게 덮지 않는다", async () => {
    seed(); vi.useFakeTimers(); const initial = toolsProps();
    render(<MemoryRouter><IllustrationToolsPanel {...initial} /></MemoryRouter>);
    fireEvent.change(screen.getByRole("combobox", { name: "사용할 작화 도구" }), { target: { value: "shading" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "빛 설정을 바꾸면 미리보기 갱신" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "상태·결과 조회" }));
      await vi.dynamicImportSettled();
    });
    expect(screen.getByText("1개 레이어 · fal-ai/flux-lora")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(calls.local).not.toHaveBeenCalled(); expect(calls.capture).not.toHaveBeenCalled();
    expect(screen.getByText("1개 레이어 · fal-ai/flux-lora")).toBeTruthy();
    expect(initial.onApply).not.toHaveBeenCalled();
  });

  it("새 원격 버튼은 기존 색상 토큰·44px·한국어 어절 줄바꿈을 사용한다", () => {
    seed(); render(<IllustrationFalRequestsPanel {...props()} />);
    const section = screen.getByRole("region", { name: "접수된 fal 작업" });
    expect(section.className).toContain("[word-break:keep-all]");
    expect(section.className).toContain("min-w-0");
    for (const button of within(section).getAllByRole("button")) {
      expect(button.className).toContain("min-h-11"); expect(button.className).toContain("min-w-11");
      expect(button.className).toContain("text-fg-2"); expect(button.className).toContain("focus-visible:outline");
    }
  });
});
