// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  StudioDialogueOcrDeviceControls,
  StudioDialogueOcrDeviceImportControls,
  StudioDialogueOcrDeviceImportOptions,
  StudioDialogueOcrDeviceTranslateControls,
} from "./StudioDialogueOcrDeviceControls";
import type {
  StudioDialogueOcrDeviceState,
  StudioDialogueOcrImageRef,
  StudioDialogueOcrImporterState,
  StudioDialogueOcrIssue,
  StudioDialogueOcrScanState,
  StudioDialogueOcrTranslateState,
} from "./useStudioDialogueOcrImport";

import { useI18n } from "@/shared/lib/i18n";

const IDLE: StudioDialogueOcrScanState = { phase: "idle", done: 0, total: 0, sourceElementId: null, error: null, summary: null };
const TRANSLATE: StudioDialogueOcrTranslateState = {
  pending: 2,
  targetLocale: "en",
  localeLabel: "영어",
  busy: false,
  progress: null,
  error: null,
  canRun: true,
};

function imageRef(overrides: Partial<StudioDialogueOcrImageRef> & Pick<StudioDialogueOcrImageRef, "sourceElementId">): StudioDialogueOcrImageRef {
  return { pageId: "p1", pageIndex: 0, ordinal: 1, name: null, present: true, ...overrides };
}

const STRIP = imageRef({ sourceElementId: "strip" });
const COVER = imageRef({ sourceElementId: "cover", ordinal: 2, name: "표지 그림" });
const IMPORTER: StudioDialogueOcrImporterState = {
  busy: false,
  approvedCount: 2,
  eraseCount: 0,
  locale: "en",
  localeLabel: "영어",
  eraseImages: [],
  otherLocales: [],
  blocker: null,
  notice: null,
};

function makeDevice(overrides: Partial<StudioDialogueOcrDeviceState> = {}): StudioDialogueOcrDeviceState {
  return {
    candidates: [
      { elementId: "strip", pageId: "p1", ordinal: 1, name: null, reason: null },
      { elementId: "cover", pageId: "p1", ordinal: 2, name: "표지 그림", reason: "rotated" },
    ],
    sourceElementId: "strip",
    sourceReason: null,
    onSourceChange: vi.fn(),
    scan: IDLE,
    canScan: true,
    onScan: vi.fn(),
    onCancelScan: vi.fn(),
    translate: TRANSLATE,
    onTranslate: vi.fn(),
    rightsConfirmed: false,
    onRightsConfirmedChange: vi.fn(),
    keepBackup: true,
    onKeepBackupChange: vi.fn(),
    importer: IMPORTER,
    onImport: vi.fn(),
    onSourceTextChange: vi.fn(),
    importedDraftIds: new Set<string>(),
    carryOver: { carried: 0, dropped: 0 },
    onDiscardSource: vi.fn(),
    ...overrides,
  };
}

/** 읽기 버튼이 가리키는 aria-live 상태(화면 읽기 프로그램에 알리는 문구). */
function scanLiveStatus(): HTMLElement {
  const id = screen.getByRole("button", { name: "글자 읽기" }).getAttribute("aria-describedby") ?? "";
  const element = document.getElementById(id);
  if (!element) throw new Error("읽기 상태 영역이 없어요");
  return element;
}

