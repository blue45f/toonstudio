/**
 * `.clip` 색조 보정 레이어를 Studio 조정 요소로 변환한다.
 *
 * PSD 조정 변환(`studio-psd-adjustment-import.ts`)과 같은 파라미터 약속을 쓴다.
 * 레벨·커브 기록은 0번 마스터, 1·2·3번 빨강·초록·파랑(R1 확정, 설계 문서 3.10절).
 * 변환할 수 없는 종류는 throw 하지 않고 `unsupported`로 돌려준다 — 가져오기 전체를
 * 막지 않고 리포트 정밀도만 높이는 것이 목적이다.
 */
import type { ClipAdjustmentParameters } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { StudioAdjustmentKind } from "../filter/studio-adjustment-effect-graph";

function hexColor(color: { readonly r: number; readonly g: number; readonly b: number }): string {
  const channel = (value: number): string =>
    Math.round(Math.min(255, Math.max(0, value)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

const CLIP_LEVEL_CHANNELS = ["rgb", "red", "green", "blue"] as const;

export interface StudioClipConvertedAdjustment {
  readonly kind: StudioAdjustmentKind;
  readonly parameters: Record<string, number | string | boolean | readonly number[]>;
  readonly notes: readonly string[];
}

export function convertClipAdjustment(
  parameters: ClipAdjustmentParameters,
): { readonly status: "converted"; readonly adjustment: StudioClipConvertedAdjustment } | { readonly status: "unsupported"; readonly reason: string } {
  switch (parameters.kind) {
    case "brightness-contrast": {
      // CSP는 밝기·대비 모두 −100..100. Studio 실행기는 PSD 척도(밝기 −150..150,
      // 대비 −50..100)로 읽으므로 대비만 그 범위에 맞춘다.
      const contrast = clampInt(parameters.contrast, -50, 100);
      const notes = contrast === parameters.contrast
        ? []
        : [`대비가 Studio 범위(−50..100)에 맞게 ${parameters.contrast}에서 ${contrast}(으)로 조정됐어요.`];
      return {
        status: "converted",
        adjustment: {
          kind: "brightness-contrast",
          parameters: { brightness: clampInt(parameters.brightness, -100, 100), contrast },
          notes,
        },
      };
    }
    case "levels": {
      const converted: Record<string, number | string | boolean | readonly number[]> = {};
      for (let slot = 0; slot < 4; slot += 1) {
        const channel = parameters.channels[slot];
        const name = CLIP_LEVEL_CHANNELS[slot]!;
        if (channel === undefined) continue;
        // u16(0..65535) → 0..255. 감마는 0x7FFF = 1.0.
        converted[`${name}ShadowInput`] = Math.round((channel.inputBlack / 65535) * 255);
        converted[`${name}HighlightInput`] = Math.round((channel.inputWhite / 65535) * 255);
        converted[`${name}ShadowOutput`] = Math.round((channel.outputBlack / 65535) * 255);
        converted[`${name}HighlightOutput`] = Math.round((channel.outputWhite / 65535) * 255);
        converted[`${name}MidtoneInput`] = Math.round((channel.gamma / 32767) * 100) / 100;
      }
      return { status: "converted", adjustment: { kind: "levels", parameters: converted, notes: [] } };
    }
    case "tone-curve": {
      const converted: Record<string, number | string | boolean | readonly number[]> = {};
      for (let slot = 0; slot < 4; slot += 1) {
        const curve = parameters.curves[slot];
        const name = CLIP_LEVEL_CHANNELS[slot]!;
        if (curve === undefined || curve.length === 0) continue;
        // u16(0..65535) → 0..255, [in, out, ...] 평탄 배열(PSD와 같은 약속).
        converted[`${name}Points`] = curve.flatMap((point) => [
          Math.round((point.x / 65535) * 255),
          Math.round((point.y / 65535) * 255),
        ]);
      }
      return { status: "converted", adjustment: { kind: "curves", parameters: converted, notes: [] } };
    }
    case "hue-saturation-value":
      return {
        status: "converted",
        adjustment: {
          kind: "hsl",
          parameters: {
            hue: clampInt(parameters.hue, -180, 180),
            saturation: clampInt(parameters.saturation, -100, 100),
            lightness: clampInt(parameters.value, -100, 100),
          },
          notes: [],
        },
      };
    case "color-balance": {
      const converted: Record<string, number | string | boolean | readonly number[]> = {};
      const bands = [
        ["shadows", parameters.shadows],
        ["midtones", parameters.midtones],
        ["highlights", parameters.highlights],
      ] as const;
      for (const [band, values] of bands) {
        // CSP는 R·G·B −100..100, PSD는 반대 부호의 C·M·Y −100..100이다.
        converted[`${band}CyanRed`] = -clampInt(values.r, -100, 100);
        converted[`${band}MagentaGreen`] = -clampInt(values.g, -100, 100);
        converted[`${band}YellowBlue`] = -clampInt(values.b, -100, 100);
      }
      converted.preserveLuminosity = parameters.preserveLuminosity;
      return { status: "converted", adjustment: { kind: "color-balance", parameters: converted, notes: [] } };
    }
    case "invert":
      return { status: "converted", adjustment: { kind: "invert", parameters: {}, notes: [] } };
    case "posterize":
      return {
        status: "converted",
        adjustment: { kind: "posterize", parameters: { levels: clampInt(parameters.levels, 2, 255) }, notes: [] },
      };
    case "threshold":
      return {
        status: "converted",
        adjustment: {
          kind: "threshold",
          parameters: { level: clampInt(parameters.threshold, 0, 255) },
          notes: [],
        },
      };
    case "gradient-map": {
      if (parameters.gradient === null) {
        return { status: "unsupported", reason: "그라데이션 맵 설정이 없어 기본 그라데이션은 가져오지 않았어요." };
      }
      const stops = parameters.gradient.stops.map((stop) => {
        const position = Math.round(stop.position * 100) / 100;
        return `${position}:${hexColor(stop.color)}:50`;
      });
      return {
        status: "converted",
        adjustment: {
          kind: "gradient-map",
          parameters: { stops: stops.join(",") },
          notes: ["그라데이션 맵의 보간 곡선은 Studio 근사로 적용돼요."],
        },
      };
    }
    case "grayscale":
      return {
        status: "converted",
        adjustment: {
          kind: "black-white",
          parameters: { reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 },
          notes: ["그레이스케일은 Studio 흑백 기본 가중으로 가져왔어요."],
        },
      };
    case "texture-map":
      return { status: "unsupported", reason: "텍스처 맵 보정은 Studio 조정으로 바꿀 수 없어요." };
    case "binary-trace":
      return { status: "unsupported", reason: "2값 트레이스 보정은 Studio 조정으로 바꿀 수 없어요." };
  }
}

