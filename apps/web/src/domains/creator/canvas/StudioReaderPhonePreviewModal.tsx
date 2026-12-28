import { Smartphone } from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const READER_EMPTY_ART_SRC = "/brand/atelier-editorial/atelier-spot-reader-phone.webp";

const READER_PREVIEW_WIDTH_PRESETS = [
  { id: "narrow", label: "폰 375px", labelEn: "Phone 375px", px: 375, isPhoneBezel: true },
  { id: "normal", label: "태블릿 768px", labelEn: "Tablet 768px", px: 768, isPhoneBezel: false },
  { id: "wide", label: "와이드", labelEn: "Wide", px: 1024, isPhoneBezel: false },
] as const;

export type ReaderPreviewWidthId = (typeof READER_PREVIEW_WIDTH_PRESETS)[number]["id"];

function EmptyReaderPreviewState({
  emptyMessage,
}: {
  emptyMessage?: string;
}): ReactElement {
  const bt = useBilingual("studio-reader-phone-preview");
  const [imageFailed, setImageFailed] = useState(false);
  const message =
    emptyMessage ??
    bt(
      "표시할 페이지가 없어요. 페이지를 추가하면 독자 화면으로 바로 보여 드려요.",
      "No pages yet. Add a page to preview it in the reader frame.",
    );

  return (
    <div
      data-testid="reader-phone-empty-state"
      className="flex flex-col items-center gap-3 rounded-xl bg-card p-3 text-center"
    >
      {imageFailed ? (
        <div
          data-testid="reader-phone-empty-fallback"
          className="grid aspect-video w-full place-items-center rounded-lg bg-raised text-fg-3"
        >
          <Smartphone size={28} aria-hidden="true" />
        </div>
      ) : (
        <img
          src={READER_EMPTY_ART_SRC}
          alt={bt(
            "세로 스크롤 원고와 독자 미리보기 기기가 놓인 작업대 삽화",
            "Atelier desk illustration with a vertical scroll manuscript and reader device",
          )}
          width={1280}
          height={720}
          loading="lazy"
          decoding="async"
          onError={() => setImageFailed(true)}
          onLoad={(event) => {
            if (event.currentTarget.complete && event.currentTarget.naturalWidth === 0) {
              setImageFailed(true);
            }
          }}
          className="aspect-video w-full rounded-lg object-cover"
        />
      )}
      <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {message}
      </p>
    </div>
  );
}

export function StudioReaderPhoneWidthChips({
  value,
  onChange,
}: {
  value: ReaderPreviewWidthId;
  onChange: (next: ReaderPreviewWidthId) => void;
}): ReactElement {
  const bt = useBilingual("studio-reader-phone-preview");

  return (
    <div
      role="group"
      aria-label={bt("미리보기 폭 전환", "Preview viewport width")}
      className="flex flex-wrap items-center gap-1"
    >
      {READER_PREVIEW_WIDTH_PRESETS.map((preset) => {
        const selected = value === preset.id;
        const label = bt(preset.label, preset.labelEn);
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onChange(preset.id)}
            aria-pressed={selected}
            title={`${bt("미리보기 폭", "Preview width")} — ${label}`}
            className={cn(
              "min-h-11 shrink-0 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium tabular-nums transition-colors motion-reduce:transition-none [word-break:keep-all]",
              selected
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function StudioReaderPhonePreviewModal({
  widthId,
  isEmpty,
  emptyMessage,
  children,
}: {
  widthId: ReaderPreviewWidthId;
  isEmpty: boolean;
  emptyMessage?: string;
  children?: ReactNode;
}): ReactElement {
  const preset =
    READER_PREVIEW_WIDTH_PRESETS.find((item) => item.id === widthId) ??
    READER_PREVIEW_WIDTH_PRESETS[0];

  const body = isEmpty ? <EmptyReaderPreviewState emptyMessage={emptyMessage} /> : children;

  if (!preset.isPhoneBezel) {
    return (
      <div
        data-testid="reader-viewport-frame"
        data-reader-viewport-width={preset.px}
        className="mx-auto min-w-0 w-full flex-1"
        style={{ maxWidth: preset.px }}
      >
        {body}
      </div>
    );
  }

  return (
    <div
      data-testid="reader-phone-bezel"
      data-reader-viewport-width={preset.px}
      className="relative mx-auto box-border w-full shrink-0 overflow-hidden rounded-[2rem] border-[6px] border-fg/80 bg-canvas shadow-xl"
      style={{ maxWidth: preset.px }}
    >
      <div
        aria-hidden="true"
        data-testid="reader-phone-notch"
        className="flex items-center justify-between px-4 pb-1.5 pt-2.5"
      >
        <span className="text-xs font-semibold tabular-nums text-fg-2">9:41</span>
        <span className="h-5 w-24 rounded-full bg-fg/85" />
        <span className="text-xs font-medium tabular-nums text-fg-3">375px</span>
      </div>
      <div
        data-testid="reader-phone-safe-area"
        className="relative px-2 py-2"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-2 z-20 w-px border-l border-dashed border-accent/30"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-2 z-20 w-px border-r border-dashed border-accent/30"
        />
        {body}
      </div>
      <div
        aria-hidden="true"
        data-testid="reader-phone-home-indicator"
        className="mx-auto my-2.5 h-1 w-28 rounded-full bg-fg/35"
      />
    </div>
  );
}
