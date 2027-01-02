// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useStudioCutNovelAndMotionBookActions } from "./useStudioCutNovelAndMotionBookActions";

vi.mock("./cut-production-browser-io", () => ({ triggerBinaryDownload: vi.fn() }));

describe("소설 회차 대본 작업창 전달", () => {
  it("실제 회차 분할 후 제목만 제외하고 프롤로그 언급 본문을 작업창에 전달한다", () => {
    type Args = Parameters<typeof useStudioCutNovelAndMotionBookActions>;
    const body = "프롤로그 같은 장면을 떠올리며 그녀는 웃었다.";
    const applyExternalScriptText = vi.fn<Args[1]["applyExternalScriptText"]>();
    const studio = { format: "webtoon-scroll", genreKo: "드라마", scriptText: "", applyExternalScriptText } satisfies Pick<Args[1], "format" | "genreKo" | "scriptText" | "applyExternalScriptText">;
    const worldview = { wikiTitle: "제목 판정", wikiReport: { worldRules: [], soundtrackCueKo: "" } } as unknown as Args[2];
    const pipe = { output: null, setStatusMessage: vi.fn(), setErrorMessage: vi.fn() } as unknown as Args[0];
    const { result } = renderHook(() => useStudioCutNovelAndMotionBookActions(pipe, studio as unknown as Args[1], worldview));
    act(() => result.current.setNovelText(`제 1화: 비 오는 궁궐\n서연이 책을 펼쳤다.\n${body}\n\n도현이 문을 열었다.`));
    act(() => result.current.runNovelEpisodeSplit());
    act(() => result.current.loadEpisodeIntoScript(1));
    expect(applyExternalScriptText).toHaveBeenCalledTimes(1);
    const [script] = applyExternalScriptText.mock.calls[0]!;
    expect(script).toContain("서연이 책을 펼쳤다.");
    expect(script).toContain(body);
    expect(script).toContain("도현이 문을 열었다.");
    expect(script).not.toContain("비 오는 궁궐");
  });
});
