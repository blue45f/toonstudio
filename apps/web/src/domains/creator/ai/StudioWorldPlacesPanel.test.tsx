// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioWorldPlacesPanel, type StudioWorldPlacesPanelProps } from "./StudioWorldPlacesPanel";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { putStudioWorldPlace, readStudioWorldPlaces, setStudioWorldPlaceState, setStudioWorldRules } from "./studio-world-places";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

afterEach(cleanup);

function blankBible() {
  return createStudioAiComicDirectorSession({ id: "world-ui" }).visualBible;
}

describe("장소 편집 화면", () => {
  it("직접 입력한 장소를 native 바이블과 예상 revision으로 전달한다", async () => {
    const bible = blankBible();
    const onChange = vi.fn<StudioWorldPlacesPanelProps["onChange"]>(async () => undefined);
    render(<StudioWorldPlacesPanel bible={bible} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "장소 추가" }));
    fireEvent.change(screen.getByLabelText("장소 이름"), { target: { value: "별빛역" } });
    fireEvent.change(screen.getByLabelText("다른 이름 · 한 줄에 하나"), { target: { value: "옛 역\n작은 역" } });
    fireEvent.change(screen.getByLabelText("외관과 분위기"), { target: { value: "청록 기둥과 둥근 시계" } });
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    const call = onChange.mock.calls[0];
    expect(call?.[1]).toBe(bible.revision);
    const next = call?.[0];
    if (!next) throw Error("missing saved bible");
    expect(readStudioWorldPlaces(next)[0]).toMatchObject({ name: "별빛역", aliases: ["옛 역", "작은 역"], description: "청록 기둥과 둥근 시계" });
    await waitFor(() => expect(screen.queryByRole("form", { name: "장소 편집" })).toBeNull());
  });

  it("실패한 저장은 입력을 유지하고 다시 시도할 수 있다", async () => {
    const onChange = vi.fn().mockRejectedValueOnce(new Error("storage full")).mockResolvedValue(undefined);
    render(<StudioWorldPlacesPanel bible={blankBible()} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "장소 추가" }));
    fireEvent.change(screen.getByLabelText("장소 이름"), { target: { value: "남겨둘 장소" } });
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    expect((await screen.findByRole("alert")).textContent).toContain("저장하지 못했어요");
    expect(screen.getByLabelText<HTMLInputElement>("장소 이름").value).toBe("남겨둘 장소");
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
  });

  it("편집 중 바이블이 바뀌면 이전 입력으로 덮어쓰지 않는다", async () => {
    const bible = blankBible();
    const onChange = vi.fn();
    const view = render(<StudioWorldPlacesPanel bible={bible} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "장소 추가" }));
    fireEvent.change(screen.getByLabelText("장소 이름"), { target: { value: "내 입력" } });
    view.rerender(<StudioWorldPlacesPanel bible={setStudioWorldRules(bible, ["다른 창의 규칙"])} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    expect((await screen.findByRole("alert")).textContent).toContain("다른 곳에서 바뀌었어요");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>("장소 이름").value).toBe("내 입력");
  });

  it("잠금과 휴식 상태를 구분하고 쉬는 장소는 새 컷 선택을 막는다", async () => {
    const place = putStudioWorldPlace(blankBible(), { id: "station", name: "별빛역", aliases: [], description: "청록 기둥", contextRules: [] });
    const bible = setStudioWorldPlaceState(place, "station", { locked: true, active: false });
    const onChange = vi.fn(async () => undefined);
    const onSelect = vi.fn();
    render(<StudioWorldPlacesPanel bible={bible} onChange={onChange} onSelect={onSelect} />);
    expect(screen.queryByText("별빛역")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "쉬는 장소 보기" }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "별빛역 수정" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "이 컷에 사용" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "복원" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    expect(onSelect).not.toHaveBeenCalled();
  });
});
