// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlanFromSampleScenario, applyToneVariationToPlan, updatePlanCut } from "./quick-episode-allinone-engine";
import { parseEpisodeDocument, reduceEpisodeHistory, regenerateEpisodePlan, serializeEpisodeDocument } from "./episode-authoring-document";
import { EpisodeDocumentToolbar } from "./EpisodeDocumentToolbar";
import { TooningPlusAllInOneSection } from "./QuickEpisodeAllInOneSection";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const initial = () => createPlanFromSampleScenario("regression-fantasy");

describe("에피소드 편집 보존", () => {
  it("키워드·장르·화자·컷 수 변경에도 편집한 대사와 모든 연출 값을 보존한다", () => {
    const edited = updatePlanCut(initial(), 1, { dialogueKo: "직접 쓴 대사", dialogueEn: "My dialogue", cameraId: "dutch-tilt", speakerPosition: "right", customEdited: true });
    const regenerated = regenerateEpisodePlan(edited, { ...edited, genreId: "action", keywordKo: "바뀐 줄거리", cutCount: 8, speakers: [{ slotIndex: 0, characterId: "taeo" }, { slotIndex: 1, characterId: "yuna" }] });
    expect(regenerated.cuts[0]).toMatchObject(Object.fromEntries(Object.entries(edited.cuts[0] ?? {}).filter(([key]) => !key.startsWith("beat"))));
    expect(regenerated.cuts).toHaveLength(8);
    expect(applyToneVariationToPlan(edited, "comic").cuts[0]).toEqual(edited.cuts[0]);
  });

  it("컷 축소·샘플 교체 후 실행 취소와 다시 실행으로 원래 내용을 복구한다", () => {
    const plan = initial(), extended = regenerateEpisodePlan(plan, { ...plan, cutCount: 8 });
    let state = reduceEpisodeHistory({ present: plan, past: [], future: [] }, { type: "edit", update: extended });
    state = reduceEpisodeHistory(state, { type: "edit", update: plan });
    state = reduceEpisodeHistory(state, { type: "undo" });
    expect(state.present).toBe(extended);
    expect(reduceEpisodeHistory(state, { type: "redo" }).present).toBe(plan);
    expect(reduceEpisodeHistory(state, { type: "edit", update: initial() }).future).toEqual([]);
  });

  it("백업에서 편집 내용·방향을 복원하고 손상·미지 ID·중복 컷 파일을 거부한다", () => {
    const edited = updatePlanCut(initial(), 2, { dialogueKo: "복원할 원문", speakerPosition: "right", customEdited: true });
    expect(parseEpisodeDocument(serializeEpisodeDocument(edited))).toEqual(edited);
    expect(() => parseEpisodeDocument('{"schema":"unknown"}')).toThrow();
    expect(() => parseEpisodeDocument(serializeEpisodeDocument(edited).replace('"right"', '"invalid"'))).toThrow();
    const invalid = { ...edited, cuts: edited.cuts.map((cut) => ({ ...cut, cutNumber: 1 })) };
    expect(() => parseEpisodeDocument(serializeEpisodeDocument(invalid))).toThrow();
    expect(() => parseEpisodeDocument("x".repeat(1_000_001))).toThrow();
  });

  it("컷 수·장르 변경과 20,000자를 넘는 대사도 자기 백업에서 정확히 복원한다", () => {
    const edited = updatePlanCut(initial(), 4, { dialogueKo: "긴 원문".repeat(6_000), customEdited: true });
    const expanded = regenerateEpisodePlan(edited, { ...edited, genreId: "action", cutCount: 8 });
    expect(parseEpisodeDocument(serializeEpisodeDocument(expanded))).toEqual(expanded);
    expect(() => serializeEpisodeDocument(updatePlanCut(expanded, 1, { dialogueKo: "한".repeat(400_000) }))).toThrow();
  });

  it("나중에 선택한 백업만 적용하고 늦게 읽힌 이전 백업은 무시한다", async () => {
    const restore = vi.fn(), plan = initial();
    let completeFirst: (source: string) => void = () => { throw new Error("읽기가 시작되지 않았습니다."); };
    const first = new File(["first"], "first.json"), second = new File(["second"], "second.json");
    Object.defineProperty(first, "text", { value: () => new Promise<string>((resolve) => { completeFirst = resolve; }) });
    Object.defineProperty(second, "text", { value: () => Promise.resolve(serializeEpisodeDocument({ ...plan, episodeTitleKo: "나중 선택" })) });
    render(<EpisodeDocumentToolbar plan={plan} locale="ko" canUndo={false} canRedo={false} onUndo={vi.fn()} onRedo={vi.fn()} onRestore={restore} onStatus={vi.fn()} />);
    const input = screen.getByLabelText("에피소드 계획 JSON 파일");
    fireEvent.change(input, { target: { files: [first] } });
    fireEvent.change(input, { target: { files: [second] } });
    await waitFor(() => expect(restore).toHaveBeenCalledOnce());
    await act(async () => completeFirst(serializeEpisodeDocument(plan)));
    expect(restore).toHaveBeenCalledOnce();
    expect(restore.mock.calls[0]?.[0].episodeTitleKo).toBe("나중 선택");
  });

  it("실제 UI에서 키워드 수정 뒤 대사를 보존하고 실행 취소한다", () => {
    render(<TooningPlusAllInOneSection locale="ko" />);
    const dialogue = screen.getByTestId("tooning-dialogue-input-1");
    fireEvent.change(dialogue, { target: { value: "작가가 고친 문장" } });
    fireEvent.change(screen.getByTestId("tooning-keyword-input"), { target: { value: "새 키워드" } });
    expect(dialogue).toHaveProperty("value", "작가가 고친 문장");
    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    expect(dialogue).toHaveProperty("value", "작가가 고친 문장");
  });

  it("대본 연결이 없거나 클립보드가 거절되면 성공을 표시하지 않는다", async () => {
    render(<TooningPlusAllInOneSection locale="ko" />);
    fireEvent.click(screen.getByTestId("tooning-step-btn-3"));
    fireEvent.click(screen.getByTestId("tooning-deliver-2d-studio"));
    expect(screen.getByTestId("tooning-status-bar").textContent).toContain("연결되지");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    fireEvent.click(screen.getByTestId("tooning-export-text"));
    fireEvent.click(screen.getByTestId("tooning-copy-export"));
    await waitFor(() => expect(screen.getByTestId("tooning-status-bar").textContent).toContain("복사하지 못했어요"));
  });
});
