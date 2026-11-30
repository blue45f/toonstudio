// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OcrImportDraft } from "./studio-dialogue-ocr-import";
import { StudioDialogueOcrImportSection, type StudioDialogueOcrImportSectionProps } from "./StudioDialogueOcrImportSection";
import type { StudioDialogueOcrDeviceState } from "./useStudioDialogueOcrImport";

import { useI18n } from "@/shared/lib/i18n";

function makeDraft(overrides: Partial<OcrImportDraft> & Pick<OcrImportDraft, "id" | "sourceText">): OcrImportDraft {
  return {
    pageId: "p1",
    pageIndex: 0,
    translation: null,
    confidence: null,
    lowConfidence: false,
    placement: { x: 10, y: 20, width: 120, height: 40, source: "auto-layout" },
    placementSource: "auto-layout",
    status: null,
    ...overrides,
  };
}

const DRAFTS: readonly OcrImportDraft[] = [
  makeDraft({ id: "d1", sourceText: "어디 가?", confidence: 0.92, placementSource: "ocr-box", kind: "bubble-text" }),
  makeDraft({ id: "d2", sourceText: "쾅", translation: "Bang", status: "approved", confidence: 0.41, lowConfidence: true, kind: "free-text" }),
  makeDraft({ id: "d3", sourceText: "잠깐만", translation: "Wait", status: "needs-edit", placement: null, placementSource: "unplaced" }),
];

function makeDevice(overrides: Partial<StudioDialogueOcrDeviceState> = {}): StudioDialogueOcrDeviceState {
  return {
    candidates: [{ elementId: "strip", pageId: "p1", ordinal: 1, name: null, reason: null }],
    sourceElementId: "strip",
    sourceReason: null,
    onSourceChange: vi.fn(),
    scan: { phase: "idle", done: 0, total: 0, sourceElementId: null, error: null, summary: null },
    canScan: true,
    onScan: vi.fn(),
    onCancelScan: vi.fn(),
    translate: { pending: 1, targetLocale: "en", localeLabel: "영어", busy: false, progress: null, error: null, canRun: true },
    onTranslate: vi.fn(),
    rightsConfirmed: true,
    onRightsConfirmedChange: vi.fn(),
    keepBackup: true,
    onKeepBackupChange: vi.fn(),
    importer: {
      busy: false,
      approvedCount: 3,
      eraseCount: 2,
      locale: "en",
      localeLabel: "영어",
      eraseImages: [{ sourceElementId: "strip", pageId: "p1", pageIndex: 0, ordinal: 1, name: null, present: true }],
      otherLocales: [],
      blocker: null,
      notice: null,
    },
    onImport: vi.fn(),
    onSourceTextChange: vi.fn(),
    importedDraftIds: new Set<string>(),
    carryOver: { carried: 0, dropped: 0 },
    onDiscardSource: vi.fn(),
    ...overrides,
  };
}

function renderSection(overrides: Partial<StudioDialogueOcrImportSectionProps> = {}) {
  const props: StudioDialogueOcrImportSectionProps = {
    pages: [{ id: "p1" }, { id: "p2" }],
    drafts: DRAFTS,
    onBuildDrafts: vi.fn(),
    onTranslationChange: vi.fn(),
    onReviewChange: vi.fn(),
    onImportApproved: vi.fn(),
    ...overrides,
  };
  const view = render(<StudioDialogueOcrImportSection {...props} />);
  return { ...view, props };
}

function row(sourceText: string): HTMLElement {
  const item = screen.getByText(sourceText).closest("li");
  if (!item) throw new Error(`초안 행이 없어요: ${sourceText}`);
  return item;
}

function translationField(item: HTMLElement): HTMLTextAreaElement {
  const field = within(item).getByRole("textbox", { name: "번역문" });
  if (!(field instanceof HTMLTextAreaElement)) throw new Error("textarea가 아니에요");
  return field;
}

