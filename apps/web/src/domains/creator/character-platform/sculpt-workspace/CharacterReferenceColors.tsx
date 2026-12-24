import { Pipette } from "lucide-react";

import { frozenStatus3Text } from "../../studio-authoring-tools-status-i18n";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import type { CharacterReferencePalette } from "./character-sculpt-palette-extract";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly binding: CharacterShaperBinding;
  readonly palette: CharacterReferencePalette;
  readonly activeSwatch: string | null;
  readonly onSelect: (color: string) => void;
  readonly applied: string | null;
  readonly onApplied: (message: string) => void;
  readonly blockedReason: string | null;
  readonly garment: "top" | "outer" | null;
}

export function CharacterReferenceColors({
  binding, palette, activeSwatch, onSelect, applied, onApplied, blockedReason, garment,
}: Props) {
  const bt = useBilingual("CharacterReferenceColors");
  const title = bt("뽑아낸 팔레트", "Extracted colors");
  const estimates = [
    { label: bt("머리색 추정", "Hair"), color: palette.hair },
    { label: bt("피부색 추정", "Skin"), color: palette.skin },
    { label: bt("포인트 색", "Accent"), color: palette.accent },
  ];
  // 추정한 색이 대표색과 달라도 선택한 칩이 항상 화면에 보이게 한다.
  const swatches = [...new Set([...palette.swatches, ...estimates.flatMap(({ color }) => color ? [color] : [])])];
  const targets = [
    { key: "hairBase", name: bt("헤어", "Hair"), label: bt("헤어 색으로", "Use for hair"), reason: null },
    {
      key: "iris", name: bt("눈동자", "Iris"), label: bt("눈동자 색으로", "Use for eyes"),
      reason: binding.profile.irisTintable === false
        ? frozenStatus3Text("studio.frozenStatus3.refDrawer.irisBlockedReason", "이 모델에서는 홍채 메시를 찾지 못했어요.")
        : null,
    },
    {
      key: "top",
      name: garment === "outer" ? bt("겉옷", "Outerwear") : bt("상의", "Top"),
      label: garment === "outer" ? bt("겉옷 색으로", "Use for outerwear") : bt("상의 색으로", "Use for top"),
      reason: garment ? null : bt("상의를 먼저 입혀야 색을 바꿀 수 있어요.", "Add a top before changing its color."),
    },
  ] as const;

  return (
    <section aria-label={title} className="min-w-0 rounded-2xl border border-line bg-card/60 p-3 text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere] [word-break:keep-all]">
      <h3 className="font-bold text-fg">{title}</h3>
      <div role="group" aria-label={bt("팔레트 색 고르기", "Select a color")} className="mt-2 flex flex-wrap gap-1">
        {swatches.map((color) => (
          <button
            key={color}
            type="button"
            aria-pressed={activeSwatch === color}
            aria-label={formatI18nTemplate(bt("색 {hex} 고르기", "Choose {hex}"), { hex: color.toUpperCase() })}
            title={color.toUpperCase()}
            onClick={() => onSelect(color)}
            className={cn(
              "grid size-11 place-items-center rounded-lg border", STUDIO_FOCUS_RING,
              activeSwatch === color ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-strong",
            )}
          >
            <span aria-hidden className="size-7 rounded-md border border-line-strong" style={{ backgroundColor: color }} />
          </button>
        ))}
      </div>
      <dl className="mt-2 space-y-1">
        {estimates.map(({ label, color }) => (
          <div key={label} className="flex flex-wrap items-center justify-between gap-x-2">
            <dt className="font-semibold">{label}</dt>
            <dd className="flex items-center gap-1.5 tabular-nums">
              {color && <span aria-hidden className="size-3.5 rounded-full border border-line-strong" style={{ backgroundColor: color }} />}
              {color?.toUpperCase() ?? frozenStatus3Text("studio.frozenStatus3.refDrawer.notFoundValue", "찾지 못했어요")}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,6rem),1fr))] gap-1">
        {targets.map(({ key, name, label, reason }) => (
          <button
            key={key}
            type="button"
            disabled={activeSwatch === null || blockedReason !== null || reason !== null}
            title={blockedReason ?? reason ?? activeSwatch?.toUpperCase()}
            onClick={() => {
              if (activeSwatch === null || blockedReason !== null || reason !== null) return;
              binding.commitColor(key, activeSwatch);
              onApplied(frozenStatus3Text("studio.frozenStatus3.refDrawer.colorChanged", {
                name, color: activeSwatch.toUpperCase(),
              }, "{name} 색을 {color}(으)로 바꿨어요."));
            }}
            className={cn(
              "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-2 font-semibold hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-50",
              STUDIO_FOCUS_RING,
            )}
          >
            <Pipette size={13} aria-hidden className="shrink-0" />
            {label}
          </button>
        ))}
      </div>
      {!blockedReason && targets.map(({ key, reason }) => reason && (
        <p key={key} className="mt-1">{reason}</p>
      ))}
      <p role="status" aria-label={bt("팔레트 적용 결과", "Color result")} className="mt-1 min-h-4">
        {blockedReason ?? applied ?? (activeSwatch === null ? bt("색을 찾지 못했어요. 다른 이미지를 선택해 주세요.", "No colors found. Choose another image.") : "")}
      </p>
    </section>
  );
}
