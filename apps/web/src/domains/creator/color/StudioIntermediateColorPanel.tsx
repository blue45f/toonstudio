/**
 * StudioIntermediateColorPanel.tsx
 *
 * Clip Studio Paint Intermediate Color Palette (중간색 팔레트).
 * Computes an interactive 2D bilinear interpolation grid between
 * 4 user-selected corner colors (Highlight, Base, Shadow 1, Deep Shadow 2)
 * for seamless webtoon shading and midtone selection.
 */

import { Grid, Compass } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";

import {
  computeColorRelativeLuminance,
  DEFAULT_INTERMEDIATE_CORNERS,
  generateIntermediateColorGrid,
  STUDIO_INTERMEDIATE_COLOR_PRESETS,
  type StudioIntermediateColorCorners,
  type StudioIntermediateGridSize,
  type StudioIntermediateInterpolationSpace,
} from "./studio-intermediate-color";

import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioIntermediateColorPanelProps {
  readonly activeColor?: string;
  readonly onSelectColor: (hex: string) => void;
  readonly className?: string;
}

const PRESETS_EN: Readonly<Record<string, string>> = {
  "korean-webtoon-skin": "Webtoon skin", "anime-golden-hair": "Golden hair", "cool-night-shadow": "Cool night shadow", "sunset-lighting": "Sunset light",
};

