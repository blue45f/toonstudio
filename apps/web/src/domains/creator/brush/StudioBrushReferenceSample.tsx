import * as Dialog from "@radix-ui/react-dialog";
import { Maximize2, X } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const SAMPLE_WIDTH = 608;
const SAMPLE_HEIGHT = 244;

export function StudioBrushReferenceSample({
  source,
  density,
  compact = false,
}: {
  source: string;
  density: "summary" | "stroke" | "tile";
  compact?: boolean;
}) {
  return (
    <img
      src={source}
      alt=""
      width={SAMPLE_WIDTH}
      height={SAMPLE_HEIGHT}
      loading="lazy"
      decoding="async"
      data-studio-brush-preview="true"
      data-studio-brush-preview-kind="captured-stroke"
      data-studio-brush-preview-density={density}
      className={cn(
        "block w-full rounded-md border border-line bg-white object-contain",
        compact || density !== "stroke" ? "h-7" : "h-[2.125rem]",
        "[@media(max-height:32rem)]:h-7",
      )}
    />
  );
}

export function StudioBrushReferenceInspection({ source, brushName, ownerId }: {
  source: string;
  brushName: string;
  ownerId?: string;
}) {
  const bt = useBilingual("StudioBrushReferenceInspection");
  const [actualSize, setActualSize] = useState(false);
  const [failed, setFailed] = useState(false);
  const sizeOptions = [
    { actual: false, label: bt("전체 획", "Fit stroke") },
    { actual: true, label: bt("원본 크기", "Original size") },
  ] as const;

  return (
    <Dialog.Root onOpenChange={(open) => { if (open) { setActualSize(false); setFailed(false); } }}>
      <Dialog.Trigger asChild>
        <button type="button" className="min-h-11 w-16 shrink-0 rounded-lg text-center focus-visible:outline-2 focus-visible:outline-accent"
          aria-label={bt(`${brushName} 프리셋 획 견본 확대`, `Inspect ${brushName} preset stroke sample`)}>
          <StudioBrushReferenceSample source={source} density="summary" />
          <span className="mt-0.5 flex items-center justify-center gap-0.5 text-[0.58rem] font-semibold leading-tight text-fg-2">
            <Maximize2 size={9} aria-hidden />{bt("프리셋 획 견본", "Preset stroke sample")}
          </span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay data-studio-brush-reference-owner={ownerId} className="fixed inset-0 z-[180] bg-[oklch(0.12_0.012_70/0.72)]" />
        <Dialog.Content data-studio-brush-reference-owner={ownerId} className="fixed left-1/2 top-1/2 z-[181] grid max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[42rem] -translate-x-1/2 -translate-y-1/2 gap-3 overflow-y-auto rounded-2xl border border-line bg-card p-4 text-fg shadow-2xl">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-bold">{bt("브러시 획 견본", "Brush stroke sample")}</Dialog.Title>
              <p className="mt-0.5 text-sm font-semibold text-fg-2">{brushName}</p>
            </div>
            <Dialog.Close className={buttonClass({ variant: "ghost", size: "icon", className: "size-11 shrink-0" })}
              aria-label={bt("획 견본 닫기", "Close stroke sample")}><X size={18} aria-hidden /></Dialog.Close>
          </div>
          <Dialog.Description className="text-sm leading-6 text-fg-2">
            {bt("흰 종이에 그린 프리셋의 확정 획입니다. 현재 원고의 색·굵기와는 별개입니다.", "A settled preset stroke captured on white paper. Your document keeps its own color and size.")}
          </Dialog.Description>
          <div role="group" aria-label={bt("획 보기 배율", "Stroke zoom")} className="flex flex-wrap gap-2">
            {sizeOptions.map(({ actual, label }) => (
              <button key={label} type="button" disabled={failed} aria-pressed={actual === actualSize}
                className={buttonClass({ variant: actual === actualSize ? "solid" : "outline", className: "min-h-11" })}
                onClick={() => setActualSize(actual)}>{label}</button>
            ))}
          </div>
          {failed ? <p role="status" className="rounded-lg border border-line p-3 text-sm text-fg-2">
            {bt("획 견본을 불러오지 못했어요. 라이브러리에서 현재 브러시는 계속 사용할 수 있어요.", "The sample could not load. You can keep using this brush.")}
          </p> : (
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 원본 크기의 가로 스크롤에 키보드 포커스가 필요하다.
            <div role="region" aria-label={bt("등록된 획 이미지", "Captured stroke image")} tabIndex={actualSize ? 0 : undefined}
              className="min-w-0 overflow-x-auto overscroll-x-contain rounded-xl border border-line bg-white focus-visible:outline-2 focus-visible:outline-accent">
              <img src={source} width={SAMPLE_WIDTH} height={SAMPLE_HEIGHT} decoding="async" onError={() => setFailed(true)}
                alt={bt(`${brushName}의 흰 종이 위 확정 획`, `Settled ${brushName} stroke on white paper`)}
                className={cn("mx-auto block h-auto", actualSize ? "w-[608px] max-w-none" : "max-w-full")} />
            </div>
          )}
          {actualSize && !failed ? <p className="text-xs leading-5 text-fg-2">
            {bt("이미지 1픽셀을 화면 1 CSS 픽셀에 표시해요. 잘린 부분은 좌우로 이동해 볼 수 있어요.", "One image pixel is shown per CSS pixel. Scroll sideways to see clipped areas.")}
          </p> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
