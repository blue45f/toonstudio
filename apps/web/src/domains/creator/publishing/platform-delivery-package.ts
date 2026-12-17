/**
 * 플랫폼별 출고 패키지(M8). 화면에는 일반 명칭만 쓴다.
 * 확인하지 못한 규격은 숫자로 적지 않고 확인 필요로 표시한다.
 */

export type DeliveryPresetId = "domestic-challenge" | "global-canvas" | "global-independent";

export interface DeliveryPreset {
  readonly id: DeliveryPresetId;
  readonly labelKo: string;
  /** 슬라이스 최대 높이. 확인 전이면 null. */
  readonly maxSliceHeightPx: number | null;
  readonly thumbnailAspect: "square" | "portrait" | null;
  readonly specStatus: "needs-confirmation";
  readonly noteKo: string;
}

export const DELIVERY_PRESETS: readonly DeliveryPreset[] = [
  {
    id: "domestic-challenge", labelKo: "국내 도전 연재",
    maxSliceHeightPx: null, thumbnailAspect: null, specStatus: "needs-confirmation",
    noteKo: "등록 화면에서 폭·용량·썸네일 규격을 확인한 뒤 확정해요.",
  },
  {
    id: "global-canvas", labelKo: "글로벌 캔버스 연재",
    maxSliceHeightPx: null, thumbnailAspect: null, specStatus: "needs-confirmation",
    noteKo: "AI 사용 정책과 썸네일 규격을 등록 화면에서 확인해요.",
  },
  {
    id: "global-independent", labelKo: "글로벌 독립 연재",
    maxSliceHeightPx: null, thumbnailAspect: null, specStatus: "needs-confirmation",
    noteKo: "회차 파일 단위와 예약 등록 방식을 확인해요.",
  },
];

export interface DeliveryPackagePlan {
  readonly preset: DeliveryPreset;
  readonly slices: readonly { readonly index: number; readonly heightPx: number }[];
  readonly sliceStatus: "planned" | "needs-confirmation";
  readonly thumbnailLabelKo: string;
  readonly checklist: readonly { readonly id: string; readonly labelKo: string; readonly done: boolean }[];
  readonly aiRecordAttached: boolean;
}

export function buildDeliveryPackagePlan(input: {
  readonly presetId: DeliveryPresetId;
  readonly documentWidthPx: number;
  readonly documentHeightPx: number;
  readonly aiUsage: "none" | "assisted" | "generated";
  readonly aiDisclosure?: string;
  readonly hasThumbnail?: boolean;
  readonly scheduledAt?: string | null;
}): DeliveryPackagePlan {
  const preset = DELIVERY_PRESETS.find((entry) => entry.id === input.presetId) ?? DELIVERY_PRESETS[0]!;
  const height = Math.max(0, Math.floor(input.documentHeightPx));
  const maxSlice = preset.maxSliceHeightPx;
  const slices = maxSlice && height > 0
    ? Array.from({ length: Math.ceil(height / maxSlice) }, (_, index) => ({
        index, heightPx: Math.min(maxSlice, height - index * maxSlice),
      }))
    : [{ index: 0, heightPx: height }];
  const aiRecordAttached = input.aiUsage === "none" || Boolean(input.aiDisclosure?.trim());
  return {
    preset,
    slices,
    sliceStatus: maxSlice ? "planned" : "needs-confirmation",
    thumbnailLabelKo: preset.thumbnailAspect === null
      ? "썸네일 규격 확인 필요"
      : preset.thumbnailAspect === "square" ? "정사각 썸네일" : "세로 썸네일",
    checklist: [
      { id: "spec", labelKo: "등록 화면에서 규격 확인", done: false },
      { id: "slice", labelKo: "슬라이싱 결과 확인", done: maxSlice !== null },
      { id: "thumbnail", labelKo: "썸네일 준비", done: input.hasThumbnail === true },
      { id: "ai-record", labelKo: "AI 사용 기록 첨부", done: aiRecordAttached },
      { id: "schedule", labelKo: "예약 등록 시각 정하기", done: Boolean(input.scheduledAt) },
    ],
    aiRecordAttached,
  };
}
