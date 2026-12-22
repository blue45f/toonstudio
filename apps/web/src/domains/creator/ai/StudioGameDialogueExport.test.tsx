// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioGameDialogueExport } from "./StudioGameDialogueExport";

import { useI18n } from "@/shared/lib/i18n";

const SCRIPT = "※ 조용하게\n[롱 샷] 옥상, 노을. 민지: 안녕?\n나레이션: 그날 밤.\n도윤(속마음): 떨려.";
const preview = () => screen.getByTestId("game-dialogue-preview").textContent;

const readText = (blob: Blob) => new Promise<string>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.readAsText(blob);
});

/** 저장 단추가 브라우저에 넘긴 파일 이름과 글. */
function watchDownloads() {
  const saved: { name: string; text: Promise<string> }[] = [];
  let blob = new Blob();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (value: Blob) => { blob = value; return "blob:x"; }, revokeObjectURL: () => undefined }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click(this: HTMLAnchorElement) {
    saved.push({ name: this.download, text: readText(blob) });
  });
  return saved;
}

beforeEach(() => act(() => useI18n.setState({ lang: "ko" })));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("대본을 게임 대사 파일로 저장하기", () => {
  it("대본에서 센 수를 보여 주고, 미리 본 글을 그대로 script.rpy로 저장한다", async () => {
    const saved = watchDownloads();
    render(<StudioGameDialogueExport script={SCRIPT} title="옥상 이야기" />);

    expect(screen.getByText("컷 3개, 대사 2줄, 해설 1줄, 인물 2명")).toBeTruthy();
    expect(preview()).toContain("define c1 = Character(\"민지\")");
    expect(preview()).toContain("    c1 \"안녕?\"");
    expect(preview()).toContain("    # 장면: 옥상, 노을.");

    fireEvent.click(screen.getByRole("button", { name: "script.rpy 저장" }));
    expect(saved.map(({ name }) => name)).toEqual(["script.rpy"]);
    expect(await saved[0]!.text).toBe(preview());
  });

  it("장면 설명을 화면 글로 넣을지 고를 수 있다", () => {
    render(<StudioGameDialogueExport script={SCRIPT} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "장면 설명도 화면에 나오는 글로 넣기" }));
    expect(preview()).toContain("    \"옥상, 노을.\"");
  });

  it("표를 고르면 dialogue.csv로 저장하고, 장면 설명 선택은 보여 주지 않는다", async () => {
    const saved = watchDownloads();
    render(<StudioGameDialogueExport script={SCRIPT} />);
    fireEvent.click(screen.getByRole("radio", { name: /대사 표/u }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(preview()).toContain("line-0004,1,dialogue,민지,안녕?");

    fireEvent.click(screen.getByRole("button", { name: "dialogue.csv 저장" }));
    expect(saved[0]!.name).toBe("dialogue.csv");
    expect(await saved[0]!.text).toContain("id,cut,type,speaker,text");
  });

  it("미리 본 글을 복사하고, 복사하지 못하면 알린다", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    render(<StudioGameDialogueExport script={SCRIPT} />);
    fireEvent.click(screen.getByRole("button", { name: "복사" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "복사했어요" })).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith(preview());
    fireEvent.click(screen.getByRole("button", { name: "복사했어요" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("화면에 나올 글이 하나도 없으면 빈 게임이 된다고 먼저 알린다", () => {
    render(<StudioGameDialogueExport script="옥상, 노을." />);
    expect(screen.getByText(/대사나 해설이 없어요/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.queryByText(/대사나 해설이 없어요/u)).toBeNull();
  });

  it("영어 화면에서는 안내와 주석을 영어로 쓴다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const { container } = render(<StudioGameDialogueExport script={"[Long shot] Rooftop at dusk. Mia: Hi?\nNarration: That night."} />);
    expect(screen.getByText("Cuts: 2, dialogue lines: 1, narration lines: 1, characters: 1")).toBeTruthy();
    expect(preview()).toContain("    # Cut 1");
    expect(container.textContent).not.toMatch(/[가-힣]/u);
  });
});
