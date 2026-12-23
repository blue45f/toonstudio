// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildPublishingChecklistCsv,
  filterPublishingChecklist,
  parsePublishingGroupParam,
  parsePublishingStatusParam,
  PUBLISHING_CHECKLIST,
} from "./publishing-checklist-csv";
import { PublishingPage } from "./PublishingPage";
import { lastToast, pickMore } from "./scene-test-helpers";

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="publishing-location">{location.pathname}{location.search}</output>;
}

function renderPublishing(entry = "/research/checklist") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <PublishingPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
    locks: { request: async (_key: string, _opts: unknown, op: () => unknown) => op() },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("연재·출판 준비실 URL 필터 및 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 출판 준비 체크리스트 CSV를 생성한다", () => {
    const csv = buildPublishingChecklistCsv(
      [
        {
          id: "custom",
          group: "원고 점검",
          title: "=원고 해상도 확인",
          detail: "@제출처 가이드 점검",
        },
      ],
      new Set(["publish-custom"]),
    );

    expect(csv.startsWith("\uFEFF항목ID,분류,점검항목,상세가이드,점검상태\r\n")).toBe(true);
    expect(csv).toContain("'=원고 해상도 확인");
    expect(csv).toContain("'@제출처 가이드 점검");
    expect(csv).toContain("완료");

    expect(parsePublishingGroupParam("원고 점검")).toBe("원고 점검");
    expect(parsePublishingGroupParam("bad")).toBe("all");
    expect(parsePublishingStatusParam("done")).toBe("done");
    expect(parsePublishingStatusParam("bad")).toBe("all");
    expect(
      filterPublishingChecklist(PUBLISHING_CHECKLIST, new Set(["publish-pitch"]), {
        group: "작품 소개",
        status: "done",
        query: "",
      }),
    ).toHaveLength(1);
  });

  it("분류·상태·검색 필터를 URL과 동기화하고 필터 링크 복사 및 CSV 다운로드를 지원한다", async () => {
    const createUrl = vi.fn(() => "blob:publishing-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    renderPublishing("/research/checklist?group=원고+점검");
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);

    pickMore("필터 링크 복사");
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(decodeURIComponent(clipboardWrite.mock.calls[0]![0])).toContain("group=원고");
    await waitFor(() => expect(lastToast()).toEqual({ message: "필터 링크 복사됨", tone: "success" }));

    pickMore("체크리스트 CSV 내보내기");
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "publishing-checklist.csv");

    fireEvent.change(screen.getByRole("searchbox", { name: "체크리스트 항목 검색" }), {
      target: { value: "존재하지않는항목999" },
    });
    expect(screen.getByText("선택한 조건에 해당하는 준비 항목이 없어요.")).toBeTruthy();

    // 조건을 풀면 할 일 네 개가 먼저 보이고, 나머지는 한 번에 펼친다.
    fireEvent.click(screen.getByRole("button", { name: "전체 항목 보기" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: `나머지 ${PUBLISHING_CHECKLIST.length - 4}개` }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(PUBLISHING_CHECKLIST.length);
    expect(screen.getByTestId("publishing-location").textContent).toBe("/research/checklist");
  });
});
