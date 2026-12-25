import { Box, LayoutTemplate, Play } from "lucide-react";
import { useState, type ReactElement } from "react";

import type { StudioMarketplacePackApplyOptions } from "../assets/marketplace-deep-link-auto-apply";
import { useStudioMarketplaceApply } from "../assets/StudioMarketplaceApplyContext";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";
import { cx } from "@/shared/lib/cx";
import { FOCUS, PRIMARY } from "./marketplace-constants";

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;

function extractEntryPaletteColors(
  entry: StudioCreatorPackDefinition["entries"][number] | undefined,
): readonly string[] {
  if (!entry || entry.delivery.mode !== "portable-json") return [];
  const rawColors = entry.delivery.definition.colors;
  if (!Array.isArray(rawColors)) return [];
  return rawColors
    .filter((value): value is string => typeof value === "string" && HEX_COLOR_RE.test(value))
    .slice(0, 8);
}

export interface CommunityRecordApplyActionProps {
  readonly pack: StudioCreatorPackDefinition | null;
  readonly bundled: boolean;
  readonly installed: boolean;
  readonly onStatus: (message: string, error: boolean) => void;
}

export function CommunityRecordApplyAction({
  pack,
  bundled,
  installed,
  onStatus,
}: CommunityRecordApplyActionProps): ReactElement | null {
  const applyContext = useStudioMarketplaceApply();
  const [busy, setBusy] = useState(false);
  const [selectedEntryId, setSelectedEntryId] = useState(() => pack?.entries[0]?.id ?? "");

  if (!pack || !applyContext) return null;

  const isDirectKind = pack.resourceKind === "brush"
    || pack.resourceKind === "palette"
    || pack.resourceKind === "filter";
  const isBundledOpenKind = pack.resourceKind === "template"
    || pack.resourceKind === "3d-preset"
    || pack.resourceKind === "3d-asset";
  const selectedEntry = pack.entries.find((entry) => entry.id === selectedEntryId)
    ?? pack.entries[0];

  const runDirectApply = (options?: StudioMarketplacePackApplyOptions) => {
    setBusy(true);
    void applyContext.applyInstalledPack(pack, options)
      .then((result) => onStatus(result.message, result.status !== "applied"))
      .catch((caught: unknown) => {
        onStatus(
          caught instanceof Error && caught.message.trim()
            ? caught.message
            : "바로 적용하지 못했어요.",
          true,
        );
      })
      .finally(() => setBusy(false));
  };

  if (installed && isDirectKind) {
    const label = pack.resourceKind === "brush"
      ? "브러시 바로 적용"
      : pack.resourceKind === "palette"
        ? "팔레트 색 바로 적용"
        : "필터 바로 열기";
    const paletteSwatches = pack.resourceKind === "palette"
      ? extractEntryPaletteColors(selectedEntry)
      : [];

    return (
      <div className="mt-2 space-y-1.5">
        {pack.entries.length > 1 ? (
          <select
            value={selectedEntry?.id ?? ""}
            disabled={busy}
            aria-label={`${pack.metadata.name} 적용할 항목 선택`}
            onChange={(event) => setSelectedEntryId(event.target.value)}
            className={cx(
              "min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg disabled:cursor-not-allowed disabled:opacity-45",
              FOCUS,
            )}
          >
            {pack.entries.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        ) : null}
        {paletteSwatches.length > 0 && selectedEntry ? (
          <div
            role="group"
            aria-label={`${selectedEntry.name} 색상 바로 쓰기`}
            className="flex flex-wrap gap-1.5"
          >
            {paletteSwatches.map((hex, index) => (
              <button
                key={`${selectedEntry.id}:${hex}:${index}`}
                type="button"
                disabled={busy}
                aria-label={`${hex.toUpperCase()} 바로 쓰기`}
                title={hex.toUpperCase()}
                style={{ backgroundColor: hex }}
                onClick={() => runDirectApply({ entryId: selectedEntry.id, colorHex: hex })}
                className={cx(
                  "size-11 min-h-11 min-w-11 shrink-0 rounded-md border border-line-strong transition-transform hover:scale-105 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transform-none motion-reduce:transition-none",
                  FOCUS,
                )}
              />
            ))}
          </div>
        ) : null}
        <button
          type="button"
          disabled={busy}
          data-community-apply-pack={pack.metadata.id}
          onClick={() => runDirectApply(selectedEntry ? { entryId: selectedEntry.id } : undefined)}
          className={cx("inline-flex min-h-11 w-full items-center justify-center gap-1.5", PRIMARY, FOCUS)}
        >
          <Play size={14} aria-hidden />
          {busy ? "적용 중…" : label}
        </button>
      </div>
    );
  }

  if ((bundled || installed) && isBundledOpenKind) {
    const isTemplate = pack.resourceKind === "template";
    const label = isTemplate ? "장면 템플릿 열기" : "3D 편집기에서 열기";
    return (
      <div className="mt-2 space-y-1.5">
        {pack.entries.length > 1 ? (
          <select
            value={selectedEntry?.id ?? ""}
            disabled={busy}
            aria-label={`${pack.metadata.name} 적용할 항목 선택`}
            onChange={(event) => setSelectedEntryId(event.target.value)}
            className={cx(
              "min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg disabled:cursor-not-allowed disabled:opacity-45",
              FOCUS,
            )}
          >
            {pack.entries.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          disabled={busy}
          data-community-open-pack={pack.metadata.id}
          onClick={() => {
            setBusy(true);
            const openPromise = selectedEntry
              ? applyContext.openBundledPack(pack, selectedEntry.id)
              : applyContext.openBundledPack(pack);
            void openPromise
              .then((result) => onStatus(result.message, result.status !== "opened"))
              .catch((caught: unknown) => {
                onStatus(
                  caught instanceof Error && caught.message.trim()
                    ? caught.message
                    : "카탈로그를 열지 못했어요.",
                  true,
                );
              })
              .finally(() => setBusy(false));
          }}
          className={cx("inline-flex min-h-11 w-full items-center justify-center gap-1.5", PRIMARY, FOCUS)}
        >
          {isTemplate ? <LayoutTemplate size={14} aria-hidden /> : <Box size={14} aria-hidden />}
          {busy ? "여는 중…" : label}
        </button>
      </div>
    );
  }

  return null;
}
