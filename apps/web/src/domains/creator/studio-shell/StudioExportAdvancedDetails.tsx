import { SlidersHorizontal } from "lucide-react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioExportTargetProfile } from "../export/export-preflight";
import type { StudioExportDraftInput } from "../project/project-export-snapshot";
import { numberValue } from "./studio-export-panel-helpers";

const INPUT_CLASS =
  "mt-1 min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

export function StudioExportAdvancedDetails({
  className,
  draft,
  profile,
  estimatedMb,
  onPatch,
}: {
  readonly className?: string;
  readonly draft: StudioExportDraftInput;
  readonly profile: StudioExportTargetProfile;
  readonly estimatedMb: number;
  readonly onPatch: <K extends keyof StudioExportDraftInput>(
    key: K,
    value: StudioExportDraftInput[K],
  ) => void;
}) {
  const bt = useBilingual("StudioExportAdvancedDetails");

  return (
    <SiteDisclosure className={className} title={bt("세부 설정", "Settings")} icon={SlidersHorizontal}>
      <div data-testid="studio-export-advanced-settings">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="min-w-0 text-xs font-bold text-fg-2">
            {bt("가로 폭", "Width")}
            <input
              type="number"
              min={1}
              value={draft.width}
              onChange={(event) => onPatch("width", numberValue(event.target.value, draft.width))}
              className={INPUT_CLASS}
            />
          </label>
          <label className="min-w-0 text-xs font-bold text-fg-2">
            {bt("전체 높이", "Height")}
            <input
              type="number"
              min={1}
              value={draft.height}
              onChange={(event) => onPatch("height", numberValue(event.target.value, draft.height))}
              className={INPUT_CLASS}
            />
          </label>
          <label className="min-w-0 text-xs font-bold text-fg-2">
            {bt("예상 용량 (MB)", "Estimated size (MB)")}
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={estimatedMb}
              onChange={(event) =>
                onPatch("estimatedFileSizeBytes", numberValue(event.target.value, 1) * 1024 * 1024)
              }
              className={INPUT_CLASS}
            />
          </label>
          <label className="min-w-0 text-xs font-bold text-fg-2">
            {bt("인쇄 선명도 (DPI)", "Print Resolution (DPI)")}
            <input
              type="number"
              min={1}
              value={draft.dpi ?? ""}
              onChange={(event) =>
                onPatch("dpi", event.target.value ? numberValue(event.target.value, 72) : null)
              }
              className={INPUT_CLASS}
              placeholder={bt("웹 연재는 자동", "Automatic for web")}
            />
          </label>
          <label className="min-w-0 text-xs font-bold text-fg-2">
            {bt("색 공간", "Color space")}
            <select
              value={draft.colorSpace}
              onChange={(event) => onPatch("colorSpace", event.target.value)}
              className={INPUT_CLASS}
            >
              {(profile.allowedColorSpaces ?? ["srgb"]).map((space) => (
                <option key={space} value={space}>
                  {space === "srgb" ? bt("화면 표준 색상 (sRGB)", "Standard Screen Color (sRGB)") : space.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 text-xs font-bold text-fg-2">
            {bt("가장 작은 글자 (px)", "Smallest text (px)")}
            <input
              type="number"
              min={1}
              value={draft.minimumTextPx ?? ""}
              onChange={(event) =>
                onPatch(
                  "minimumTextPx",
                  event.target.value ? numberValue(event.target.value, 12) : null,
                )
              }
              className={INPUT_CLASS}
            />
          </label>
          <label className="min-w-0 text-xs font-bold text-fg-2">
            {bt("대체 텍스트 범위", "Alt text coverage")}
            <select
              value={String(draft.altTextCoverage)}
              onChange={(event) => onPatch("altTextCoverage", Number(event.target.value))}
              className={INPUT_CLASS}
            >
              <option value="0">0%</option>
              <option value="0.5">50%</option>
              <option value="1">100%</option>
            </select>
          </label>
        </div>

        <div className="mt-4 grid gap-x-3 border-t border-line pt-4 sm:grid-cols-2 xl:grid-cols-4">
          {(
            [
              ["readingOrderComplete", bt("읽기 순서 완료", "Reading order complete")],
              ["aiDisclosurePrepared", bt("AI 보조 사용 표기 준비", "AI disclosure prepared")],
              ["captionsComplete", bt("자막·대본 준비 완료", "Captions complete")],
              ["editableStructurePreserved", bt("레이어 편집 구조 유지", "Editable structure preserved")],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex min-h-11 min-w-0 items-center gap-2 break-keep rounded-lg text-xs font-bold text-fg-2 focus-within:ring-2 focus-within:ring-accent/40 motion-reduce:transition-none"
            >
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                checked={draft[key]}
                onChange={(event) => onPatch(key, event.target.checked)}
              />
              {label}
            </label>
          ))}
        </div>
      </div>
    </SiteDisclosure>
  );
}
