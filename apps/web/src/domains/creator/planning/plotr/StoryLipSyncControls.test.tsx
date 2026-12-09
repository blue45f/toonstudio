// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoryLipSyncControls } from "./StoryLipSyncControls";
import { createPlotrDocumentFromTemplate } from "./plotr-device-store";

vi.mock("../../animation/StudioAudioLipSyncPanel", () => ({ StudioAudioLipSyncPanel: ({ initialImage }: { initialImage: { dataUrl: string } | null }) => <p>{initialImage ? "실제 컷 원본 선택" : "직접 첨부 선택"}</p> }));
afterEach(cleanup);
describe("콘티에서 립싱크 편집기로 연결", () => {
  it("초기 첫 컷과 사용자가 선택한 직접 업로드를 구별한다", async () => {
    const document = createPlotrDocumentFromTemplate("lip-sync-project", "rofan"); const cut = document.cuts[0]; if (!cut) throw new Error("fixture");
    const image = { dataUrl: "original", width: 1, height: 1, model: "test", prompt: "test", inputFingerprint: "test", createdAtIso: "2026-12-09T00:00:00.000Z" };
    render(<StoryLipSyncControls document={{ ...document, cuts: [{ ...cut, generatedImage: image }] }} />);
    fireEvent.click(screen.getByRole("button", { name: "2D 립싱크 편집 열기" })); expect(await screen.findByText("실제 컷 원본 선택")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("립싱크 기준 컷"), { target: { value: "" } }); expect(await screen.findByText("직접 첨부 선택")).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>("립싱크 기준 컷").value).toBe("");
  });
});