function importMessage(): HTMLElement {
  const element = document.querySelector<HTMLElement>("[role='status'][aria-atomic='true']");
  if (!element) throw new Error("반영 상태 영역이 없어요");
  return element;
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

describe("StudioDialogueOcrDeviceControls — 이미지에서 글자 읽기 카드", () => {
  it("그림 후보를 이름(없으면 그림 n)으로 보이고 읽을 수 없는 그림에는 표시와 이유를 붙인다", () => {
    const device = makeDevice({ sourceElementId: "cover", sourceReason: "rotated", canScan: false });
    render(<StudioDialogueOcrDeviceControls device={device} />);

    expect(screen.getByRole("heading", { name: "이미지에서 글자 읽기" })).toBeTruthy();
    const select = screen.getByLabelText("읽을 그림");
    if (!(select instanceof HTMLSelectElement)) throw new Error("select가 아니에요");
    expect(select.value).toBe("cover");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["그림 1", "표지 그림 · 읽을 수 없음"]);
    const reason = screen.getByText("돌린 그림은 아직 읽지 못해요. 회전을 0°로 바꾼 뒤 다시 시도해 주세요.");
    expect(select.getAttribute("aria-describedby")).toBe(reason.id);
    expect(reason.getAttribute("role")).toBe("status");
    const run = screen.getByRole("button", { name: "글자 읽기" });
    expect(run.hasAttribute("disabled")).toBe(true);

    fireEvent.change(select, { target: { value: "strip" } });
    expect(device.onSourceChange).toHaveBeenCalledWith("strip");
    expect(screen.getByText("가로로 쓴 한국어와 영어만 읽어요. 세로쓰기와 일본어, 중국어는 아직 지원하지 않아요.")).toBeTruthy();
  });

  it("기기 안 안내는 모델 약 25MB와 처음 쓰는 브라우저의 실행 엔진 약 30MB를 함께 알린다(UL-13)", () => {
    render(<StudioDialogueOcrDeviceControls device={makeDevice()} />);
    expect(
      screen.getByText(
        "그림은 이 기기를 떠나지 않아요. 말풍선 찾기와 글자 읽기는 브라우저 안에서 돌아요. 처음 읽을 때 글자 인식 모델 약 25MB를 내려받아요. 이 브라우저에서 기기 안 AI를 처음 쓰면 다른 기능과 함께 쓰는 실행 엔진 약 30MB도 받아요. 읽는 동안 화면이 잠깐씩 멈출 수 있어요.",
      ),
    ).toBeTruthy();
  });

  it("그림이 없으면 읽을 그림이 없다고 알리고 읽기 버튼을 끈다", () => {
    render(<StudioDialogueOcrDeviceControls device={makeDevice({ candidates: [], sourceElementId: null, canScan: false })} />);
    expect(screen.getByText("이 페이지에 읽을 수 있는 그림이 없어요.")).toBeTruthy();
    expect(screen.queryByLabelText("읽을 그림")).toBeNull();
    expect(screen.getByRole("button", { name: "글자 읽기" }).hasAttribute("disabled")).toBe(true);
  });

  it("읽을 수 있는 그림인데 협업 잠금으로 읽기가 막히면 그 이유를 읽기 버튼 곁에 알린다", () => {
    render(<StudioDialogueOcrDeviceControls device={makeDevice({ canScan: false })} />);
    const reason = screen.getByText("문서가 잠겨 있는 동안에는 글자를 읽을 수 없어요.");
    expect(reason.getAttribute("role")).toBe("status");
    expect(screen.getByLabelText("읽을 그림").getAttribute("aria-describedby")).toBe(reason.id);
    expect(screen.getByRole("button", { name: "글자 읽기" }).hasAttribute("disabled")).toBe(true);
  });

  it("읽는 동안 단계별 진행을 알리고, 취소 버튼으로 초점을 옮겼다가 끝나면 읽기 버튼으로 돌려준다", () => {
    const device = makeDevice();
    const { rerender } = render(<StudioDialogueOcrDeviceControls device={device} />);
    const run = screen.getByRole("button", { name: "글자 읽기" });
    run.focus();
    fireEvent.click(run);
    expect(device.onScan).toHaveBeenCalledTimes(1);

    const reading = (scan: Partial<StudioDialogueOcrScanState>) =>
      makeDevice({ scan: { ...IDLE, sourceElementId: "strip", ...scan }, canScan: false, onCancelScan: device.onCancelScan });
    rerender(<StudioDialogueOcrDeviceControls device={reading({ phase: "loading" })} />);
    const cancel = screen.getByRole("button", { name: "읽기 취소" });
    expect(document.activeElement).toBe(cancel);
    expect(run.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("combobox").hasAttribute("disabled")).toBe(true);
    expect(scanLiveStatus().textContent).toBe("글자 인식 모델을 준비하는 중…");
    expect(scanLiveStatus().getAttribute("aria-live")).toBe("polite");
    // 읽는 중에는 협업 잠금 안내를 붙이지 않는다(막힌 이유가 진행이다).
    expect(screen.queryByText("문서가 잠겨 있는 동안에는 글자를 읽을 수 없어요.")).toBeNull();

    rerender(<StudioDialogueOcrDeviceControls device={reading({ phase: "detect", done: 2, total: 5 })} />);
    expect(scanLiveStatus().textContent).toBe("말풍선과 글자를 찾는 중… (2/5)");

    // 줄 조각이 많으면 화면 숫자는 그대로, 화면 읽기 프로그램에는 약 1/10 걸음으로만 알린다.
    rerender(<StudioDialogueOcrDeviceControls device={reading({ phase: "read", done: 37, total: 120 })} />);
    expect(screen.getByText("글자를 읽는 중… (37/120줄)").getAttribute("aria-hidden")).toBe("true");
    expect(scanLiveStatus().textContent).toBe("글자를 읽는 중… (36/120줄)");

    fireEvent.click(cancel);
    expect(device.onCancelScan).toHaveBeenCalledTimes(1);
    rerender(<StudioDialogueOcrDeviceControls device={makeDevice({ scan: { ...IDLE, sourceElementId: "strip" } })} />);
    expect(screen.queryByRole("button", { name: "읽기 취소" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "글자 읽기" }));
    expect(scanLiveStatus().textContent).toBe("읽기를 취소했어요.");
  });

  it("다른 곳에 있는 초점은 읽기가 시작돼도 옮기지 않는다", () => {
    const outside = document.createElement("textarea");
    document.body.append(outside);
    const { rerender } = render(<StudioDialogueOcrDeviceControls device={makeDevice()} />);
    outside.focus();
    rerender(<StudioDialogueOcrDeviceControls device={makeDevice({ scan: { ...IDLE, phase: "loading", sourceElementId: "strip" }, canScan: false })} />);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("마지막 읽기 결과를 요약하고 건너뛴 세로쓰기도 알리며, 같은 그림을 다시 읽으면 무엇이 바뀌는지 미리 알린다(UL-5)", () => {
    const summary = { sourceElementId: "strip", bubbles: 6, blocks: 8, skippedVertical: 1, skippedEmpty: 0, totalMs: 3210 };
    const { rerender } = render(<StudioDialogueOcrDeviceControls device={makeDevice({ scan: { ...IDLE, sourceElementId: "strip", summary } })} />);
    expect(scanLiveStatus().textContent).toBe(
      "말풍선 6개를 찾고 글자 덩어리 8개를 읽었어요(3.2초). 세로쓰기로 보이는 글자 1곳은 건너뛰었어요.",
    );
    const hint = "이 그림을 다시 읽으면 초안을 새로 만들어요. 원문과 자리가 같은 초안은 번역과 검수를 이어받아요.";
    expect(screen.getByText(hint)).toBeTruthy();
    // 다른 그림을 고르면(그 그림은 아직 읽지 않았다) 다시 읽기 안내를 거둔다.
    rerender(<StudioDialogueOcrDeviceControls device={makeDevice({ sourceElementId: "cover", scan: { ...IDLE, sourceElementId: "strip", summary } })} />);
    expect(screen.queryByText(hint)).toBeNull();
  });

  it.each<[string, StudioDialogueOcrIssue, string]>([
    ["글자 없음", { code: "noText", detail: { bubbles: 0, skippedVertical: 2, skippedEmpty: 0 } }, "그림에서 글자를 찾지 못했어요. 글자가 있는 그림인지 확인해 주세요. 세로쓰기로 보이는 글자 2곳은 건너뛰었어요."],
    ["줄이 너무 많음", { code: "tooLong", detail: { lines: 612, limit: 600 } }, "글줄이 너무 많아요(612줄). 한 번에 600줄까지 읽을 수 있으니 그림을 나눈 뒤 다시 읽어 주세요."],
    ["조각이 너무 많음", { code: "tooLong", detail: { slices: 41, limit: 40 } }, "그림이 너무 길어요(41조각). 한 번에 40조각까지 읽을 수 있으니 컷 자동 감지로 나눈 뒤 다시 읽어 주세요."],
    ["모델 HTTP 오류", { code: "modelLoad", detail: { status: 503 } }, "글자 인식 모델을 내려받지 못했어요(HTTP 503). 잠시 뒤 다시 시도해 주세요."],
    // 실행 엔진 초기화 실패는 그 페이지에 남으므로 새로고침을 안내한다.
    ["모델·엔진 불러오기 실패", { code: "modelLoad", detail: {} }, "글자 인식 모델을 불러오지 못했어요. 네트워크를 확인하고 페이지를 새로고침한 뒤 다시 시도해 주세요."],
    ["읽기 크기 초과", { code: "tooLargeRead", detail: { pixels: 40_000_000, limit: 33_554_432 } }, "그림이 너무 커요(40,000,000 화소). 컷 자동 감지로 나누거나 33,554,432 화소 이하로 줄인 뒤 다시 읽어 주세요."],
    ["메모리 부족", { code: "memory", detail: {} }, "기기 메모리가 모자라 그림을 처리하지 못했어요. 다른 탭을 닫거나 컷 자동 감지로 그림을 나눈 뒤 다시 시도해 주세요."],
    ["다른 사이트 그림", { code: "unreadable", detail: {} }, "그림 픽셀을 읽지 못했어요. 다른 사이트에서 가져온 그림일 수 있으니 그림 파일을 다시 올려 주세요."],
  ])("읽기 오류(%s)는 detail 에 맞는 문구를 보인다", (_label, error, text) => {
    render(<StudioDialogueOcrDeviceControls device={makeDevice({ scan: { ...IDLE, sourceElementId: "strip", error } })} />);
    expect(scanLiveStatus().textContent).toBe(text);
  });

  it.each<[string, "masked" | "teamAsset" | "linked3d", string]>([
    // UL-4: 마스크를 "적용"하는 명령은 없다 — 실제로 되는 일(끄기·삭제)을 안내한다.
    ["레이어 마스크", "masked", "레이어 마스크가 켜진 그림은 아직 읽거나 지울 수 없어요. 마스크를 끄거나 삭제한 뒤 다시 시도해 주세요."],
    ["팀 문서 소재", "teamAsset", "팀 문서에서 함께 쓰는 소재는 읽거나 지울 수 없어요. 편집 가능한 복사본을 만들어 그 복사본을 읽어 주세요."],
    ["연결된 3D", "linked3d", "연결된 3D 장면에서 나온 그림은 읽거나 지울 수 없어요. 편집 가능한 복사본을 만들어 그 복사본을 읽어 주세요."],
  ])("읽을 수 없는 그림(%s)은 되는 다음 행동을 알린다", (_label, sourceReason, text) => {
    render(<StudioDialogueOcrDeviceControls device={makeDevice({ sourceReason, canScan: false })} />);
    expect(screen.getByText(text).getAttribute("role")).toBe("status");
    expect(screen.queryByText(/마스크를 적용/u)).toBeNull();
  });

  it("지금 고른 그림이 아닌 그림의 결과는 보이지 않는다", () => {
    const error: StudioDialogueOcrIssue = { code: "inference", detail: {} };
    render(<StudioDialogueOcrDeviceControls device={makeDevice({ scan: { ...IDLE, sourceElementId: "cover", error } })} />);
    expect(scanLiveStatus().textContent).toBe("");
    expect(screen.queryByText("기기에서 글자 인식을 실행하지 못했어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.")).toBeNull();
  });
});

describe("StudioDialogueOcrDeviceTranslateControls — 무료 AI 번역", () => {
  it("대상 언어를 버튼에 보이고 누르면 번역을 시작하며, 그림을 보내지 않는다고 안내한다", () => {
    const device = makeDevice();
    render(<StudioDialogueOcrDeviceTranslateControls device={device} />);
    const button = screen.getByRole("button", { name: "무료 AI로 번역하기 (영어)" });
    const notice = screen.getByText(/읽은 글자만 ToonStudio 서버의 텍스트 AI로 보내요/u);
    expect(button.getAttribute("aria-describedby")).toBe(notice.id);
    expect(button.getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(button);
    expect(device.onTranslate).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Partial<StudioDialogueOcrTranslateState>, string]>([
    ["묶음 진행", { busy: true, canRun: false, progress: { done: 1, total: 3 } }, "무료 AI로 번역하는 중… (1/3 묶음)"],
    ["진행 수 없음", { busy: true, canRun: false }, "무료 AI로 번역하는 중…"],
    ["모두 번역됨", { pending: 0, canRun: false }, "모든 초안에 번역문이 있어요."],
    ["협업 잠금", { canRun: false }, "문서가 잠겨 있는 동안에는 번역을 시작할 수 없어요."],
  ])("번역 상태(%s)를 aria-live 로 알리고 버튼을 막는다", (_label, translate, text) => {
    const device = makeDevice({ translate: { ...TRANSLATE, ...translate } });
    render(<StudioDialogueOcrDeviceTranslateControls device={device} />);
    expect(screen.getByText(text).getAttribute("role")).toBe("status");
    const button = screen.getByRole("button", { name: "무료 AI로 번역하기 (영어)" });
    expect(blockedButton(button)).toBe(true);
    fireEvent.click(button);
    expect(device.onTranslate).not.toHaveBeenCalled();
  });

  it("키보드로 번역을 누르면 번역 중에도 끝난 뒤에도 초점이 버튼에 남는다(UL-2)", () => {
    const device = makeDevice();
    const { rerender } = render(<StudioDialogueOcrDeviceTranslateControls device={device} />);
    const button = screen.getByRole("button", { name: "무료 AI로 번역하기 (영어)" });
    button.focus();
    fireEvent.click(button);
    expect(device.onTranslate).toHaveBeenCalledTimes(1);
    rerender(<StudioDialogueOcrDeviceTranslateControls device={makeDevice({ translate: { ...TRANSLATE, busy: true, canRun: false } })} />);
    expect(document.activeElement).toBe(button);
    expect(blockedButton(button)).toBe(true);
    rerender(<StudioDialogueOcrDeviceTranslateControls device={makeDevice({ translate: { ...TRANSLATE, pending: 0, canRun: false } })} />);
    expect(document.activeElement).toBe(button);
    expect(screen.getByText("모든 초안에 번역문이 있어요.").getAttribute("role")).toBe("status");
  });

  it.each([["빈 값", ""], ["원문", "source"]])("대상 언어가 %s이면 번역을 막고 고를 곳을 알린다", (_label, targetLocale) => {
    const device = makeDevice({ translate: { ...TRANSLATE, targetLocale, localeLabel: targetLocale } });
    render(<StudioDialogueOcrDeviceTranslateControls device={device} />);
    const button = screen.getByRole("button", { name: "무료 AI로 번역하기 (—)" });
    expect(blockedButton(button)).toBe(true);
    fireEvent.click(button);
    expect(device.onTranslate).not.toHaveBeenCalled();
    expect(screen.getByText("대상 언어를 먼저 골라 주세요. OCR 가져오기를 끄면 나오는 번역 화면에서 고를 수 있어요.").getAttribute("role")).toBe("status");
  });

  it("실행부가 만든 오류 문구를 그대로 보인다", () => {
    render(<StudioDialogueOcrDeviceTranslateControls device={makeDevice({ translate: { ...TRANSLATE, error: "AI 번역 요청이 잠시 막혔어요." } })} />);
    expect(screen.getByText("AI 번역 요청이 잠시 막혔어요.")).toBeTruthy();
  });
});

describe("StudioDialogueOcrDeviceImportOptions — 초안 목록 뒤 반영 설정", () => {
  it("지울 글자도 다른 언어 초안도 없으면 그리지 않는다", () => {
    const { container } = render(<StudioDialogueOcrDeviceImportOptions device={makeDevice()} />);
    expect(container.textContent).toBe("");
  });

  it("권리 확인은 이번에 지울 그림 목록(다른 페이지 그림 포함)으로 설명하고, 백업은 문서 크기 안내로 설명한다(UL-3·AR-8)", () => {
    const device = makeDevice({
      importer: {
        ...IMPORTER,
        eraseCount: 3,
        eraseImages: [STRIP, imageRef({ sourceElementId: "far", pageId: "p2", pageIndex: 1, ordinal: 1, name: "2화 표지" })],
      },
    });
    render(<StudioDialogueOcrDeviceImportOptions device={device} />);
    const rights = screen.getByRole("checkbox", { name: "이번에 지울 그림은 내 작품이거나 권리자에게 허락받았어요. 글자를 지우고 번역문을 넣을 권리가 있어요." });
    const images = screen.getByText("지울 그림 2장: 그림 1, 2페이지 2화 표지");
    expect(rights.getAttribute("aria-describedby")).toBe(images.id);
    expect(screen.queryByText(/이 그림의 글자를/u)).toBeNull();
    const backup = screen.getByRole("checkbox", { name: "원본 그림을 숨긴 레이어로 남기기" });
    const size = screen.getByText("지운 그림은 PNG로 저장돼 JPEG 원본보다 몇 배 커질 수 있어요. 백업을 남기면 원본 크기만큼 더 늘어요.");
    expect(backup.getAttribute("aria-describedby")).toBe(size.id);
    if (!(rights instanceof HTMLInputElement) || !(backup instanceof HTMLInputElement)) throw new Error("체크박스가 아니에요");
    expect(rights.checked).toBe(false);
    expect(backup.checked).toBe(true);
    expect(screen.getByText("번역문을 넣을 언어: 영어")).toBeTruthy();

    fireEvent.click(rights);
    expect(device.onRightsConfirmedChange).toHaveBeenCalledWith(true);
    fireEvent.click(backup);
    expect(device.onKeepBackupChange).toHaveBeenCalledWith(false);
  });

  it("다른 언어로 번역돼 이번에 넣지 않는 승인 초안을 언어별로 알린다(지울 글자가 없어도)", () => {
    render(
      <StudioDialogueOcrDeviceImportOptions
        device={makeDevice({ importer: { ...IMPORTER, otherLocales: [{ locale: "ja", localeLabel: "일본어", count: 2 }] } })}
      />,
    );
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText("번역문을 넣을 언어: 영어")).toBeTruthy();
    expect(screen.getByText("승인 초안 2개는 일본어 번역이라 이번에는 넣지 않아요. 넣으려면 번역 화면에서 대상 언어를 바꿔 주세요.")).toBeTruthy();
  });
});

describe("StudioDialogueOcrDeviceImportControls — 반영", () => {
  it("지울 글자가 없으면 승인 수로 넣고, 버튼은 넘겨받은 onImport를 부른다", () => {
    const device = makeDevice();
    const onImport = vi.fn();
    render(<StudioDialogueOcrDeviceImportControls device={device} onImport={onImport} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    const button = screen.getByRole("button", { name: "승인된 2개 캔버스에 말풍선으로 넣기" });
    fireEvent.click(button);
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(device.onImport).not.toHaveBeenCalled();
  });

  it("지울 기기 초안이 있으면 버튼 문구가 바뀌고 권리 확인 전에는 막힌 이유를 알린다", () => {
    const onImport = vi.fn();
    render(<StudioDialogueOcrDeviceImportControls device={makeDevice({ importer: { ...IMPORTER, eraseCount: 2, eraseImages: [STRIP], blocker: { reason: "rights" } } })} onImport={onImport} />);
    // 권리 확인·백업 체크박스는 스크롤 영역의 반영 설정에 있고, 반영 띠에는 알림과 버튼만 있다(UL-1).
    expect(screen.queryByRole("checkbox")).toBeNull();
    const button = screen.getByRole("button", { name: "승인된 2개: 원래 글자를 지우고 번역문 넣기" });
    expect(blockedButton(button)).toBe(true);
    fireEvent.click(button);
    expect(onImport).not.toHaveBeenCalled();
    expect(importMessage().textContent).toBe("글자를 지우고 넣으려면 권리 확인이 필요해요.");
    expect(button.getAttribute("aria-describedby")).toBe(importMessage().id);
  });

  it.each<[string, Partial<StudioDialogueOcrImporterState>, string]>([
    ["그림이 바뀜", { blocker: { reason: "stale", sourceElementId: "strip", image: STRIP } }, "그림 1: 읽은 뒤 그림이 바뀌었어요. 그림을 다시 읽거나 이 그림의 초안을 버려 주세요."],
    ["다른 페이지 그림이 지워짐", { blocker: { reason: "stale", sourceElementId: "gone", image: { sourceElementId: "gone", pageId: "p3", pageIndex: 2, ordinal: null, name: null, present: false } } }, "3페이지: 읽은 뒤 그림이 지워져 다시 읽을 수 없어요. 이 그림의 초안을 버려 주세요."],
    ["클리핑", { blocker: { reason: "error", sourceElementId: "cover", image: COVER, code: "clipped", detail: {} } }, "표지 그림: 클리핑된 그림은 원본을 남길 수 없어요. 백업을 끄거나 클리핑을 풀어 주세요."],
    ["지우기 크기 초과(다른 페이지)", { blocker: { reason: "error", sourceElementId: "far", image: imageRef({ sourceElementId: "far", pageId: "p2", pageIndex: 1, ordinal: 3 }), code: "tooLargeErase", detail: { pixels: 20_000_000, limit: 16_777_216 } } }, "2페이지 그림 3: 이 그림은 16,777,216 화소를 넘어 기기에서 지우지 못해요. 컷 자동 감지로 나눈 뒤 다시 시도해 주세요."],
    ["대상 언어", { blocker: { reason: "locale", locale: "" } }, "번역문을 넣을 언어를 먼저 골라 주세요."],
    // UL-6: 협업 잠금은 기다려도 풀리지 않을 수 있어(보기 권한·다시 불러오기) 시간을 약속하지 않는다.
    ["협업 잠금", { blocker: { reason: "locked" } }, "문서가 잠겨 있어 지금은 넣을 수 없어요. 편집 권한이 있는지, 문서를 다시 불러와야 하는지 확인해 주세요."],
    ["검토 잠금 페이지", { blocker: { reason: "reviewLocked", pageId: "p2", pageIndex: 1, cause: "import" } }, "2페이지가 검토 잠금 상태라 넣을 수 없어요. 그 페이지의 검토 잠금을 해제한 뒤 다시 시도해 주세요."],
    ["언어 전환이 검토 잠금 페이지를 바꿈", { blocker: { reason: "reviewLocked", pageId: "p4", pageIndex: 3, cause: "locale" } }, "영어 번역을 넣으면 모든 페이지의 대사가 그 언어로 바뀌어, 검토 잠금된 4페이지도 바뀌어요. 그 페이지의 검토 잠금을 해제한 뒤 다시 시도해 주세요."],
    ["검토 잠금(페이지 모름)", { blocker: { reason: "reviewLocked", pageId: "gone", pageIndex: -1, cause: "import" } }, "검토 잠금된 페이지가 있어 넣을 수 없어요. 검토 잠금을 해제한 뒤 다시 시도해 주세요."],
    ["승인 없음", { blocker: { reason: "nothing" }, approvedCount: 0 }, ""],
  ])("반영을 막는 이유(%s)를 알리고 버튼을 막는다", (_label, importer, text) => {
    render(<StudioDialogueOcrDeviceImportControls device={makeDevice({ importer: { ...IMPORTER, ...importer } })} onImport={vi.fn()} />);
    expect(importMessage().textContent).toBe(text);
    expect(blockedButton(screen.getByRole("button", { name: /승인된 \d+개/u }))).toBe(true);
    expect(screen.queryByText(/잠시 뒤/u)).toBeNull();
  });

  it("바뀌었거나 지워진 그림은 그 그림의 초안 버리기를 내밀고, 버리면 초점을 반영 버튼으로 옮긴다(DF-8)", () => {
    const device = makeDevice({
      importer: { ...IMPORTER, eraseCount: 1, blocker: { reason: "stale", sourceElementId: "gone", image: { sourceElementId: "gone", pageId: "p1", pageIndex: 0, ordinal: null, name: null, present: false } } },
    });
    render(<StudioDialogueOcrDeviceImportControls device={device} onImport={vi.fn()} />);
    const discard = screen.getByRole("button", { name: "이 그림의 초안 버리기" });
    expect(discard.getAttribute("aria-describedby")).toBe(importMessage().id);
    discard.focus();
    fireEvent.click(discard);
    expect(device.onDiscardSource).toHaveBeenCalledWith("gone");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /승인된 \d+개/u }));
  });

  it.each<[string, Partial<StudioDialogueOcrImporterState>, boolean]>([
    ["팀 문서 소재는 끝내 지울 수 없어 버리기를 내민다", { blocker: { reason: "error", sourceElementId: "cover", image: COVER, code: "teamAsset", detail: {} } }, true],
    ["클리핑은 백업을 끄면 풀리므로 버리기를 내밀지 않는다", { blocker: { reason: "error", sourceElementId: "cover", image: COVER, code: "clipped", detail: {} } }, false],
    ["지난 반영이 바뀐 그림 때문에 실패했으면 버리기를 내민다", { notice: { reason: "stale", sourceElementId: "strip", image: STRIP } }, true],
    ["반영 중에는 버리지 않는다", { busy: true, blocker: { reason: "busy" }, notice: { reason: "stale", sourceElementId: "strip", image: STRIP } }, false],
  ])("%s", (_label, importer, offered) => {
    render(<StudioDialogueOcrDeviceImportControls device={makeDevice({ importer: { ...IMPORTER, ...importer } })} onImport={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "이 그림의 초안 버리기" }) !== null).toBe(offered);
  });

  it("반영 중에는 진행 문구를 알리고, 누른 버튼의 초점은 반영 중에도 끝난 뒤에도 남는다(UL-2)", () => {
    const onImport = vi.fn();
    const ready = makeDevice({ importer: { ...IMPORTER, eraseCount: 2, eraseImages: [STRIP] } });
    const { rerender } = render(<StudioDialogueOcrDeviceImportControls device={ready} onImport={onImport} />);
    const button = screen.getByRole("button", { name: "승인된 2개: 원래 글자를 지우고 번역문 넣기" });
    button.focus();
    fireEvent.click(button);
    expect(onImport).toHaveBeenCalledTimes(1);

    rerender(<StudioDialogueOcrDeviceImportControls device={makeDevice({ importer: { ...IMPORTER, eraseCount: 2, busy: true, blocker: { reason: "busy" } } })} onImport={onImport} />);
    expect(screen.getByRole("button", { name: "지우고 넣는 중…" })).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(blockedButton(button)).toBe(true);
    expect(importMessage().textContent).toBe("지우고 넣는 중…");

    rerender(
      <StudioDialogueOcrDeviceImportControls
        device={makeDevice({ importer: { ...IMPORTER, approvedCount: 0, blocker: { reason: "nothing" }, notice: { reason: "done", imported: 2, deviceImported: 2 } } })}
        onImport={onImport}
      />,
    );
    expect(document.activeElement).toBe(button);
    expect(importMessage().textContent).toBe("2개를 넣었어요. 되돌리기 한 번으로 모두 되돌릴 수 있어요.");
  });

  it.each<[string, Partial<StudioDialogueOcrImporterState>, string, string]>([
    ["완료", { blocker: { reason: "nothing" }, notice: { reason: "done", imported: 3, deviceImported: 2 } }, "3개를 넣었어요. 되돌리기 한 번으로 모두 되돌릴 수 있어요.", "text-good"],
    ["커밋 거절", { notice: { reason: "refused" } }, "지금은 문서를 고칠 수 없어요. 잠시 뒤 다시 시도해 주세요.", "text-warn"],
    ["승인이 바뀜", { notice: { reason: "nothing" } }, "그사이 승인이 바뀌어 넣을 초안이 없었어요.", "text-warn"],
    ["지우기 실패", { notice: { reason: "error", sourceElementId: null, image: null, code: "inference", detail: {} } }, "기기에서 글자 인식을 실행하지 못했어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.", "text-warn"],
    ["지운 그림 저장 실패", { notice: { reason: "error", sourceElementId: "strip", image: STRIP, code: "encode", detail: {} } }, "그림 1: 지운 그림을 저장하지 못해 문서를 바꾸지 않았어요. 다시 시도해 주세요.", "text-warn"],
    ["막는 이유가 먼저", { blocker: { reason: "rights" }, eraseCount: 1, notice: { reason: "done", imported: 1, deviceImported: 1 } }, "글자를 지우고 넣으려면 권리 확인이 필요해요.", "text-warn"],
  ])("지난 반영 결과(%s)를 알린다", (_label, importer, text, tone) => {
    render(<StudioDialogueOcrDeviceImportControls device={makeDevice({ importer: { ...IMPORTER, ...importer } })} onImport={vi.fn()} />);
    expect(importMessage().textContent).toBe(text);
    expect(importMessage().className).toContain(tone);
  });
});

