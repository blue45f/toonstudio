import type { ReactElement } from "react";

import type {
  BalloonGeometryKind,
  LaidOutSpeechBalloon,
  VoiceBalloonLayoutResult,
} from "./types";
import { BALLOON_GEOMETRY_META_KO, buildBalloonSvgPath } from "./voice-to-balloon-engine";

export interface VoiceBalloonStripSvgProps {
  readonly isEn: boolean;
  readonly layout: VoiceBalloonLayoutResult;
  readonly selectedCueId: string | undefined;
  readonly onSelectCue: (cueId: string) => void;
}

const GEOMETRY_LABELS_EN: Readonly<Record<BalloonGeometryKind, string>> = {
  "normal-oval": "Normal Oval",
  "shout-spike": "Shout Spike",
  "whisper-dashed": "Whisper Dashed",
  "thought-cloud": "Thought Cloud",
  "narration-rect": "Narration Box",
};

function balloonSvgClassName(geometry: BalloonGeometryKind, isSelected: boolean): string {
  const strokeTone = isSelected
    ? "stroke-accent"
    : geometry === "shout-spike"
      ? "stroke-bad"
      : geometry === "whisper-dashed"
        ? "stroke-cool"
        : geometry === "narration-rect"
          ? "stroke-line-strong"
          : "stroke-fg";

  const fillTone =
    geometry === "narration-rect"
      ? "fill-raised"
      : geometry === "shout-spike"
        ? "fill-card"
        : "fill-panel";

  return `${fillTone} ${strokeTone}`;
}

function renderBalloonTail(
  balloon: LaidOutSpeechBalloon,
  isSelected: boolean,
): ReactElement | null {
  const strokeClass = isSelected ? "stroke-accent" : "stroke-fg";
  const { x, y, width, height, tailDirection, geometry } = balloon;

  if (tailDirection === "none") return null;

  if (geometry === "thought-cloud") {
    const baseX = tailDirection === "bottom-left" ? x + width * 0.24 : x + width * 0.76;
    const stepX = tailDirection === "bottom-left" ? -12 : 12;
    return (
      <g aria-hidden="true">
        <circle
          cx={baseX}
          cy={y + height + 10}
          r={6}
          className={`fill-panel ${strokeClass}`}
          strokeWidth={2}
        />
        <circle
          cx={baseX + stepX}
          cy={y + height + 21}
          r={3.5}
          className={`fill-panel ${strokeClass}`}
          strokeWidth={1.8}
        />
      </g>
    );
  }

  const tipX = tailDirection === "bottom-left" ? x + width * 0.16 : x + width * 0.84;
  const rootLeft = tailDirection === "bottom-left" ? x + width * 0.24 : x + width * 0.68;
  const rootRight = tailDirection === "bottom-left" ? x + width * 0.34 : x + width * 0.78;
  const rootY = y + height - 6;
  const tipY = y + height + 18;

  return (
    <path
      d={`M ${rootLeft} ${rootY} L ${tipX} ${tipY} L ${rootRight} ${rootY} Z`}
      className={`fill-panel ${strokeClass}`}
      strokeWidth={geometry === "shout-spike" ? 2.6 : 2}
      strokeDasharray={geometry === "whisper-dashed" ? "5 4" : undefined}
      aria-hidden="true"
    />
  );
}