/** aria-disabled로 막힌 버튼인지(초점은 받는다). */
const blockedButton = (button: HTMLElement) => button.getAttribute("aria-disabled") === "true" && !button.hasAttribute("disabled");

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("StudioDialogueOcrImportSection — 붙여넣기 흐름(기기 컨트롤 없음)", () => {
  it("붙여넣은 대사를 넣을 페이지의 검수 대기 초안으로 만들고, 만든 뒤에도 초점이 버튼에 남는다", () => {
    const { props } = renderSection({ drafts: null });
    expect(screen.getByText("이미지에서 읽은 대사를 붙여 넣으면 읽기 순서대로 검수 대기 초안이 만들어져요.").getAttribute("role")).toBe("status");
    expect(screen.queryByRole("heading", { name: "이미지에서 글자 읽기" })).toBeNull();

    const pageSelect = screen.getByLabelText("넣을 페이지");
    expect(within(pageSelect).getAllByRole("option").map((option) => option.textContent)).toEqual(["1페이지", "2페이지"]);
    fireEvent.change(pageSelect, { target: { value: "p2" } });
    const paste = screen.getByLabelText("OCR 결과 붙여넣기 (빈 줄로 대사 구분)");
    if (!(paste instanceof HTMLTextAreaElement)) throw new Error("textarea가 아니에요");
    expect(paste.placeholder).toBe("첫 번째 대사\n\n두 번째 대사");
    expect(screen.getByText("OCR 도구에서 복사한 텍스트를 그대로 붙여 넣으세요.")).toBeTruthy();
    const build = screen.getByRole("button", { name: "검수 대기 초안 만들기" });
    expect(blockedButton(build)).toBe(true);
    fireEvent.click(build);
    expect(props.onBuildDrafts).not.toHaveBeenCalled();

    fireEvent.change(paste, { target: { value: "첫 대사\n\n둘째 대사" } });
    expect(screen.getByText("2개 대사로 나뉘어요. 위치 정보가 없어 자동 배치로 추정해요.")).toBeTruthy();
    build.focus();
    fireEvent.click(build);
    expect(props.onBuildDrafts).toHaveBeenCalledWith({ pageId: "p2", blocks: [{ text: "첫 대사" }, { text: "둘째 대사" }] });
    expect(paste.value).toBe("");
    expect(document.activeElement).toBe(build);
    expect(blockedButton(build)).toBe(true);
    expect(screen.queryByRole("button", { name: /캔버스에 말풍선으로 넣기/u })).toBeNull();
  });

  it("초안 행에 상태·배치·말풍선 안팎·신뢰도·막힌 사유를 보이고 번역문 저장과 검수 판정을 넘긴다", () => {
    const { props } = renderSection({
      pages: [{ id: "p1", elements: [{ id: "ocr:d2" }] }, { id: "p2" }],
      skippedEmpty: 2,
      blocked: [{ draftId: "d3", reason: "needs-edit" }],
    });
    expect(screen.getByRole("status").textContent).toBe(
      "초안 3 · 번역 2 · 승인 1 · 수정 필요 1 · 미검수 0 · 미번역 1 · 인식 신뢰도 낮음 1 · 배치 없음 1",
    );
    expect(screen.getByText("글자가 없거나 잡음으로 보인 덩어리 2개는 초안에서 뺐어요.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "1페이지 OCR 초안" })).toBeTruthy();

    const first = row("어디 가?");
    expect(within(first).getByText("미번역")).toBeTruthy();
    expect(within(first).getByText("OCR 위치")).toBeTruthy();
    expect(within(first).getByText("말풍선 안")).toBeTruthy();
    expect(within(first).getByText("· 인식 신뢰도 92%")).toBeTruthy();
    expect(within(first).getByRole("button", { name: "승인" }).hasAttribute("disabled")).toBe(true);
    expect(within(first).queryByText("캔버스에 넣음")).toBeNull();
    expect(within(first).queryByRole("button", { name: "원문 고치기" })).toBeNull();
    const translation = translationField(first);
    expect(document.getElementById(translation.getAttribute("aria-describedby") ?? "")?.textContent).toBe("어디 가?");
    expect(translation.getAttribute("placeholder")).toBe("번역문을 입력하거나 번역 결과를 기다리세요");
    const save = within(first).getByRole("button", { name: "번역문 저장" });
    expect(blockedButton(save)).toBe(true);
    fireEvent.change(translation, { target: { value: "Where to?" } });
    expect(save.getAttribute("aria-disabled")).toBe("false");
    save.focus();
    fireEvent.click(save);
    expect(props.onTranslationChange).toHaveBeenCalledWith("d1", "Where to?");
    // 저장한 뒤 막혀도 초점은 버튼에 남는다(키보드 사용자가 자리를 잃지 않는다).
    expect(document.activeElement).toBe(save);
    expect(blockedButton(save)).toBe(true);

    const second = row("쾅");
    expect(within(second).getByText("승인", { selector: "span" })).toBeTruthy();
    expect(within(second).getByText("말풍선 밖")).toBeTruthy();
    expect(within(second).getByText("캔버스에 넣음")).toBeTruthy();
    expect(within(second).getByText("· 인식 신뢰도 41% — 원문을 꼭 확인하세요")).toBeTruthy();
    const approve = within(second).getByRole("button", { name: "승인" });
    expect(approve.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(approve);
    expect(props.onReviewChange).toHaveBeenCalledWith("d2", null);

    const third = row("잠깐만");
    expect(within(third).getByText("배치 없음")).toBeTruthy();
    expect(within(third).getByText("· 반영 보류: 수정 필요로 표시됐어요")).toBeTruthy();
    const needsEdit = within(third).getByRole("button", { name: "수정 필요" });
    expect(needsEdit.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(first).getByRole("button", { name: "수정 필요" }));
    expect(props.onReviewChange).not.toHaveBeenCalledWith("d1", "needs-edit");

    const importButton = screen.getByRole("button", { name: "승인된 1개 캔버스에 말풍선으로 넣기" });
    fireEvent.click(importButton);
    expect(props.onImportApproved).toHaveBeenCalledTimes(1);
  });

  it("승인된 초안이 없으면 반영 버튼을 끄고, 초안이 비었으면 읽을 대사가 없다고 알린다", () => {
    const { rerender, props } = renderSection({ drafts: DRAFTS.slice(0, 1) });
    expect(screen.getByRole("button", { name: "승인된 0개 캔버스에 말풍선으로 넣기" }).hasAttribute("disabled")).toBe(true);
    rerender(<StudioDialogueOcrImportSection {...props} drafts={[]} />);
    expect(screen.getByText("읽을 수 있는 대사가 없었어요.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /캔버스에 말풍선으로 넣기/u })).toBeNull();
  });

  it("초안 묶음에서 빠진 초안의 편집 중 글은 버려, 같은 id가 다시 와도 예전 글이 보이지 않는다", () => {
    const { rerender, props } = renderSection({ drafts: DRAFTS.slice(0, 1) });
    fireEvent.change(translationField(row("어디 가?")), { target: { value: "저장하지 않은 번역" } });
    rerender(<StudioDialogueOcrImportSection {...props} drafts={DRAFTS.slice(1, 2)} />);
    rerender(<StudioDialogueOcrImportSection {...props} drafts={[makeDraft({ id: "d1", sourceText: "다시 읽은 대사" })]} />);
    expect(translationField(row("다시 읽은 대사")).value).toBe("");
  });

  it("다른 언어로 번역돼 막힌 초안에 그 사유를 붙인다", () => {
    renderSection({ blocked: [{ draftId: "d2", reason: "other-locale" }] });
    expect(within(row("쾅")).getByText("· 반영 보류: 넣을 언어와 다른 언어로 번역됐어요")).toBeTruthy();
  });
});

describe("StudioDialogueOcrImportSection — 기기 안 읽기", () => {
  it("읽기 카드를 맨 위에 두고, 초안이 생기면 번역 컨트롤과 기기 반영 버튼을 흐름 순서대로 놓는다", () => {
    const device = makeDevice();
    const { rerender, props } = renderSection({ drafts: null, device });
    expect(screen.getByText("이미지에서 글자를 읽거나 읽은 대사를 붙여 넣으면 읽기 순서대로 검수 대기 초안이 만들어져요.")).toBeTruthy();
    const heading = screen.getByRole("heading", { name: "이미지에서 글자 읽기" });
    const pasteLabel = screen.getByText("OCR 결과 붙여넣기 (빈 줄로 대사 구분)");
    expect(heading.compareDocumentPosition(pasteLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: "무료 AI로 번역하기 (영어)" })).toBeNull();

    rerender(<StudioDialogueOcrImportSection {...props} device={device} drafts={DRAFTS} />);
    const translate = screen.getByRole("button", { name: "무료 AI로 번역하기 (영어)" });
    expect(pasteLabel.compareDocumentPosition(translate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 기기 반영 버튼은 승인 수(1)가 아니라 importer.approvedCount·eraseCount·blocker를 따른다.
    const importButton = screen.getByRole("button", { name: "승인된 3개: 원래 글자를 지우고 번역문 넣기" });
    expect(importButton.getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(importButton);
    expect(props.onImportApproved).toHaveBeenCalledTimes(1);
    expect(device.onImport).not.toHaveBeenCalled();

    rerender(
      <StudioDialogueOcrImportSection
        {...props}
        drafts={DRAFTS}
        device={makeDevice({ importer: { ...device.importer, blocker: { reason: "rights" } }, importedDraftIds: new Set(["d1"]) })}
      />,
    );
    expect(blockedButton(screen.getByRole("button", { name: "승인된 3개: 원래 글자를 지우고 번역문 넣기" }))).toBe(true);
    expect(screen.getByText("글자를 지우고 넣으려면 권리 확인이 필요해요.")).toBeTruthy();
    expect(within(row("어디 가?")).getByText("캔버스에 넣음")).toBeTruthy();
    expect(within(row("쾅")).queryByText("캔버스에 넣음")).toBeNull();
  });

  it("요약부터 초안·권리 확인·백업까지 한 스크롤 영역에 두고, 아래 띠에는 반영 알림과 버튼만 남긴다(UL-1)", () => {
    const { container } = renderSection({ device: makeDevice() });
    const scroll = container.querySelector<HTMLElement>("[data-ocr-drafts-scroll]");
    const bar = container.querySelector<HTMLElement>("[data-ocr-import-bar]");
    if (!scroll || !bar) throw new Error("스크롤 영역이나 반영 띠가 없어요");
    // 스크롤 영역은 8rem 밑으로 줄지 않고, 낮은 창(32rem 이하)에서는 풀려 섹션 전체가 함께 스크롤된다.
    expect(scroll.className).toContain("min-h-32");
    expect(scroll.className).toContain("overflow-y-auto");
    expect(scroll.className).toContain("[@media(max-height:32rem)]:overflow-visible");
    expect(scroll.parentElement?.className).toContain("overflow-y-auto");
    for (const inside of [
      screen.getByText(/^초안 3 · 번역 2/u),
      screen.getByRole("heading", { name: "이미지에서 글자 읽기" }),
      screen.getByLabelText("OCR 결과 붙여넣기 (빈 줄로 대사 구분)"),
      row("잠깐만"),
      screen.getByRole("checkbox", { name: /글자를 지우고 번역문을 넣을 권리가 있어요/u }),
      screen.getByRole("checkbox", { name: "원본 그림을 숨긴 레이어로 남기기" }),
    ]) {
      expect(scroll.contains(inside)).toBe(true);
    }
    // 권리 확인은 마지막 초안 뒤에 온다.
    const rights = screen.getByRole("checkbox", { name: /글자를 지우고 번역문을 넣을 권리가 있어요/u });
    expect(row("잠깐만").compareDocumentPosition(rights) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(bar).queryByRole("checkbox")).toBeNull();
    expect(within(bar).getByRole("button", { name: "승인된 3개: 원래 글자를 지우고 번역문 넣기" })).toBeTruthy();
    expect(bar.className).toContain("shrink-0");
  });

  it("원문과 번역문에 그 언어를 lang 으로 단다 — 원문은 글자로, 번역문은 번역 언어 또는 넣을 언어로(UL-12)", () => {
    const drafts: readonly OcrImportDraft[] = [
      makeDraft({ id: "k1", sourceText: "어디 가?" }),
      makeDraft({ id: "e1", sourceText: "WAIT!", translation: "기다려!", translationLocale: "zh-hans", status: null }),
      makeDraft({ id: "c1", sourceText: "123", translation: "Xin chào", translationLocale: "베트남어" }),
    ];
    renderSection({ drafts, device: makeDevice() });
    const korean = row("어디 가?");
    expect(document.getElementById(translationField(korean).getAttribute("aria-describedby") ?? "")?.getAttribute("lang")).toBe("ko");
    // 번역이 아직 없으면 넣을 언어(패널의 대상 로케일)로 입력을 받는다.
    expect(translationField(korean).getAttribute("lang")).toBe("en");
    const english = row("WAIT!");
    expect(within(english).getByText("WAIT!").getAttribute("lang")).toBe("en");
    expect(translationField(english).getAttribute("lang")).toBe("zh-Hans");
    // 글자로 언어를 알 수 없는 원문과 언어 코드가 아닌 직접 입력 로케일은 부모의 lang을 따른다.
    const custom = row("123");
    expect(within(custom).getByText("123").hasAttribute("lang")).toBe(false);
    expect(translationField(custom).hasAttribute("lang")).toBe(false);

    fireEvent.click(within(korean).getByRole("button", { name: "원문 고치기" }));
    const editor = within(korean).getByRole("textbox", { name: "OCR 원문" });
    expect(editor.getAttribute("lang")).toBe("ko");
    fireEvent.change(editor, { target: { value: "Where to?" } });
    expect(editor.getAttribute("lang")).toBe("en");
  });

  it("넣을 언어와 다른 언어로 번역된 초안에는 그 언어 배지를 붙인다", () => {
    const drafts: readonly OcrImportDraft[] = [
      makeDraft({ id: "j1", sourceText: "어디 가?", translation: "どこ行くの?", translationLocale: "ja", status: "approved" }),
      makeDraft({ id: "n1", sourceText: "쾅", translation: "Bang", translationLocale: "en", status: "approved" }),
    ];
    renderSection({ drafts, device: makeDevice() });
    expect(within(row("어디 가?")).getByText("일본어 번역")).toBeTruthy();
    expect(within(row("쾅")).queryByText(/ 번역$/u)).toBeNull();
  });

  it("다시 읽은 묶음이 예전 초안에서 이어받은 일과 옮기지 못한 일을 알린다(UL-5)", () => {
    const { rerender, props } = renderSection({ device: makeDevice() });
    const live = () => {
      const node = screen.getAllByRole("status").find((element) => element.getAttribute("aria-atomic") === "true" && element.querySelector("p") !== null);
      return node ?? null;
    };
    expect(live()).toBeNull();
    rerender(<StudioDialogueOcrImportSection {...props} device={makeDevice({ carryOver: { carried: 2, dropped: 1 } })} />);
    expect(screen.getByText("예전 초안 2개에서 번역과 검수를 이어받았어요.")).toBeTruthy();
    const dropped = screen.getByText("예전 초안 1개는 같은 글자를 찾지 못해 번역과 검수를 옮기지 못했어요. 새 초안을 확인해 주세요.");
    expect(dropped.className).toContain("text-warn");
    expect(live()?.getAttribute("aria-live")).toBe("polite");
  });

  it("원문을 고쳐 저장하면 넘기고, Esc는 고치기를 그만두며, 닫으면 원문 고치기 버튼으로 초점을 돌려준다", () => {
    const device = makeDevice();
    renderSection({ device });
    const first = row("어디 가?");
    const toggle = within(first).getByRole("button", { name: "원문 고치기" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const editor = within(first).getByRole("textbox", { name: "OCR 원문" });
    if (!(editor instanceof HTMLTextAreaElement)) throw new Error("textarea가 아니에요");
    expect(document.activeElement).toBe(editor);
    expect(toggle.getAttribute("aria-controls")).toBe(editor.id);
    expect(editor.value).toBe("어디 가?");
    expect(document.getElementById(editor.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "원문을 저장하면 이 초안의 번역문과 검수 판정이 지워져요.",
    );
    const save = within(first).getByRole("button", { name: "원문 저장" });
    expect(save.hasAttribute("disabled")).toBe(true);
    fireEvent.change(editor, { target: { value: "어디 가니?" } });
    fireEvent.click(save);
    expect(device.onSourceTextChange).toHaveBeenCalledWith("d1", "어디 가니?");
    expect(within(first).queryByRole("textbox", { name: "OCR 원문" })).toBeNull();
    expect(document.activeElement).toBe(toggle);

    fireEvent.click(toggle);
    const reopened = within(first).getByRole("textbox", { name: "OCR 원문" });
    fireEvent.change(reopened, { target: { value: "버릴 원문" } });
    fireEvent.keyDown(reopened, { key: "Escape" });
    expect(within(first).queryByRole("textbox", { name: "OCR 원문" })).toBeNull();
    expect(device.onSourceTextChange).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(toggle);
  });
});

describe("StudioDialogueOcrImportSection — 영어 화면", () => {
  it("섹션 문구가 모두 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    const drafts: readonly OcrImportDraft[] = [
      makeDraft({ id: "e1", sourceText: "Where?", confidence: 0.92, placementSource: "ocr-box", kind: "bubble-text" }),
      makeDraft({ id: "e2", sourceText: "Bang", translation: "Boom", status: "approved", kind: "free-text" }),
    ];
    const { container } = renderSection({ drafts, blocked: [{ draftId: "e1", reason: "untranslated" }], skippedEmpty: 1 });
    expect(screen.getByText("Drafts 2 · translated 1 · approved 1 · needs edit 0 · unreviewed 0 · untranslated 1")).toBeTruthy();
    expect(screen.getByText(/Only approved drafts go onto the canvas\./u)).toBeTruthy();
    expect(screen.getByLabelText("Paste OCR results (blank line between lines of dialogue)").getAttribute("placeholder")).toBe("First line\n\nSecond line");
    expect(screen.getByRole("button", { name: "Create review drafts" })).toBeTruthy();
    expect(screen.getByText("Blocks left out as empty or noise: 1.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Page 1 OCR drafts" })).toBeTruthy();
    expect(within(row("Where?")).getByText("Untranslated")).toBeTruthy();
    expect(within(row("Where?")).getByText("In balloon")).toBeTruthy();
    expect(within(row("Where?")).getByText("· held back: No translation yet")).toBeTruthy();
    expect(within(row("Bang")).getByText("Outside balloons")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Put approved drafts on the canvas (1)" })).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });

  it("기기 화면의 이어받기 안내와 언어 배지도 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    const drafts: readonly OcrImportDraft[] = [
      makeDraft({ id: "j1", sourceText: "Hey", translation: "やあ", translationLocale: "ja", status: "approved" }),
    ];
    const { container } = renderSection({ drafts, device: makeDevice({ carryOver: { carried: 1, dropped: 2 } }) });
    expect(screen.getByText("Earlier drafts whose translation and review were kept: 1.")).toBeTruthy();
    expect(screen.getByText("Earlier drafts with no matching text: 2. Their translation and review weren't carried over. Check the new drafts.")).toBeTruthy();
    expect(within(row("Hey")).getByText("Japanese translation")).toBeTruthy();
    // 초안 원문·번역문(やあ) 밖의 화면 글자에는 한글이 없다.
    const chrome = (container.textContent ?? "").replace("やあ", "");
    expect(/[가-힣]/u.test(chrome)).toBe(false);
  });
});
