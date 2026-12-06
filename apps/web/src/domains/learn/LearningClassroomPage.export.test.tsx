// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LearningClassroomPage } from "./LearningClassroomPage";
import { createClassroomPlan } from "./learning-classroom";
import {
  buildClassroomPlanCsv,
  escapeClassroomCsvCell,
  parseClassroomAssignmentFilterParam,
} from "./learning-classroom-csv";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("LearningClassroomPage assignment filter & curriculum CSV", () => {
  it("parses assignmentStatus query param and builds BOM-prefixed classroom CSV", () => {
    expect(parseClassroomAssignmentFilterParam("done")).toBe("done");
    expect(parseClassroomAssignmentFilterParam("todo")).toBe("todo");
    expect(parseClassroomAssignmentFilterParam("other")).toBe("all");
    expect(escapeClassroomCsvCell("=WEEK()")).toBe("'=WEEK()");

    const plan = {
      ...createClassroomPlan("webtoon-foundation"),
      name: "+봄학기 실습반",
    };
    const csv = buildClassroomPlanCsv(plan);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'+봄학기 실습반");
  });

  it("renders 44px classroom controls and triggers CSV download", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:classroom-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/classroom"]}>
        <LearningClassroomPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByRole("button", { name: /커리큘럼·과제 CSV/u });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
