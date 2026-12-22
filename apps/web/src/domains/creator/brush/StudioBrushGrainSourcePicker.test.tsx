// @vitest-environment jsdom
/** 질감 고르기: 고른 이름이 그레인에 적히고, 지금 쓰는 질감이 눌려 보인다. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioBrushDynamicsPresetSettings, type NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_GRAIN_SOURCES } from "./studio-brush-grain-source-catalog";
import { bakeStudioBrushPatternTileBytes, bakeStudioPaperMediaTileBytes } from "./studio-brush-grain-tile-fields";
import { StudioBrushGrainSourcePicker } from "./StudioBrushGrainSourcePicker";

import type { StudioBrushGrainSettings } from "./studio-brush-material-dynamics";

vi.mock("./studio-brush-grain-tile-fields", async (importOriginal) => {
  const original = await importOriginal<typeof import("./studio-brush-grain-tile-fields")>();
  return {
    ...original,
    bakeStudioBrushPatternTileBytes: vi.fn(original.bakeStudioBrushPatternTileBytes),
    bakeStudioPaperMediaTileBytes: vi.fn(original.bakeStudioPaperMediaTileBytes),
  };
});

afterEach(cleanup);

type SettingsListener = (next: NormalizedStudioBrushDynamicsSettings) => void;

/** 작품에 저장된 파일을 가리키는 질감과, 예전 편집기가 파일 참조로 적어 둔 내장 질감. */
function fileSource(assetId: string) {
  return {
    kind: "r8-texture-v1",
    asset: {
      assetId,
      encodedSha256: `sha256:${"e".repeat(64)}`,
      decodedSha256: `sha256:${"d".repeat(64)}`,
      byteLength: 64,
      mediaType: "image/png",
      width: 16,
      height: 16,
      channel: "luminance",
      encoding: "r8-unorm",
    },
  } as const;
}

function Host({ grain, onSettingsChange }: { grain: StudioBrushGrainSettings; onSettingsChange: SettingsListener }) {
  const [settings, setSettings] = useState(() => updateStudioBrushDynamicsGrain(
    studioBrushDynamicsPresetSettings("ink-particle"),
    { amount: 0.6, source: null, texture: null, ...grain },
  ));
  return (
    <StudioBrushGrainSourcePicker
      settings={settings}
      onSettingsChange={(next) => {
        onSettingsChange(next);
        setSettings(next);
      }}
    />
  );
}

function setup(grain: StudioBrushGrainSettings = {}) {
  const onSettingsChange = vi.fn<SettingsListener>();
  render(<Host grain={grain} onSettingsChange={onSettingsChange} />);
  return { grainNow: () => onSettingsChange.mock.lastCall?.[0].grain };
}

const checked = () => screen.getAllByRole("radio", { checked: true }).map((radio) => radio.textContent);
const pick = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));

describe("질감 고르기", () => {
  it("절차적 노이즈와 내장 질감 열 가지를 보이고, 고르면 이름만 적는다", () => {
    const { grainNow } = setup();
    expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
      "절차적 노이즈",
      ...STUDIO_BRUSH_GRAIN_SOURCES.map((entry) => entry.label),
    ]);
    expect(checked()).toEqual(["절차적 노이즈"]);

    pick("패턴 · 캔버스 직조");
    expect(grainNow()).toMatchObject({ amount: 0.6, tile: { kind: "builtin", id: "pattern:canvas-weave" } });
    expect(grainNow()).not.toHaveProperty("source");
    expect(checked()).toEqual(["패턴 · 캔버스 직조"]);
    expect(screen.getByText("적용 중인 종이 결: 패턴 · 캔버스 직조")).toBeTruthy();

    pick("수채 황목");
    expect(grainNow()?.tile).toEqual({ kind: "builtin", id: "paper:watercolor-rough" });
    expect(checked()).toEqual(["수채 황목"]);

    pick("절차적 노이즈");
    expect(grainNow()).not.toHaveProperty("tile");
    expect(checked()).toEqual(["절차적 노이즈"]);
    expect(screen.queryByText(/적용 중인 종이 결/u)).toBeNull();
  });

  it("열고 고르는 동안 그림을 굽지 않는다", () => {
    setup();
    for (const { label } of STUDIO_BRUSH_GRAIN_SOURCES) pick(label);
    expect(bakeStudioPaperMediaTileBytes).not.toHaveBeenCalled();
    expect(bakeStudioBrushPatternTileBytes).not.toHaveBeenCalled();
  });

  it("예전에 저장한 브러시도 고른 질감이 눌려 보인다", () => {
    setup({ source: fileSource("studio-brush-pattern-v1.halftone-dots.256") });
    expect(checked()).toEqual(["패턴 · 망점 도트"]);
  });

  it("작품에 저장된 파일을 쓰는 브러시를 절차적 노이즈로 보이지 않고, 내장 질감을 고르면 파일 대신 그것을 쓴다", () => {
    const { grainNow } = setup({ source: fileSource("work.paper.scan") });
    expect(screen.queryAllByRole("radio", { checked: true })).toEqual([]);
    pick("켄트지");
    expect(grainNow()).toMatchObject({ tile: { kind: "builtin", id: "paper:kent" } });
    expect(grainNow()).not.toHaveProperty("source");
  });
});
