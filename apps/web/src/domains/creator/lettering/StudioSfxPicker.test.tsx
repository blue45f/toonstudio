// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { filterSfxPresets } from "../project/page-editor-runtime-contracts";
import { createSfxTextConfig, editorSfxPresets, SFX_LIBRARY } from "../studio-sfx-presets";
import { StudioSfxPicker } from "./StudioSfxPicker";

afterEach(cleanup);

it("filters Korean moods and inserts a styled native text preset", () => {
  const insert = vi.fn(async () => undefined);
  const items = editorSfxPresets();
  expect(items.slice(0, SFX_LIBRARY.length)).toEqual(SFX_LIBRARY);
  expect(new Set(items.map(item => item.id)).size).toBe(items.length);
  render(<StudioSfxPicker filters items={items} onInsert={insert} />);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "사랑" } });
  expect(screen.queryByText("파바박!!")).toBeNull();
  fireEvent.click(screen.getByText("콩닥!"));
  const item = items.find(preset => preset.text === "콩닥!" && preset.mood === "사랑");
  if (!item) throw new Error("Missing preset");
  expect(insert).toHaveBeenCalledWith(item);
  expect(createSfxTextConfig(item, 6, 2)).toMatchObject({ x: 6, y: 2, text: "콩닥!", rotation: -3 });
});

it("finds a mood by Korean or English and a classic preset by keyword", () => {
  const items = editorSfxPresets();
  const laughter = filterSfxPresets(items, "웃 음");
  expect(laughter.some(item => item.text === "킥킥")).toBe(true);
  expect(filterSfxPresets(items, "LAUGHTER")).toEqual(laughter);
  expect(filterSfxPresets(items, "rolling").map(item => item.text)).toContain("데굴데굴");
});
