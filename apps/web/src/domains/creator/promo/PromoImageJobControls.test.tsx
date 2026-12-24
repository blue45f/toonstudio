// @vitest-environment jsdom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GenerativeAiOffError, generativeAiOffMessage } from "@/shared/ai/generative-ai-switch";
import { PromoImageJobControls } from "./PromoImageJobControls";
import { emptyPromoProject, type PromoProject } from "./promo-model";

const ui = vi.hoisted(() => ({
  auth: 1, revision: 1, listeners: new Set<() => void>(), rows: [] as unknown[], read: vi.fn(), submit: vi.fn(), retry: vi.fn(),
  preview: vi.fn(), find: vi.fn(), refresh: vi.fn(), operation: null as AbortSignal | null,
}));
vi.mock("../localization/CreatorMediaLocaleBoundary", () => ({ CreatorMediaLocaleBoundary: ({ children }: { children: import("react").ReactNode }) => children }));
vi.mock("@/shared/lib/i18n", () => ({ useT: () => (key: string) => key }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ listeners: ui.listeners, getAuthSessionRevision: () => ui.auth }));
vi.mock("@/shared/ai/unified-ai-settings", () => ({ useUnifiedAiAuxSettings: () => ({ revision: ui.revision }), getUnifiedAiAuxSnapshot: () => ({ revision: ui.revision }) }));
vi.mock("../ai/personal-inference-client", () => ({ personalInferenceScope: () => "d".repeat(64) }));
vi.mock("./promo-image-job-storage", () => ({ createPromoJobStorage: () => ({}) }));
// 실제 저장·원본 검증·HTTP 요청 계약은 promo-image-job-manager.test.ts에서 검사한다.
vi.mock("./promo-image-job-manager", () => ({
  createPromoImageJobManager: ({ signal, onSaved }: { signal: AbortSignal; onSaved: (items: unknown[]) => void }) => {
    ui.operation = signal;
    return { read: async () => { ui.read(); onSaved(ui.rows); return ui.rows; }, submit: ui.submit, retry: ui.retry, find: ui.find, preview: ui.preview, refresh: ui.refresh };
  },
}));
const source = { ...emptyPromoProject(), synopsis: "무대가 열린다. 한 줄기 빛." };
const saved = { id: "saved", title: "원본", createdAt: "2026-01-01T00:00:00Z", submission: "prepared", job: null, files: [], scenes: [{ description: "카페", caption: "한낮" }] };
const button = (name: string) => screen.getByRole("button", { name: "creatorMedia.promoJob." + name });
function show(onApply = vi.fn(() => true)) {
  const view = (project: PromoProject) => createElement(PromoImageJobControls, { project, disabled: false, onApply });
  const rendered = render(view(source));
  return { ...rendered, onApply, setProject: (value: PromoProject) => rendered.rerender(view(value)) };
}
async function open() {
  fireEvent.click(button("read")); await screen.findByRole("textbox");
  await waitFor(() => expect(button("read").hasAttribute("disabled")).toBe(false));
}
beforeEach(() => {
  vi.clearAllMocks(); ui.auth = 1; ui.revision = 1; ui.rows = []; ui.operation = null;
  ui.submit.mockResolvedValue(saved); ui.find.mockResolvedValue(saved); ui.preview.mockResolvedValue(source);
});
afterEach(() => { cleanup(); ui.listeners.clear(); });

describe("홍보 장면의 명시적 요청·검토·복구", () => {
  it("화면 진입과 로컬 기록 열기는 생성이나 상태 요청을 보내지 않으며 입력 변경은 동의를 초기화한다", async () => {
    show(); expect(ui.read).not.toHaveBeenCalled(); await open();
    expect(ui.refresh).not.toHaveBeenCalled(); expect(ui.submit).not.toHaveBeenCalled();
    fireEvent.click(button("shorten"));
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toContain("무대가 열린다.");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "장면 | 자막" } });
    fireEvent.click(button("submit")); expect(ui.submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(button("submit"));
    await waitFor(() => expect(ui.submit).toHaveBeenCalledWith(source, "장면 | 자막", true));
    await screen.findByText("creatorMedia.promoJob.submitted");
  });
  it("미확인 기록의 상태 조회와 동일 요청 재시도는 별도 동작이며 새 요청은 막는다", async () => {
    ui.rows = [saved]; show(); await open();
    fireEvent.click(button("refresh")); await screen.findByText("creatorMedia.promoJob.checked");
    expect(ui.refresh).toHaveBeenCalledWith(saved); expect(ui.retry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "creatorMedia.promoJob.retryConsent" }));
    expect(button("submit").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("retry")); await waitFor(() => expect(ui.retry).toHaveBeenCalledWith(saved, true));
    await waitFor(() => expect(button("read").hasAttribute("disabled")).toBe(false));
  });
  it("원본 검토만으로 교체하지 않고 부모가 거절한 적용을 완료로 알리지 않는다", async () => {
    ui.rows = [saved]; const view = show(vi.fn(() => false)); await open();
    fireEvent.click(button("source")); await screen.findByText("creatorMedia.promoJob.restoreWarning");
    expect(view.onApply).not.toHaveBeenCalled(); fireEvent.click(button("restore"));
    await screen.findByRole("alert"); expect(view.onApply).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("creatorMedia.promoJob.restored")).toBeNull();
  });
  it.each(["cancel", "project-aba", "auth", "unmount"])("%s 뒤의 늦은 복원 검토를 폐기한다", async (reason) => {
    ui.rows = [saved]; const view = show(); await open();
    let resolve!: (value: PromoProject) => void;
    ui.preview.mockImplementationOnce(() => new Promise<PromoProject>((done) => { resolve = done; }));
    fireEvent.click(button("source")); const signal = ui.operation;
    if (reason === "cancel") fireEvent.click(button("stop"));
    else if (reason === "project-aba") { view.setProject({ ...source, cta: "수정" }); view.setProject(source); }
    else if (reason === "auth") act(() => { ui.auth += 1; for (const listener of ui.listeners) listener(); });
    else view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { resolve(source); });
    expect(screen.queryByText("creatorMedia.promoJob.restoreWarning")).toBeNull(); expect(view.onApply).not.toHaveBeenCalled();
  });
});

describe("생성형 AI를 꺼 두었을 때의 홍보 장면 화면", () => {
  it("저장 공간이나 연결을 확인하라고 하지 않고 꺼 두었다고 알린다", async () => {
    ui.submit.mockRejectedValueOnce(new GenerativeAiOffError()); show(); await open();
    fireEvent.click(button("shorten")); fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(button("submit"));
    expect((await screen.findByRole("alert")).textContent).toBe(generativeAiOffMessage());
  });
});
