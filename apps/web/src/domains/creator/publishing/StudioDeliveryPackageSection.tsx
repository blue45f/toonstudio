import { useState } from "react";
import {
  buildDeliveryPackagePlan,
  DELIVERY_PRESETS,
  type DeliveryPresetId,
} from "./platform-delivery-package";
import { StudioSerialReleaseSection } from "./StudioSerialReleaseSection";

/** 플랫폼별 출고 패키지 준비 상태. 미확인 규격은 확인 필요로 적는다. */
export function StudioDeliveryPackageSection({
  documentWidthPx,
  documentHeightPx,
  aiUsage,
  aiDisclosure,
}: {
  readonly documentWidthPx: number;
  readonly documentHeightPx: number;
  readonly aiUsage: "none" | "assisted" | "generated";
  readonly aiDisclosure: string;
}) {
  const [presetId, setPresetId] = useState<DeliveryPresetId>("domestic-challenge");
  const plan = buildDeliveryPackagePlan({
    presetId, documentWidthPx, documentHeightPx, aiUsage, aiDisclosure,
  });
  return (
    <section aria-label="플랫폼별 출고 패키지" className="mt-4 rounded-xl border border-line bg-card/40 p-3">
      <h3 className="text-sm font-bold text-fg">플랫폼별 출고 패키지</h3>
      <div role="group" aria-label="출고 프리셋" className="mt-2 flex flex-wrap gap-1.5">
        {DELIVERY_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={presetId === preset.id}
            onClick={() => setPresetId(preset.id)}
            className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              presetId === preset.id
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2"
            }`}
          >
            {preset.labelKo}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-fg-3 break-keep">
        {plan.preset.noteKo} 현재 문서 {documentWidthPx}×{documentHeightPx}px ·{" "}
        {plan.sliceStatus === "planned"
          ? `슬라이스 ${plan.slices.length}장`
          : "슬라이스 규격 확인 필요"} · {plan.thumbnailLabelKo}
      </p>
      <ul className="mt-2 space-y-1 text-xs text-fg-2">
        {plan.checklist.map((item) => (
          <li key={item.id}>{item.done ? "✓" : "○"} {item.labelKo}</li>
        ))}
      </ul>
      <StudioSerialReleaseSection aiRecordAttached={plan.aiRecordAttached} />
    </section>
  );
}
