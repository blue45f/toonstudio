import { Suspense } from "react";

import { normalizeTextPath, type TextPathConfig } from "./studio-text-path";
import type { El, TextEl } from "../studio-element-model";
import { StudioTextEffectPanel, StudioTextPathPanel } from "../studio-page-lazy-ui";
import { StudioInspectorSection } from "../StudioInspectorSection";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";
import { StudioCircularTextPanel } from "../text/StudioCircularTextPanel";

import { useT } from "@/shared/lib/i18n";

export function StudioAdvancedTypographyControls({ text, patchEl }: {
  text: TextEl;
  patchEl: (id: string, patch: Partial<El>) => void;
}) {
  const t = useT();
  return (
    <StudioInspectorSection
      sectionId="element.typography-advanced"
      activeCount={text.textPath ? 1 : 0}
      loadingLabel={t("studio.canvas.panelLoading.advancedTypesetting", "고급 조판을 여는 중...")}
    >
      <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.textEffectsPanel", "글자 효과 패널을 여는 중...")} />}>
        <StudioTextEffectPanel text={text} onApply={(patch) => patchEl(text.id, patch as Partial<El>)} />
      </Suspense>
      <div className="border-t border-line/40 pt-2.5">
        <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.curvedTextPanel", "곡선 텍스트 패널을 여는 중...")} />}>
          <StudioTextPathPanel
            value={normalizeTextPath(text.textPath)}
            onPatch={(patch: Partial<TextPathConfig>) =>
              patchEl(text.id, {
                textPath: normalizeTextPath({ ...normalizeTextPath(text.textPath), ...patch }),
              } as Partial<El>)
            }
            onApplyPreset={(v: TextPathConfig) => patchEl(text.id, { textPath: v } as Partial<El>)}
            onReset={() => patchEl(text.id, { textPath: undefined } as Partial<El>)}
          />
        </Suspense>
      </div>
      {/* CSP 패리티(main 6ddf0406): 원형 텍스트. 외곽선·그림자는 외형 섹션이, 자간·행간은 문단
          섹션이 이미 소유하므로 main 의 중복 블록은 들이지 않는다 — 밀도 감사의
          duplicate-control-id 계약이 그 이유다. */}
      <div className="mt-2.5 border-t border-line/40 pt-2.5">
        <StudioCircularTextPanel
          text={text.text}
          enabled={
            text.textPath?.shape === "circleUp" ||
            text.textPath?.shape === "circleDown"
          }
          options={{
            centerX: text.x + text.width / 2,
            centerY: text.y + (text.fontSize || 24),
            radius: Math.max(30, (text.textPath?.curve ?? 50) * 2),
            startAngleDeg: -90,
            direction:
              text.textPath?.shape === "circleDown"
                ? "counter-clockwise"
                : "clockwise",
            orientation: "outward",
          }}
          onToggleEnabled={(enabled) => {
            if (enabled) {
              patchEl(text.id, {
                textPath: { shape: "circleUp", curve: 50 },
              } as Partial<El>);
            } else {
              patchEl(text.id, {
                textPath: undefined,
              } as Partial<El>);
            }
          }}
          onOptionsChange={(options) => {
            const shape =
              options.direction === "counter-clockwise"
                ? "circleDown"
                : "circleUp";
            patchEl(text.id, {
              textPath: {
                shape,
                curve: Math.round(options.radius / 2),
              },
            } as Partial<El>);
          }}
        />
      </div>
    </StudioInspectorSection>
  );
}
