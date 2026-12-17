// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import { downloadProductionCsv } from "./production-csv-utils";

const csvMocks = vi.hoisted(() => ({ downloadCsvFile: vi.fn() }));

vi.mock("@/shared/lib/csv", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/csv")>();
  return { ...actual, downloadCsvFile: csvMocks.downloadCsvFile };
});

beforeEach(() => {
  csvMocks.downloadCsvFile.mockReset();
  useToastStore.setState({ toasts: [] });
});

afterEach(() => {
  useToastStore.setState({ toasts: [] });
});

describe("downloadProductionCsv", () => {
  it("내려받기가 시작되면 성공 안내를 띄우고 true를 돌려준다", () => {
    expect(downloadProductionCsv("report.csv", "a,b\n1,2")).toBe(true);
    expect(csvMocks.downloadCsvFile).toHaveBeenCalledWith("report.csv", "a,b\n1,2", { revokeDelayMs: 10_000 });
    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.tone).toBe("success");
    expect(toasts[0]?.message).toContain("CSV");
  });

  it("다운로드가 던지면 실패 안내를 띄우고 false를 돌려준다", () => {
    csvMocks.downloadCsvFile.mockImplementation(() => {
      throw new Error("object URL blocked");
    });
    expect(downloadProductionCsv("report.csv", "a,b")).toBe(false);
    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.tone).toBe("error");
    expect(toasts[0]?.message).not.toContain("object URL blocked");
  });
});
