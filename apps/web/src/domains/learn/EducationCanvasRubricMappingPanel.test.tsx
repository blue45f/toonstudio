// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationCanvasRubricMappingPanel } from "./EducationCanvasRubricMappingPanel";

const {
  fetchEducationCanvasRubricMappings,
  setEducationCanvasRubricMappings,
  deleteEducationCanvasRubricMapping,
  koOnly,
} = vi.hoisted(() => ({
  fetchEducationCanvasRubricMappings: vi.fn(),
  setEducationCanvasRubricMappings: vi.fn(),
  deleteEducationCanvasRubricMapping: vi.fn(),
  koOnly: (ko: string) => ko,
}));

vi.mock("@/platform/education-client", () => ({
  fetchEducationCanvasRubricMappings,
  setEducationCanvasRubricMappings,
  deleteEducationCanvasRubricMapping,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  // 실제 useBilingual처럼 호출마다 같은 함수를 돌려줘야 한다.
  useBilingual: () => koOnly,
}));

const MAPPINGS = [
  {
    id: "mapping-1",
    institutionId: "institution-1",
    canvasCourseId: "12",
    canvasAssignmentId: "34",
    axis: "direction-composition",
    criterionId: "crit-1",
    pointsPossible: 5,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
];

async function loadPanel() {
  fetchEducationCanvasRubricMappings.mockResolvedValue({
    mappings: MAPPINGS,
  });
  render(
    <EducationCanvasRubricMappingPanel institutionId="institution-1" />,
  );
  fireEvent.change(screen.getByLabelText("Canvas 과정 식별자"), {
    target: { value: "12" },
  });
  fireEvent.change(screen.getByLabelText("Canvas 과제 식별자"), {
    target: { value: "34" },
  });
  fireEvent.click(screen.getByRole("button", { name: "매핑 불러오기" }));
  await waitFor(() =>
    expect(
      screen.getByLabelText("연출 · 구성 기준 식별자"),
    ).not.toBeNull(),
  );
}

describe("EducationCanvasRubricMappingPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("과정·과제 식별자로 매핑을 불러와 축별로 보여준다", async () => {
    await loadPanel();

    expect(fetchEducationCanvasRubricMappings).toHaveBeenCalledWith(
      "institution-1",
      "12",
      "34",
    );
    const criterion = screen.getByLabelText(
      "연출 · 구성 기준 식별자",
    ) as HTMLInputElement;
    expect(criterion.value).toBe("crit-1");
    expect(screen.getByLabelText("투시 · 인체 기준 식별자")).not.toBeNull();
    expect(screen.getByLabelText("선화 · 필압 기준 식별자")).not.toBeNull();
    expect(screen.getByLabelText("말풍선 · 가독성 기준 식별자")).not.toBeNull();
    expect(screen.getByLabelText("마감 · 완성도 기준 식별자")).not.toBeNull();
    expect(screen.getByRole("button", { name: "매핑 지우기" })).not.toBeNull();
  });

  it("5축 매핑을 저장하면 서버에 기준 식별자·만점을 보낸다", async () => {
    await loadPanel();
    setEducationCanvasRubricMappings.mockResolvedValue({
      mappings: MAPPINGS,
    });

    fireEvent.change(screen.getByLabelText("투시 · 인체 기준 식별자"), {
      target: { value: "crit-2" },
    });
    fireEvent.change(screen.getByLabelText("투시 · 인체 기준 만점"), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "매핑 저장" }));

    await waitFor(() =>
      expect(setEducationCanvasRubricMappings).toHaveBeenCalled(),
    );
    const [, input] = setEducationCanvasRubricMappings.mock.calls[0] as [
      string,
      {
        canvasCourseId: string;
        canvasAssignmentId: string;
        mappings: readonly {
          axis: string;
          criterionId: string;
          pointsPossible: number;
        }[];
      },
    ];
    expect(input.canvasCourseId).toBe("12");
    expect(input.canvasAssignmentId).toBe("34");
    expect(input.mappings).toHaveLength(5);
    expect(
      input.mappings.find((row) => row.axis === "direction-composition"),
    ).toEqual({
      axis: "direction-composition",
      criterionId: "crit-1",
      pointsPossible: 5,
    });
    expect(
      input.mappings.find((row) => row.axis === "perspective-anatomy"),
    ).toEqual({
      axis: "perspective-anatomy",
      criterionId: "crit-2",
      pointsPossible: 10,
    });
    await waitFor(() =>
      expect(
        screen.getByText("Canvas 루브릭 매핑을 저장했어요."),
      ).not.toBeNull(),
    );
  });

  it("저장된 매핑을 지울 수 있다", async () => {
    await loadPanel();
    deleteEducationCanvasRubricMapping.mockResolvedValue({ deleted: true });
    fetchEducationCanvasRubricMappings.mockResolvedValue({ mappings: [] });

    fireEvent.click(screen.getByRole("button", { name: "매핑 지우기" }));

    await waitFor(() =>
      expect(deleteEducationCanvasRubricMapping).toHaveBeenCalledWith(
        "institution-1",
        "mapping-1",
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Canvas 루브릭 매핑을 지웠어요."),
      ).not.toBeNull(),
    );
  });
});
