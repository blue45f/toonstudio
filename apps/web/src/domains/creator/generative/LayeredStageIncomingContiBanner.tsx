import { Layers, X } from "lucide-react";
import { useEffect, useState, type JSX } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  roundtripStageLabelKo,
  type ContiRoundtripTargetStage,
  type StudioContiToLayeredStagePacket,
} from "../ai/studio-conti-layered-roundtrip-bridge";

interface LayeredStageIncomingContiBannerProps {
  readonly packet: StudioContiToLayeredStagePacket | null;
  readonly locked: boolean;
  readonly onApply: (
    packet: StudioContiToLayeredStagePacket,
    targetStage: ContiRoundtripTargetStage
  ) => void;
  readonly onDismiss: () => void;
}

export function LayeredStageIncomingContiBanner(
  props: LayeredStageIncomingContiBannerProps
): JSX.Element | null {
  const bt = useBilingual("StudioLayeredStageWorkbench");
  const packet = props.packet;
  const [stageOverride, setStageOverride] =
    useState<ContiRoundtripTargetStage>("lineart");

  useEffect(() => {
    if (packet) setStageOverride(packet.targetStage);
  }, [packet]);

  if (!packet) return null;

  return (
    <div
      role="status"
      data-testid="layered-incoming-conti-banner"
      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/45 bg-panel p-3 [word-break:keep-all]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <img
          data-testid="layered-incoming-conti-preview"
          src={packet.dataUrl}
          alt={packet.labelKo}
          className="h-14 w-14 shrink-0 rounded-xl bg-card object-contain ring-1 ring-line"
        />
        <div className="min-w-0 text-xs">
          <p className="font-bold text-accent">
            {bt(
              "받은 이미지 · 원고에 추가",
              "Received image · add to artwork"
            )}
          </p>
          <p className="truncate font-semibold text-fg">{packet.labelKo}</p>
          <p className="mt-1 text-fg-2">{bt(
            "삽입하면 현재 원고 크기에 맞춰 새 레이어로 추가합니다.",
            "Insert to add a new layer fitted to the current artwork."
          )}</p>
          <p className="tabular-nums text-fg-2">
            {packet.width}×{packet.height}px ·{" "}
            {roundtripStageLabelKo(stageOverride)}{" "}
            {stageOverride === "lineart" ? "(Multiply 합성)" : "(Normal 합성)"}
          </p>
          {packet.recipeSnapshot ? (
            <p
              data-testid="layered-incoming-conti-recipe-badge"
              className="mt-0.5 font-mono text-[11px] tabular-nums text-accent"
            >
              레시피 박제: {packet.recipeSnapshot.templateId} · 시드 #
              {packet.recipeSnapshot.seed} · 해시{" "}
              {packet.recipeSnapshot.imageContentHash.slice(0, 8)}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={bt("삽입할 목표 레이어 공정", "Target layer stage")}
          data-testid="layered-incoming-stage-select"
          value={stageOverride}
          disabled={props.locked}
          onChange={(e) =>
            setStageOverride(e.target.value as ContiRoundtripTargetStage)
          }
          className="min-h-11 rounded-xl border border-line bg-card px-2.5 text-xs font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
        >
          <option value="lineart">{bt("02 선화 레이어", "02 Lineart")}</option>
          <option value="coloring">{bt("03 채색 레이어", "03 Coloring")}</option>
        </select>

        <button
          type="button"
          data-testid="layered-apply-incoming-conti-btn"
          disabled={props.locked}
          onClick={() => props.onApply(packet, stageOverride)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Layers size={14} aria-hidden="true" />
          {bt(
            `${roundtripStageLabelKo(stageOverride)} 레이어로 삽입`,
            `Insert into ${stageOverride}`
          )}
        </button>

        <button
          type="button"
          data-testid="layered-dismiss-incoming-conti-btn"
          disabled={props.locked}
          onClick={props.onDismiss}
          aria-label={bt("받은 이미지 비우기", "Dismiss received image")}
          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
        >
          <X size={14} aria-hidden="true" />
          {bt("비우기", "Dismiss")}
        </button>
      </div>
    </div>
  );
}
