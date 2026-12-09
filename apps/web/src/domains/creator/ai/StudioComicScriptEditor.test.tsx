// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "@/shared/lib/copy-text";
import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import { StudioComicScriptEditor } from "./StudioComicScriptEditor";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { parseStudioComicScript } from "./studio-comic-script-import";
import { STUDIO_COMIC_SCRIPT_TEMPLATES } from "./studio-comic-script-templates";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("@/shared/lib/copy-text", () => ({ copyText: vi.fn(async () => true) }));
vi.mock("@/shared/components/contract-review/contract-review-export", () => ({ downloadTextFile: vi.fn(() => true) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const seed = (storyText = "") => createStudioAiComicDirectorSession({ id: "script-editor", storyText });
const openTemplates = () => fireEvent.click(screen.getByText("원고 템플릿 · 복사와 파일 저장"));

describe("제작 원고 입력 보조", () => {
  it.each(STUDIO_COMIC_SCRIPT_TEMPLATES)("$nameKo 예시는 실제 원고 파서에서 원문 컷으로 열린다", template => {
    const parsed = parseStudioComicScript(template.text);
    expect(parsed.kind).toBe("structured");
    if (parsed.kind !== "structured") throw Error("템플릿 원고를 가져오지 못했습니다.");
    expect(parsed.panels.length).toBe(template.id === "four-panel" ? 4 : 3);
    expect(parsed.panels.every(panel => template.text.includes(panel.sourceText))).toBe(true);
  });

  it("선택한 템플릿만 빈 원고에 넣고 복사·다운로드에도 같은 원문을 전달한다", async () => {
    const onChange = vi.fn();
    render(<StudioComicScriptEditor session={seed()} onChange={onChange} onSceneCountHintChange={vi.fn()} />);
    openTemplates();
    fireEvent.change(screen.getByLabelText("원고 템플릿", { exact: true }), { target: { value: "vertical" } });
    fireEvent.click(screen.getByRole("button", { name: "빈 원고에 넣기" }));
    const template = STUDIO_COMIC_SCRIPT_TEMPLATES.find(item => item.id === "vertical");
    expect(template).toBeDefined();
    expect(onChange).toHaveBeenCalledWith(template?.text);
    fireEvent.click(screen.getByRole("button", { name: "템플릿 복사" }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith(template?.text));
    fireEvent.click(screen.getByRole("button", { name: "템플릿 파일 저장" }));
    expect(downloadTextFile).toHaveBeenCalledWith("toonstudio-script-vertical.txt", template?.text, "text/plain;charset=utf-8");
  });

  it("이미 작성한 원고를 템플릿 삽입으로 덮지 않는다", () => {
    const onChange = vi.fn();
    render(<StudioComicScriptEditor session={seed("보존할 원고")} onChange={onChange} onSceneCountHintChange={vi.fn()} />);
    openTemplates();
    const insert = screen.getByRole("button", { name: "빈 원고에 넣기" });
    expect(insert.hasAttribute("disabled")).toBe(true);
    fireEvent.click(insert);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText("이야기 또는 회차 대본")).toHaveProperty("value", "보존할 원고");
  });

  it("현재 캐릭터 이름을 선택 범위에 넣고 주변 문장을 보존한다", () => {
    const source = seed("그때 누군가 들어왔다.");
    const session = { ...source, visualBible: { ...source.visualBible, entries: [{ id: "hero", kind: "character" as const,
      name: "하린", version: "v1", referenceAssetIds: [], constraints: [], rightsStatus: "allowed" as const, canSendToExternalProvider: true }] } };
    const onChange = vi.fn();
    render(<StudioComicScriptEditor session={session} onChange={onChange} onSceneCountHintChange={vi.fn()} />);
    const area = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "이야기 또는 회차 대본" });
    area.focus(); area.setSelectionRange(3, 6);
    fireEvent.click(screen.getByRole("button", { name: "@하린" }));
    expect(onChange).toHaveBeenCalledWith("그때 @하린  들어왔다.");
  });

  it("원문 컷이 있으면 컷 수를 바꾸지 않고 산문에서만 선택을 전달한다", () => {
    const onSceneCountHintChange = vi.fn();
    const { rerender } = render(<StudioComicScriptEditor session={seed("일반 이야기")} onChange={vi.fn()} onSceneCountHintChange={onSceneCountHintChange} />);
    fireEvent.change(screen.getByRole("combobox", { name: "AI 컷 수" }), { target: { value: "6" } });
    expect(onSceneCountHintChange).toHaveBeenCalledWith(6);
    rerender(<StudioComicScriptEditor session={seed("1페이지\n1컷: 밤의 역")} onChange={vi.fn()} sceneCountHint={6} onSceneCountHintChange={onSceneCountHintChange} />);
    expect(screen.getByRole("combobox", { name: "AI 컷 수" }).hasAttribute("disabled")).toBe(true);
  });
});
