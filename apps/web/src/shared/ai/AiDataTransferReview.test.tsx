// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { AiDataTransferPolicyFields } from "./AiDataTransferPolicyFields";
import { AiDataTransferReview, type AiDataTransferReviewRequest } from "./AiDataTransferReview";
import { TEST_OPENROUTER_CONNECTION, TEST_OPENROUTER_PRIVACY, TEST_PUBLIC_TRANSFER_CONSENT, setReviewedFixtureConfiguration } from "./ai-data-transfer.test-fixtures";
import { resetFreeAiRuntimeBudget } from "./free-ai-runtime-budget";
import { getUserAiSnapshot, lockUserAi, setUserAiConfiguration } from "./user-ai-store";
import { completeUserAiTextDetailed } from "./user-ai-transport";

const request: AiDataTransferReviewRequest = {
  model: "vendor/text:free", baseUrl: "https://openrouter.ai/api/v1", privacy: TEST_OPENROUTER_PRIVACY,
  system: "전체 지시: 등장인물과 배경의 관계를 분석해 주세요.", user: "전체 창작 텍스트: 숲속의 여우가 용에게 길을 물었다.",
};
const initialLanguage = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  lockUserAi(false); resetFreeAiRuntimeBudget();
  setReviewedFixtureConfiguration({ version: 1, connections: [TEST_OPENROUTER_CONNECTION], assignments: { text: TEST_OPENROUTER_CONNECTION.id, image: null, inference: null, "three-d": null } });
});
afterEach(async () => {
  await act(async () => { lockUserAi(false); });
  cleanup(); resetFreeAiRuntimeBudget(); useI18n.setState({ lang: initialLanguage });
  vi.unstubAllGlobals();
});

describe("OpenRouter 요청 단위 미리보기", () => {
  it("전체 system·본문과 모델·허용제공자·지역을 표시하고 분류와 체크를 모두 요구한다", async () => {
    const onComplete = vi.fn();
    render(<AiDataTransferReview request={request} onComplete={onComplete} />);
    const dialog = screen.getByRole("dialog");
    expect((screen.getByLabelText("작업 지시 전체") as HTMLTextAreaElement).value).toBe(request.system);
    expect((screen.getByLabelText("보낼 텍스트 전체") as HTMLTextAreaElement).value).toBe(request.user);
    expect(within(dialog).getByText(request.model)).toBeTruthy();
    expect(within(dialog).getByText("synthetic-provider")).toBeTruthy();
    expect(within(dialog).getByText(/https:\/\/openrouter.ai\/api\/v1/u)).toBeTruthy();
    expect(dialog.textContent).not.toContain(TEST_OPENROUTER_CONNECTION.apiKey);
    const send = screen.getByRole("button", { name: "확인한 내용 보내기" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "전송 취소" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "personal" } });
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "private" } });
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({ ...TEST_PUBLIC_TRANSFER_CONSENT, dataClass: "private" });
  });

  it("영어 화면에서 분류 선택 카드와 시스템 지침을 영어로 표시한다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    render(<AiDataTransferReview request={request} onComplete={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Public text" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Private creative text" })).toBeTruthy();
    expect(screen.getByText("View system instructions")).toBeTruthy();
    expect(screen.getByText("Personal or sensitive information cannot be sent")).toBeTruthy();
  });

  it("실제 공통 텍스트 경로는 승인을 기다리고 다음 요청에서는 다시 확인한다", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "synthetic result" } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const first = completeUserAiTextDetailed(request.system, request.user);
    await screen.findByRole("dialog");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "public" } });
    fireEvent.click(screen.getByRole("checkbox"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "확인한 내용 보내기" })); await first; });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const result = completeUserAiTextDetailed(request.system, request.user).catch((error: unknown) => error);
    await screen.findByRole("dialog");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("");
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "전송 취소" })); await result; });
    expect(await result).toMatchObject({ code: "privacy-blocked" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["escape", "configuration"] as const)("%s 중단시 본문을 전송하거나 다른 경로로 넘기지 않는다", async (reason) => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const result = completeUserAiTextDetailed(request.system, request.user).catch((error: unknown) => error);
    await screen.findByRole("dialog");
    await act(async () => {
      if (reason === "escape") fireEvent.keyDown(document, { key: "Escape" });
      else setUserAiConfiguration(structuredClone(getUserAiSnapshot().configuration));
      await result;
    });
    expect(await result).toMatchObject({ code: "privacy-blocked" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("설정 UI가 계정 확인을 주장하지 않고 빈 제공자 목록은 승인할 수 없다", () => {
    const onChange = vi.fn();
    const { rerender } = render(<AiDataTransferPolicyFields baseUrl={request.baseUrl} keyLabel="합성 키" keyAvailable onChange={onChange} />);
    expect(screen.getByText(/자동 검증한 결과는 아니에요/u)).toBeTruthy();
    expect(screen.getByText(/OpenRouter 자체의 입출력 제품 개선/u)).toBeTruthy();
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    rerender(<AiDataTransferPolicyFields baseUrl={request.baseUrl} keyLabel="합성 키" keyAvailable value={TEST_OPENROUTER_PRIVACY} onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "different-provider" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...TEST_OPENROUTER_PRIVACY, allowedProviders: ["different-provider"], confirmed: false });
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByText(/ToonStudio has not automatically verified/u)).toBeTruthy();
    expect(screen.getByText(/OpenRouter's own use of inputs and outputs/u)).toBeTruthy();
    expect(screen.getByRole("group", { name: "Allowed provider examples" })).toBeTruthy();
    expect(screen.getByText("Add example")).toBeTruthy();
    expect(screen.getByText("Manually confirmed")).toBeTruthy();
  });

  it("예시 제공자 칩은 confirmed를 false로 되돌리고, 분류 알약 버튼은 select와 동기화된다", () => {
    const onChange = vi.fn();
    render(
      <AiDataTransferPolicyFields
        baseUrl={request.baseUrl}
        keyLabel="합성 키"
        keyAvailable
        value={TEST_OPENROUTER_PRIVACY}
        onChange={onChange}
      />,
    );
    const vertexChip = screen.getByRole("button", { name: "google-vertex" });
    expect(vertexChip.className).toContain("min-h-11");
    fireEvent.click(vertexChip);
    expect(onChange).toHaveBeenCalledWith({
      ...TEST_OPENROUTER_PRIVACY,
      allowedProviders: [...TEST_OPENROUTER_PRIVACY.allowedProviders, "google-vertex"],
      confirmed: false,
    });
    cleanup();

    const onComplete = vi.fn();
    render(<AiDataTransferReview request={request} onComplete={onComplete} />);
    const systemSummary = screen.getByText("시스템 지침 보기").closest("details");
    expect(systemSummary?.open).toBe(false);
    expect(screen.getByText("개인정보·민감정보는 전송할 수 없어요")).toBeTruthy();

    const privatePill = screen.getByRole("button", { name: "비공개 창작 텍스트" });
    expect(privatePill.className).toContain("min-h-11");
    fireEvent.click(privatePill);
    expect(privatePill.getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("private");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "확인한 내용 보내기" }));
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({ ...TEST_PUBLIC_TRANSFER_CONSENT, dataClass: "private" });
  });
});