describe("영어 화면", () => {
  it("네 컨트롤이 모두 영어 문구와 화면 언어의 언어 이름으로 보인다", () => {
    useI18n.setState({ lang: "en" });
    const device = makeDevice({
      candidates: [
        { elementId: "strip", pageId: "p1", ordinal: 1, name: null, reason: null },
        { elementId: "cover", pageId: "p1", ordinal: 2, name: "Cover art", reason: "locked" },
      ],
      scan: { ...IDLE, phase: "detect", done: 2, total: 5, sourceElementId: "strip" },
      canScan: false,
      importer: {
        ...IMPORTER,
        eraseCount: 2,
        eraseImages: [STRIP, imageRef({ sourceElementId: "far", pageId: "p2", pageIndex: 1, ordinal: 4 })],
        otherLocales: [{ locale: "ja", localeLabel: "일본어", count: 1 }],
        blocker: { reason: "stale", sourceElementId: "far", image: imageRef({ sourceElementId: "far", pageId: "p2", pageIndex: 1, ordinal: 4 }) },
      },
    });
    const { container } = render(
      <>
        <StudioDialogueOcrDeviceControls device={device} />
        <StudioDialogueOcrDeviceTranslateControls device={device} />
        <StudioDialogueOcrDeviceImportOptions device={device} />
        <StudioDialogueOcrDeviceImportControls device={device} onImport={vi.fn()} />
      </>,
    );
    expect(screen.getByRole("heading", { name: "Read text from an image" })).toBeTruthy();
    const select = screen.getByLabelText("Image to read");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["Image 1", "Cover art · can't be read"]);
    expect(screen.getByRole("button", { name: "Read text" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel reading" })).toBeTruthy();
    expect(screen.getAllByText("Finding balloons and text… (2/5)")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Translate with free AI (English)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Erase original text and letter approved drafts (2)" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "These images are my own work or I have permission, so I have the right to erase and replace their text." })).toBeTruthy();
    expect(screen.getByText("Images to erase (2): Image 1, Image 4 on page 2")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Keep the original image as a hidden layer" })).toBeTruthy();
    expect(screen.getByText("Translations go to: English")).toBeTruthy();
    expect(screen.getByText("Approved drafts translated into Japanese: 1. They won't be added this time. To add them, change the target language on the translation screen.")).toBeTruthy();
    expect(screen.getByText("Image 4 on page 2: The image changed after reading. Read it again or discard its drafts.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Discard this image's drafts" })).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
