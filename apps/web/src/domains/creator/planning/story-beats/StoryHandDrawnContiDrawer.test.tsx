// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoryHandDrawnContiDrawer } from "./StoryHandDrawnContiDrawer";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";

vi.mock("./story-image-raster", () => ({
  readStoryImageFileDetails: async () => ({ dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 4, height: 4 }),
}));

afterEach(cleanup);

function mount() {
  const doc = createPlotrDocumentFromTemplate("conti-limits", "thriller");
  const apply = vi.fn();
  render(<StoryHandDrawnContiDrawer document={doc} onClose={vi.fn()} onApplySynthesizedConti={apply} />);
  return apply;
}

describe("손그림 콘티 입력 제한", () => {
  it("여러 파일 선택을 합쳐 시트 여섯 장을 초과할 수 없다", async () => {
    mount();
    const input = screen.getByLabelText("캐릭터 시트 이미지 업로드");
    const files = Array.from({ length: 4 }, (_, n) => new File(["png"], `sheet-${n}.png`, { type: "image/png" }));
    fireEvent.change(input, { target: { files } });
    await screen.findByRole("button", { name: "캐릭터 시트 첨부 (4장)" });
    fireEvent.change(input, { target: { files } });
    expect((await screen.findByRole("status")).textContent).toContain("총 6장");
    expect(screen.getByRole("button", { name: "캐릭터 시트 첨부 (4장)" })).toBeDefined();
    fireEvent.change(input, { target: { files: files.slice(0, 2) } });
    await screen.findByRole("button", { name: "캐릭터 시트 첨부 (6장)" });
  });

  it("긴 대본의 마지막 장면을 잘라 저장하지 않고 기존 입력을 그대로 둔다", async () => {
    const apply = mount();
    const script = screen.getByTestId<HTMLTextAreaElement>("conti-drawer-companion-script");
    fireEvent.change(script, { target: { value: "보존할 기존 대본" } });
    const source = `[컷 1] ${"a".repeat(80_000)}\n[컷 2] 유일한 마지막 장면`;
    const file = new File([source], "story.txt", { type: "text/plain" });
    Object.defineProperty(file, "text", { value: async () => source });
    fireEvent.change(screen.getByLabelText("동반 대본 텍스트 파일 업로드"), { target: { files: [file] } });
    expect((await screen.findByRole("status")).textContent).toContain("8만 자를 넘어요");
    expect(script.value).toBe("보존할 기존 대본");
    expect(apply).not.toHaveBeenCalled();
  });
});