/** 800px 세로 웹툰 스트립 SVG 실시간 말풍선·여백·키네틱 SFX 미리보기. */
export function VoiceBalloonStripSvg({
  isEn,
  layout,
  selectedCueId,
  onSelectCue,
}: VoiceBalloonStripSvgProps): ReactElement {
  return (
    <div className="flex flex-col rounded-xl border border-line bg-canvas p-3 [word-break:keep-all]">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-fg">
          {isEn ? "800px Vertical Strip Live Preview" : "800px 세로 스트립 실시간 미리보기"}
        </span>
        <span className="tabular-nums text-fg-3">
          {isEn
            ? `Min gap ${layout.overlapCheck.minVerticalGapPx}px · Rhythm ${layout.rhythmVarianceScore}`
            : `최소 간격 ${layout.overlapCheck.minVerticalGapPx}px · 리듬 ${layout.rhythmVarianceScore}점`}
        </span>
      </div>

      <div className="max-h-[640px] overflow-y-auto rounded-lg border border-line bg-panel p-2">
        <svg
          role="img"
          aria-label={
            isEn
              ? "800px vertical webtoon speech balloon auto-layout preview"
              : "800px 웹툰 세로 스크롤 말풍선 자동 조판 미리보기"
          }
          viewBox={`0 0 ${layout.stripWidthPx} ${layout.stripHeightPx}`}
          className="mx-auto block h-auto w-full max-w-[380px]"
        >
          <rect
            x={0}
            y={0}
            width={layout.stripWidthPx}
            height={layout.stripHeightPx}
            className="fill-canvas stroke-line"
            strokeWidth={2}
          />
          <line
            x1={44}
            y1={0}
            x2={44}
            y2={layout.stripHeightPx}
            className="stroke-line"
            strokeDasharray="6 6"
            strokeWidth={1.5}
          />
          <line
            x1={layout.stripWidthPx - 44}
            y1={0}
            x2={layout.stripWidthPx - 44}
            y2={layout.stripHeightPx}
            className="stroke-line"
            strokeDasharray="6 6"
            strokeWidth={1.5}
          />

          {layout.balloons.map((balloon) => {
            const isSelected = balloon.sourceCueId === selectedCueId;
            const dPath = buildBalloonSvgPath(balloon);
            const centerX = balloon.x + balloon.width / 2;
            const totalTextHeight = balloon.lines.length * balloon.lineHeightPx;
            const startY =
              balloon.y +
              (balloon.height - totalTextHeight) / 2 +
              balloon.fontSizePx * 0.86;
            const geomLabel = isEn
              ? GEOMETRY_LABELS_EN[balloon.geometry]
              : BALLOON_GEOMETRY_META_KO[balloon.geometry].labelKo;

            return (
              <g key={balloon.id}>
                {balloon.pauseGutterPx > 0 ? (
                  <text
                    x={layout.stripWidthPx / 2}
                    y={Math.max(18, balloon.y - 10)}
                    textAnchor="middle"
                    className="fill-fg-3 text-[13px] font-medium tabular-nums"
                  >
                    {isEn ? `Gutter +${balloon.pauseGutterPx}px` : `여백 +${balloon.pauseGutterPx}px`}
                  </text>
                ) : null}

                {renderBalloonTail(balloon, isSelected)}

                <path
                  d={dPath}
                  className={`cursor-pointer ${balloonSvgClassName(balloon.geometry, isSelected)}`}
                  strokeWidth={isSelected ? 4 : balloon.geometry === "shout-spike" ? 3.2 : 2.2}
                  strokeDasharray={balloon.geometry === "whisper-dashed" ? "10 7" : undefined}
                  onClick={() => onSelectCue(balloon.sourceCueId)}
                />

                {balloon.lines.map((lineText, lineIndex) => (
                  <text
                    key={`${balloon.id}-line-${lineIndex}`}
                    x={centerX}
                    y={startY + lineIndex * balloon.lineHeightPx}
                    textAnchor="middle"
                    fontSize={balloon.fontSizePx}
                    fontWeight={balloon.fontWeight}
                    className="pointer-events-none select-none fill-fg"
                  >
                    {lineText}
                  </text>
                ))}

                <text
                  x={balloon.x + 8}
                  y={balloon.y - 6}
                  className="fill-fg-3 text-[12px] font-semibold"
                >
                  {balloon.speaker} · {geomLabel}
                </text>
              </g>
            );
          })}

          {layout.sfxCallouts.map((sfx) => {
            const cx = sfx.x + sfx.width / 2;
            const cy = sfx.y + sfx.height / 2;
            const toneClass =
              sfx.emphasis === "impact"
                ? "fill-bad"
                : sfx.emphasis === "freeze"
                  ? "fill-cool"
                  : "fill-accent";
            return (
              <g
                key={sfx.id}
                transform={`rotate(${sfx.rotationDeg} ${cx} ${cy})`}
                aria-label={isEn ? `SFX ${sfx.text}` : `효과음 ${sfx.text}`}
              >
                <rect
                  x={sfx.x}
                  y={sfx.y}
                  width={sfx.width}
                  height={sfx.height}
                  rx={10}
                  className="fill-raised stroke-line-strong"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
                <text
                  x={cx}
                  y={cy + sfx.fontSizePx * 0.34}
                  textAnchor="middle"
                  fontSize={sfx.fontSizePx}
                  fontWeight={800}
                  className={toneClass}
                >
                  {sfx.text}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
