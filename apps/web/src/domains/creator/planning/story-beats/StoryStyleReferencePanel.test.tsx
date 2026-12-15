// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { readStoryImageFile } from "./story-image-raster";
import type { StoryStyleDocumentChange } from "./story-style-recipe";
import { StoryStyleReferencePanel } from "./StoryStyleReferencePanel";

const owner = vi.hoisted(() => ({ id: "owner-a", revision: 11 }));
vi.mock("@/domains/auth/public/session/auth-session-state", async (original) => ({ ...await original<typeof import("@/domains/auth/public/session/auth-session-state")>(), getAuthUserId: () => owner.id, getAuthSessionRevision: () => owner.revision }));
vi.mock("./use-story-style-auth", () => ({ useStoryStyleAuth: () => ({ actorId: owner.id, authRevision: owner.revision }) }));
// 실제 업로드 UI의 비동기 반영 경계를 검사한다. 래스터 해독과 별도 AI 패널은 이 테스트의 명시적 대역이다.
vi.mock("./story-image-raster", () => ({ readStoryImageFile: vi.fn() }));
vi.mock("./StoryStyleRecipePanel", () => ({ StoryStyleRecipePanel: () => null }));
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("업로드 대기가 준비되지 않았어요."); };
  const promise = new Promise<T>((accept) => { resolve = accept; }); return { promise, resolve };
}
const input = () => screen.getByLabelText(/화풍 참조 첨부/);
const upload = () => fireEvent.change(input(), { target: { files: [new File(["mock-decode-fixture"], "style.png", { type: "image/png" })] } });
afterEach(cleanup);
beforeEach(() => { owner.id = "owner-a"; owner.revision = 11; vi.clearAllMocks(); vi.mocked(readStoryImageFile).mockResolvedValue(png); });

describe("화풍 참조 업로드·삭제의 실제 UI 저장 경계", () => {
  it("저장 거절은 원본 참조를 유지하고 오류를 보여 준다", async () => {
    const original = createPlotrDocumentFromTemplate("p", "rofan"); let current = original;
    const gate = deferred<boolean>(); const onChange = vi.fn<StoryStyleDocumentChange>(async (next, guard) => { const accepted = await gate.promise; if (!accepted || guard?.() === false) return false; current = next; return true; });
    render(<StoryStyleReferencePanel document={original} readCurrent={() => current} onChange={onChange} />); upload();
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce()); expect(input()).toHaveProperty("disabled", true); expect(current).toBe(original);
    await act(async () => { gate.resolve(false); await Promise.resolve(); });
    await waitFor(() => expect(input()).toHaveProperty("disabled", false)); expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요"); expect(current).toBe(original);
  });

  it("프로젝트 변경은 이전 읽기를 취소하고 새 프로젝트의 업로드를 다시 활성화한다", async () => {
    const original = createPlotrDocumentFromTemplate("p", "rofan"); const other = createPlotrDocumentFromTemplate("other", "rofan"); let current = original;
    const gate = deferred<string>(); vi.mocked(readStoryImageFile).mockImplementationOnce(() => gate.promise);
    const onChange = vi.fn<StoryStyleDocumentChange>((next, guard) => { if (guard?.() === false) return false; current = next; return true; });
    const view = render(<StoryStyleReferencePanel document={original} readCurrent={() => current} onChange={onChange} />); upload();
    await waitFor(() => expect(readStoryImageFile).toHaveBeenCalledOnce()); const signal = vi.mocked(readStoryImageFile).mock.calls[0]?.[1];
    current = other; view.rerender(<StoryStyleReferencePanel document={other} readCurrent={() => current} onChange={onChange} />);
    expect(signal?.aborted).toBe(true); expect(input()).toHaveProperty("disabled", false);
    await act(async () => { gate.resolve(png); await Promise.resolve(); }); expect(onChange).not.toHaveBeenCalled();
    upload(); await waitFor(() => expect(onChange).toHaveBeenCalledOnce()); expect(current.projectId).toBe("other"); expect(current.artStyle.referenceImages).toEqual([png]);
  });

  it("참조 삭제도 비동기 guard를 기다리고 A→B→A 뒤 늦은 삭제를 적용하지 않는다", async () => {
    const base = createPlotrDocumentFromTemplate("p", "rofan"); const original = { ...base, artStyle: { ...base.artStyle, referenceImages: [png] } }; let current = original;
    const gate = deferred<void>(); const decisions: boolean[] = [];
    const onChange = vi.fn<StoryStyleDocumentChange>(async (next, guard) => { await gate.promise; const accepted = guard?.() !== false; decisions.push(accepted); if (!accepted) return false; current = { ...next, artStyle: { ...next.artStyle, referenceImages: [...(next.artStyle.referenceImages ?? [])] } }; return true; });
    const view = render(<StoryStyleReferencePanel document={original} readCurrent={() => current} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "화풍 참조 1 삭제" })); await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    owner.id = "owner-b"; owner.revision++; owner.id = "owner-a"; owner.revision++; view.rerender(<StoryStyleReferencePanel document={original} readCurrent={() => current} onChange={onChange} />);
    await act(async () => { gate.resolve(undefined); await Promise.resolve(); });
    expect(decisions).toEqual([false]); expect(current).toBe(original); expect(input()).toHaveProperty("disabled", false);
  });
});
