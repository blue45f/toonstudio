// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAYERED_TEST_PNG, LAYERED_TEST_RIGHTS, layeredTestAsset } from "../../../../../../tests/fixtures/layered-stage";
import type { RegisteredCharacterSheetEntry } from "./layered-stage-canvas-engine";
import { LayeredStageCharacterSheetPanel, type CharacterSheetSubmission } from "./LayeredStageCharacterSheetPanel";

const readReference = vi.hoisted(() => vi.fn());
vi.mock("./layered-stage-image-assets", () => ({ readLocalImageReference: readReference }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
const character = (id: string): RegisteredCharacterSheetEntry => ({
  characterId: id, name: id, brief: id + " 원본", commercialRights: LAYERED_TEST_RIGHTS, feedbackRevision: 0,
  assets: [layeredTestAsset({ id: id + "-front", view: "front", modality: "color", stage: "coloring" })],
});
const characters = [character("A"), character("B")];
const props = () => ({ characters, selectedCharacterId: "A", locked: false, generationDisabledReason: null,
  onSelectCharacter: vi.fn(), onGenerate: vi.fn<(submission: CharacterSheetSubmission) => Promise<void>>().mockResolvedValue(undefined) });
beforeEach(() => { readReference.mockReset(); readReference.mockResolvedValue({ contentType: "image/png", base64: LAYERED_TEST_PNG }); });
afterEach(cleanup);

describe("캐릭터별 피드백과 신규 시트 참조의 분리", () => {
  it("접어 둔 신규 시트의 네 업로드는 기존 캐릭터 피드백에 포함하지 않는다", async () => {
    const input = props();
    render(<LayeredStageCharacterSheetPanel {...input} />);
    fireEvent.click(screen.getByText("대화 한마디로 새 캐릭터 시트 만들기"));
    fireEvent.change(screen.getByLabelText("선화·채색 참고 이미지 (최대 4장)"), {
      target: { files: [1, 2, 3, 4].map((id) => new File(["image"], "reference-" + id + ".png", { type: "image/png" })) },
    });
    await screen.findByText(/reference-1.png · reference-2.png/u);
    fireEvent.change(screen.getByLabelText("새 캐릭터 이름"), { target: { value: "신규 인물" } });
    fireEvent.change(screen.getByLabelText("새 캐릭터 외형과 성격 설명"), { target: { value: "신규 외형" } });
    fireEvent.click(screen.getByRole("button", { name: "3구도 시트 생성" }));
    expect(input.onGenerate.mock.calls[0]?.[0].references).toHaveLength(4);
    fireEvent.click(screen.getByText("대화 한마디로 새 캐릭터 시트 만들기"));
    fireEvent.change(screen.getByLabelText("선택 캐릭터 수정 요청"), { target: { value: "옷깃 수정" } });
    fireEvent.click(screen.getByRole("button", { name: "선택 구도 피드백 생성" }));
    await waitFor(() => expect(input.onGenerate).toHaveBeenCalledTimes(2));
    expect(input.onGenerate.mock.calls[1]?.[0]).toMatchObject({ characterId: "A", mode: "feedback", references: [] });
  });

  it("다른 캐릭터를 선택하면 피드백 문장과 구도를 섞지 않고 각 초안을 보존한다", () => {
    const input = props();
    const view = render(<LayeredStageCharacterSheetPanel {...input} />);
    fireEvent.change(screen.getByLabelText("선택 캐릭터 수정 요청"), { target: { value: "A의 옷깃만 수정" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "정면" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "후면" }));
    view.rerender(<LayeredStageCharacterSheetPanel {...input} selectedCharacterId="B" />);
    expect((screen.getByLabelText("선택 캐릭터 수정 요청") as HTMLTextAreaElement).value).toBe("");
    expect((screen.getByRole("checkbox", { name: "정면" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "후면" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: "선택 구도 피드백 생성" }).hasAttribute("disabled")).toBe(true);
    view.rerender(<LayeredStageCharacterSheetPanel {...input} selectedCharacterId="A" />);
    expect((screen.getByLabelText("선택 캐릭터 수정 요청") as HTMLTextAreaElement).value).toBe("A의 옷깃만 수정");
    fireEvent.click(screen.getByRole("button", { name: "선택 구도 피드백 생성" }));
    expect(input.onGenerate.mock.calls[0]?.[0]).toMatchObject({ characterId: "A", brief: "A의 옷깃만 수정", views: ["side"] });
  });
});
