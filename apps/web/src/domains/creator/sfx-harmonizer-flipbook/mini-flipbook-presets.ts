/**
 * 미니 플립북 내장 모션 컷 프리셋 라이브러리(2~6프레임, 512 KiB 예산 준수).
 */

import {
  DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
  type FlipbookMotionPresetId,
  type MiniFlipbookCutSpec,
} from "./mini-flipbook-motion-cut";

export function createFlipbookPresetCut(
  preset: Exclude<FlipbookMotionPresetId, "custom"> = "hair-breeze",
): MiniFlipbookCutSpec {
  const ink = "oklch(0.24 0.02 68)";
  const accent = "oklch(0.68 0.16 42)";
  const cool = "oklch(0.70 0.11 224)";

  if (preset === "eye-blink") {
    return {
      cutId: "flipbook-eye-blink-01",
      preset: "eye-blink",
      titleKo: "자연스러운 눈 깜빡임",
      fps: 8,
      loopMode: "ping-pong",
      heroStaticFrameIndex: 0,
      scrollStopVelocityThresholdPxPerSec: DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
      frames: [
        {
          frameIndex: 0,
          labelKo: "열림(대표)",
          deltaStrokes: [
            { id: "eb-0-top", points: [{ x: 118, y: 74 }, { x: 180, y: 54 }, { x: 242, y: 74 }], strokeWidthPx: 3.2, colorOklch: ink },
            { id: "eb-0-bot", points: [{ x: 124, y: 92 }, { x: 180, y: 102 }, { x: 236, y: 92 }], strokeWidthPx: 2.0, colorOklch: ink },
          ],
        },
        {
          frameIndex: 1,
          labelKo: "반감김",
          deltaStrokes: [
            { id: "eb-1-top", points: [{ x: 118, y: 79 }, { x: 180, y: 69 }, { x: 242, y: 79 }], strokeWidthPx: 3.4, colorOklch: ink },
            { id: "eb-1-bot", points: [{ x: 124, y: 90 }, { x: 180, y: 96 }, { x: 236, y: 90 }], strokeWidthPx: 2.0, colorOklch: ink },
          ],
        },
        {
          frameIndex: 2,
          labelKo: "거의 감김",
          deltaStrokes: [
            { id: "eb-2-top", points: [{ x: 118, y: 84 }, { x: 180, y: 82 }, { x: 242, y: 84 }], strokeWidthPx: 3.6, colorOklch: ink },
          ],
        },
        {
          frameIndex: 3,
          labelKo: "완전 감김",
          deltaStrokes: [
            { id: "eb-3-lid", points: [{ x: 116, y: 87 }, { x: 180, y: 93 }, { x: 244, y: 87 }], strokeWidthPx: 3.8, colorOklch: ink },
          ],
        },
      ],
    };
  }

  if (preset === "rain-fall") {
    return {
      cutId: "flipbook-rain-fall-01",
      preset: "rain-fall",
      titleKo: "빗방울 낙하 루프",
      fps: 10,
      loopMode: "loop",
      heroStaticFrameIndex: 1,
      scrollStopVelocityThresholdPxPerSec: DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
      frames: [0, 1, 2, 3].map((idx) => ({
        frameIndex: idx,
        labelKo: `빗줄기 ${idx + 1}`,
        deltaStrokes: [
          {
            id: `rf-${idx}-a`,
            points: [{ x: 96 + idx * 8, y: 20 + idx * 24 }, { x: 86 + idx * 8, y: 52 + idx * 24 }],
            strokeWidthPx: 2.2,
            colorOklch: cool,
          },
          {
            id: `rf-${idx}-b`,
            points: [{ x: 214 - idx * 6, y: 34 + ((idx * 28) % 90) }, { x: 204 - idx * 6, y: 68 + ((idx * 28) % 90) }],
            strokeWidthPx: 2.4,
            colorOklch: cool,
          },
          {
            id: `rf-${idx}-c`,
            points: [{ x: 292, y: 16 + idx * 26 }, { x: 282, y: 48 + idx * 26 }],
            strokeWidthPx: 2.0,
            colorOklch: cool,
          },
        ],
      })),
    };
  }

  if (preset === "blade-glint") {
    return {
      cutId: "flipbook-blade-glint-01",
      preset: "blade-glint",
      titleKo: "검신 빛반사 컷",
      fps: 9,
      loopMode: "once-on-stop",
      heroStaticFrameIndex: 2,
      scrollStopVelocityThresholdPxPerSec: DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
      frames: [0, 1, 2, 3].map((idx) => {
        const cx = 104 + idx * 54;
        const cy = 114 - idx * 18;
        return {
          frameIndex: idx,
          labelKo: `반사 ${idx + 1}`,
          deltaStrokes: [
            { id: `bg-${idx}-edge`, points: [{ x: 64, y: 128 }, { x: 306, y: 42 }], strokeWidthPx: 2.8, colorOklch: ink },
            { id: `bg-${idx}-glint`, points: [{ x: cx - 12, y: cy - 12 }, { x: cx + 12, y: cy + 12 }], strokeWidthPx: 3.4, colorOklch: accent },
          ],
        };
      }),
    };
  }

  return {
    cutId: "flipbook-hair-breeze-01",
    preset: "hair-breeze",
    titleKo: "바람에 흩날리는 머리카락",
    fps: 6,
    loopMode: "loop",
    heroStaticFrameIndex: 0,
    scrollStopVelocityThresholdPxPerSec: DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
    frames: [0, 1, 2, 3, 4].map((idx) => {
      const wave = Math.sin((idx / 5) * Math.PI * 2) * 14;
      const tipLift = Math.cos((idx / 5) * Math.PI * 2) * 9;
      return {
        frameIndex: idx,
        labelKo: idx === 0 ? "기준 자세(대표)" : `바람결 ${idx + 1}`,
        deltaStrokes: [
          {
            id: `hb-${idx}-main`,
            points: [
              { x: 96, y: 42 },
              { x: 164, y: 66 + wave * 0.5 },
              { x: 238, y: 78 + wave },
              { x: 304, y: 68 + tipLift },
            ],
            strokeWidthPx: 3.2,
            colorOklch: ink,
          },
          {
            id: `hb-${idx}-strand`,
            points: [
              { x: 108, y: 60 },
              { x: 178, y: 94 + wave * 0.65 },
              { x: 256, y: 108 + wave * 0.9 },
              { x: 316, y: 96 + tipLift * 0.8 },
            ],
            strokeWidthPx: 2.2,
            colorOklch: accent,
          },
        ],
      };
    }),
  };
}
