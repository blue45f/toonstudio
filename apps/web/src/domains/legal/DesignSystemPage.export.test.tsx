// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildDesignTokensCsv,
  parseDesignTokenQuery,
} from "./design-system-csv";
import { DesignSystemPage } from "./DesignSystemPage";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/design");
});

describe("DesignSystemPage CSV & routerless URL sync", () => {
  it("parses token query and neutralizes CSV formula injection", () => {
    expect(parseDesignTokenQuery("?q=canvas")).toBe("canvas");
    expect(parseDesignTokenQuery("")).toBe("");

    const csv = buildDesignTokensCsv([
      { group: "Neutral", token: "=TOKEN()", label: "@LABEL" },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=TOKEN()");
    expect(csv).toContain("'@LABEL");
  });

  it("renders without Router and syncs ?q= via history.replaceState", () => {
    window.history.replaceState(null, "", "/design?q=canvas");
    render(<DesignSystemPage />);

    expect(screen.getByText("--color-canvas")).toBeTruthy();
    expect(screen.queryByText("--color-panel")).toBeNull();
    expect(screen.getByTestId("design-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("design-export-csv").className).toContain("min-h-11");

    fireEvent.change(screen.getByTestId("design-token-search"), { target: { value: "" } });
    expect(screen.getByText("--color-panel")).toBeTruthy();
    expect(window.location.search).toBe("");
  });
});