export function StudioIntermediateColorPanel({
  activeColor = "#fcd5b5",
  onSelectColor,
  className,
}: StudioIntermediateColorPanelProps) {
  const bt = useBilingual("studio.intermediateColors");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [corners, setCorners] = useState<StudioIntermediateColorCorners>(DEFAULT_INTERMEDIATE_CORNERS);
  const [gridSize, setGridSize] = useState<StudioIntermediateGridSize>(6);
  const [interpolationSpace, setInterpolationSpace] =
    useState<StudioIntermediateInterpolationSpace>("oklab");
  const [hoveredCellColor, setHoveredCellColor] = useState<string | null>(null);
  const [focusedCoords, setFocusedCoords] = useState<{ readonly row: number; readonly col: number }>({
    row: 0,
    col: 0,
  });
  const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const grid = useMemo(
    () => generateIntermediateColorGrid(corners, gridSize, interpolationSpace),
    [corners, gridSize, interpolationSpace],
  );

  const safeFocusedRow = Math.min(focusedCoords.row, gridSize - 1);
  const safeFocusedCol = Math.min(focusedCoords.col, gridSize - 1);

  const handleApplyPreset = (presetCorners: StudioIntermediateColorCorners) => {
    setCorners(presetCorners);
  };

  const handleUpdateCorner = (cornerKey: keyof StudioIntermediateColorCorners, color: string) => {
    setCorners((prev) => ({ ...prev, [cornerKey]: color }));
  };

  const handleSetCornerToActive = (cornerKey: keyof StudioIntermediateColorCorners) => {
    if (activeColor) {
      setCorners((prev) => ({ ...prev, [cornerKey]: activeColor }));
    }
  };

  const focusCellAt = (nextRow: number, nextCol: number) => {
    setFocusedCoords({ row: nextRow, col: nextCol });
    const targetHex = grid[nextRow]?.[nextCol];
    if (targetHex) {
      setHoveredCellColor(targetHex);
    }
    const btn = cellRefs.current.get(`${nextRow}-${nextCol}`);
    btn?.focus();
  };

  const handleCellKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    rowIndex: number,
    colIndex: number,
  ) => {
    let nextRow = rowIndex;
    let nextCol = colIndex;

    switch (event.key) {
      case "ArrowRight":
        nextCol = colIndex + 1;
        break;
      case "ArrowLeft":
        nextCol = colIndex - 1;
        break;
      case "ArrowDown":
        nextRow = rowIndex + 1;
        break;
      case "ArrowUp":
        nextRow = rowIndex - 1;
        break;
      case "Home":
        nextCol = 0;
        break;
      case "End":
        nextCol = gridSize - 1;
        break;
      default:
        return;
    }

    if (
      nextRow < 0 ||
      nextRow >= gridSize ||
      nextCol < 0 ||
      nextCol >= gridSize ||
      (nextRow === rowIndex && nextCol === colIndex)
    ) {
      // Do not preventDefault at grid boundaries so spatial navigation can bubble naturally
      return;
    }

    event.preventDefault();
    focusCellAt(nextRow, nextCol);
  };

  const readoutHex = hoveredCellColor ?? activeColor;
  const readoutLuminancePct = Math.round(computeColorRelativeLuminance(readoutHex) * 100);

  return (
    <div
      data-studio-intermediate-color-panel="true"
      data-interpolation-space={interpolationSpace}
      className={cn(
        "flex flex-col rounded-xl border border-line bg-panel/90 p-3 select-none text-fg text-xs shadow-sm",
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-line/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <Grid size={14} className="text-accent shrink-0" aria-hidden />
          <span className="font-semibold truncate text-fg">{bt("중간색 (Intermediate Color)", "In-between colors")}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Color Space Toggle (OKLab vs sRGB) */}
          <div
            className="inline-flex items-center rounded border border-line bg-card p-0.5"
            role="group"
            aria-label={bt("보간 색공간 선택", "How to mix")}
          >
            {(["oklab", "srgb"] as const).map((space) => (
              <button
                key={space}
                type="button"
                data-testid={`intermediate-space-${space}`}
                aria-pressed={interpolationSpace === space}
                onClick={() => setInterpolationSpace(space)}
                className={cn(
                  "px-1.5 py-0.5 rounded text-xs font-mono transition-colors",
                  interpolationSpace === space
                    ? "bg-accent text-on-accent font-semibold"
                    : "text-fg-3 hover:text-fg",
                )}
                title={
                  space === "oklab"
                    ? bt("OKLab: 중간 톤이 탁해지지 않고 자연스럽게 섞여요", "OKLab: mixes naturally, without muddy midtones")
                    : bt("sRGB: 화면 RGB 수치를 직선으로 섞어요", "sRGB: mixes the screen's RGB values evenly")
                }
              >
                {space === "oklab" ? bt("자연 섞임 (OKLab)", "Natural (OKLab)") : bt("직선 섞임 (sRGB)", "Even (sRGB)")}
              </button>
            ))}
          </div>

          {/* Grid Size Selector */}
          {([4, 6, 8] as const).map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => setGridSize(size)}
              aria-pressed={gridSize === size}
              className={cn(
                "px-1.5 py-0.5 rounded text-xs font-mono transition-colors border",
                gridSize === size
                  ? "bg-accent text-on-accent border-accent font-semibold"
                  : "bg-card text-fg-2 border-line hover:text-fg hover:bg-raised",
              )}
              title={say("{columns}x{rows} 그리드", "{columns}×{rows} grid", { columns: size, rows: size })}
              aria-label={say("{columns}x{rows} 그리드", "{columns}×{rows} grid", { columns: size, rows: size })}
            >
              {size}x{size}
            </button>
          ))}
        </div>
      </div>

      {/* Preset Chips */}
      <div className="flex items-center gap-1 my-2 overflow-x-auto no-scrollbar">
        <Compass size={12} className="text-warn shrink-0" aria-hidden />
        {STUDIO_INTERMEDIATE_COLOR_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => handleApplyPreset(preset.corners)}
            className="px-2 py-0.5 rounded-full text-xs bg-card hover:bg-raised border border-line text-fg-2 hover:text-fg whitespace-nowrap transition-colors"
          >
            {bt(preset.name, PRESETS_EN[preset.id] ?? preset.name)}
          </button>
        ))}
      </div>

      {/* 4 Corner Anchors Control Bar */}
      <div className="grid grid-cols-2 gap-2 mb-2 p-2 rounded-lg bg-card border border-line/70 text-xs">
        {/* Top-Left */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <label className="relative size-4 rounded cursor-pointer border border-line overflow-hidden shrink-0 [forced-color-adjust:none]">
              <input
                type="color"
                value={corners.c00}
                onChange={(e) => handleUpdateCorner("c00", e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer size-full"
                aria-label={bt("좌상단 코너 색상", "Top left color")}
              />
              <span className="block size-full [forced-color-adjust:none]" style={{ background: corners.c00 }} />
            </label>
            <span className="text-fg-2 text-xs">{bt("왼쪽 위", "Top left")}</span>
          </div>
          <button
            type="button"
            onClick={() => handleSetCornerToActive("c00")}
            className="text-xs text-accent hover:text-fg px-1.5 py-0.5 rounded border border-accent/25 bg-accent/10 hover:bg-accent/20 font-medium"
            title={bt("현재 선택된 색으로 왼쪽 위 모서리 설정", "Use the current color for the top left")}
          >
            {bt("현재색", "Current")}
          </button>
        </div>

        {/* Top-Right */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <label className="relative size-4 rounded cursor-pointer border border-line overflow-hidden shrink-0 [forced-color-adjust:none]">
              <input
                type="color"
                value={corners.c10}
                onChange={(e) => handleUpdateCorner("c10", e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer size-full"
                aria-label={bt("오른쪽 위 모서리 색상", "Top right color")}
              />
              <span className="block size-full [forced-color-adjust:none]" style={{ background: corners.c10 }} />
            </label>
            <span className="text-fg-2 text-xs">{bt("오른쪽 위", "Top right")}</span>
          </div>
          <button
            type="button"
            onClick={() => handleSetCornerToActive("c10")}
            className="text-xs text-accent hover:text-fg px-1.5 py-0.5 rounded border border-accent/25 bg-accent/10 hover:bg-accent/20 font-medium"
            title={bt("현재 선택된 색으로 오른쪽 위 모서리 설정", "Use the current color for the top right")}
          >
            {bt("현재색", "Current")}
          </button>
        </div>

        {/* Bottom-Left */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <label className="relative size-4 rounded cursor-pointer border border-line overflow-hidden shrink-0 [forced-color-adjust:none]">
              <input
                type="color"
                value={corners.c01}
                onChange={(e) => handleUpdateCorner("c01", e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer size-full"
                aria-label={bt("왼쪽 아래 모서리 색상", "Bottom left color")}
              />
              <span className="block size-full [forced-color-adjust:none]" style={{ background: corners.c01 }} />
            </label>
            <span className="text-fg-2 text-xs">{bt("왼쪽 아래", "Bottom left")}</span>
          </div>
          <button
            type="button"
            onClick={() => handleSetCornerToActive("c01")}
            className="text-xs text-accent hover:text-fg px-1.5 py-0.5 rounded border border-accent/25 bg-accent/10 hover:bg-accent/20 font-medium"
            title={bt("현재 선택된 색으로 왼쪽 아래 모서리 설정", "Use the current color for the bottom left")}
          >
            {bt("현재색", "Current")}
          </button>
        </div>

        {/* Bottom-Right */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <label className="relative size-4 rounded cursor-pointer border border-line overflow-hidden shrink-0 [forced-color-adjust:none]">
              <input
                type="color"
                value={corners.c11}
                onChange={(e) => handleUpdateCorner("c11", e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer size-full"
                aria-label={bt("오른쪽 아래 모서리 색상", "Bottom right color")}
              />
              <span className="block size-full [forced-color-adjust:none]" style={{ background: corners.c11 }} />
            </label>
            <span className="text-fg-2 text-xs">{bt("오른쪽 아래", "Bottom right")}</span>
          </div>
          <button
            type="button"
            onClick={() => handleSetCornerToActive("c11")}
            className="text-xs text-accent hover:text-fg px-1.5 py-0.5 rounded border border-accent/25 bg-accent/10 hover:bg-accent/20 font-medium"
            title={bt("현재 선택된 색으로 오른쪽 아래 모서리 설정", "Use the current color for the bottom right")}
          >
            {bt("현재색", "Current")}
          </button>
        </div>
      </div>

      {/* 2D Interpolated Swatch Grid with Roving Tabindex Spatial Navigation */}
      <div
        data-studio-intermediate-grid="true"
        aria-label={bt("중간색 2D 보간 그리드 (방향키로 이동)", "Grid of in-between colors (move with the arrow keys)")}
        className="grid gap-0.5 p-1 rounded-lg bg-card border border-line/70"
        style={{
          gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
        }}
      >
        {grid.map((row, rowIndex) =>
          row.map((cellHex, colIndex) => {
            const isMatch = activeColor.toLowerCase() === cellHex.toLowerCase();
            const isFocusedCell = rowIndex === safeFocusedRow && colIndex === safeFocusedCol;
            const cellKey = `${rowIndex}-${colIndex}`;
            return (
              <button
                key={cellKey}
                ref={(el) => {
                  if (el) {
                    cellRefs.current.set(cellKey, el);
                  } else {
                    cellRefs.current.delete(cellKey);
                  }
                }}
                type="button"
                tabIndex={isFocusedCell ? 0 : -1}
                data-grid-row={rowIndex}
                data-grid-col={colIndex}
                onClick={() => {
                  setFocusedCoords({ row: rowIndex, col: colIndex });
                  onSelectColor(cellHex);
                }}
                onFocus={() => {
                  setFocusedCoords({ row: rowIndex, col: colIndex });
                  setHoveredCellColor(cellHex);
                }}
                onKeyDown={(e) => handleCellKeyDown(e, rowIndex, colIndex)}
                onPointerEnter={() => setHoveredCellColor(cellHex)}
                onPointerLeave={() => setHoveredCellColor(null)}
                aria-label={say("{color} 색상 선택", "Use {color}", { color: cellHex })}
                title={say("{color} ({row}행 {column}열)", "{color} (row {row}, column {column})", { color: cellHex, row: rowIndex + 1, column: colIndex + 1 })}
                className={cn(
                  "aspect-square rounded-sm transition-transform hover:scale-110 relative [forced-color-adjust:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:z-20",
                  isMatch ? "ring-2 ring-accent z-10" : "hover:z-10",
                )}
                style={{ background: cellHex }}
              />
            );
          }),
        )}
      </div>

      {/* Hover Info Readout */}
      <div className="flex items-center justify-between mt-2 pt-1 border-t border-line/50 text-xs text-fg-2 font-mono">
        <span>
          {say("선택 색상: {color} · 명도 {lightness}%", "Color: {color} · lightness {lightness}%", { color: readoutHex, lightness: readoutLuminancePct })}
        </span>
        <span
          className="size-3 rounded border border-line [forced-color-adjust:none]"
          style={{ background: readoutHex }}
        />
      </div>
    </div>
  );
}
