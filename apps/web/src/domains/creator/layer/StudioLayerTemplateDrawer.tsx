/**
 * 레이어 구조 템플릿을 등록하고 불러오며, 페이지에 그린 획을 SVG로 복사하는 드로어 (`StudioLayerCompsPanel` 내부 마운트).
 *
 * Clean-room implementation based on Ghidra/REA behavioral specification:
 * - evidence_id: ev_af42bc7907f5e98eacfcb3b02c9c7f14cbf6c06dd0234d34033ff0059556946b
 * - evidence_id: ev_0c6a677d38f821a7c782b943662be657510c27ee397e744fa128f63a1ca2d1fa
 */
import { useState } from "react";

import { resolveSvgExportSkipLabel } from "../status-i18n/studio-producer-error-i18n-exports";
import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useStudioStableHandlers } from "../workspace/stable-handlers";
import { uid } from "../workspace/studio-id";

import { copyLineArtSvg, lineArtToCopy } from "./line-art-svg-copy";
import {
  captureLayerStructureAsTemplate,
  instantiateLayerTemplate,
  listAllLayerTemplates,
  saveLayerTemplateToStorage,
} from "./studio-layer-template";
import { layerTemplateInLanguage } from "./studio-layer-template-names";

import type { LineArtSource } from "./line-art-svg-copy";
import type { StudioLayerCompGroupLike, StudioLayerLikeItem } from "./studio-layer-comps";
import type {
  InstantiatedLayerTemplateResult,
  StudioLayerTemplate,
} from "./studio-layer-template";
import type { ReactElement } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface StudioLayerTemplateDrawerProps {
  readonly layers: readonly StudioLayerLikeItem[];
  readonly groups?: readonly StudioLayerCompGroupLike[];
  /** 복사할 획이 있는 페이지. 없으면 복사 단추를 보이지 않는다. */
  readonly lineArt?: LineArtSource;
  readonly onApplyLayerTemplate?: (
    instantiated: InstantiatedLayerTemplateResult,
    template: StudioLayerTemplate,
  ) => void;
}

function readGroupName(group: StudioLayerCompGroupLike): string {
  if ("name" in group && typeof group.name === "string" && group.name.trim()) {
    return group.name;
  }
  return group.id;
}

export function StudioLayerTemplateDrawer({
  layers,
  groups,
  lineArt,
  onApplyLayerTemplate,
}: StudioLayerTemplateDrawerProps): ReactElement {
  const bt = useBilingual("studio.layerTemplate");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [layerTemplates, setLayerTemplates] = useState<readonly StudioLayerTemplate[]>(() =>
    listAllLayerTemplates(),
  );
  const [status, showStatus] = useState<{ readonly text: string; readonly warn: boolean } | null>(null);
  /** 하지 못했거나 화면과 다르게 된 일은 `warn`으로 알려 경고 색으로 보여 준다. */
  const setStatusMessage = (text: string, warn = false) => showStatus({ text, warn });
  const [copying, setCopying] = useState(false);
  const hasLineArt = lineArt !== undefined && lineArtToCopy(lineArt).strokes > 0;

  const handleCopyLineArt = async (source: LineArtSource) => {
    setCopying(true);
    setStatusMessage(bt("선화를 SVG로 만들고 있어요…", "Making the SVG…"));
    const result = await copyLineArtSvg(source);
    setCopying(false);
    if (result.kind === "copied") {
      setStatusMessage([
        say("벡터 선화 SVG를 클립보드에 복사했어요 ({count}개 획)", "Copied the vector line art as SVG (strokes: {count})", { count: result.strokes }),
        result.isUnclipped ? resolveSvgExportSkipLabel({ code: "clipMaskUnsupported" }) : "",
        result.changed > 0 ? say("화면과 조금 다른 곳 {count}군데", "Look slightly different: {count}", { count: result.changed }) : "",
        result.dropped > 0 ? say("옮기지 못한 획 {count}개", "Left out: {count}", { count: result.dropped }) : "",
        result.drafts > 0 ? say("밑그림 {count}개는 뺐어요", "Drafts left out: {count}", { count: result.drafts }) : "",
      ].filter(Boolean).join(" · "), result.isUnclipped || result.dropped > 0);
    } else if (result.kind === "dismissed") {
      setStatusMessage(bt("복사하지 않았어요.", "Nothing was copied."));
    } else if (result.kind === "only-drafts") {
      setStatusMessage(bt("밑그림을 빼면 담을 획이 없어서 복사하지 않았어요.", "Nothing was copied. Without the drafts, there are no strokes on this page."), true);
    } else if (result.kind === "unwritable") {
      setStatusMessage(bt("이 획들은 SVG로 옮길 수 없어서 복사하지 않았어요. PNG로 내보내 주세요.", "Nothing was copied, because these strokes can't be written as SVG. Export a PNG instead."), true);
    } else if (result.kind === "denied") {
      setStatusMessage(bt("클립보드에 복사하지 못했어요. 브라우저에서 클립보드 사용을 허용한 뒤 다시 눌러 주세요.", "Nothing was copied. Allow clipboard access in your browser, then try again."), true);
    } else {
      setStatusMessage(bt("선화를 SVG로 만들지 못했어요. 잠시 뒤에 다시 눌러 주세요.", "The SVG couldn't be made. Try again in a moment."), true);
    }
  };

  // 방금 그은 획을 원고에 넣으면 이 드로어도 새 목록으로 다시 그려진다. 그 목록으로 복사한다.
  const latest = useStudioStableHandlers({ copyLineArt: () => { if (lineArt) void handleCopyLineArt(lineArt); } });

  return (
    <details className="rounded-lg border border-line/70 bg-card/55 px-2.5 py-1.5 text-xs [word-break:keep-all]">
      <summary
        className={cn(
          "flex min-h-11 cursor-pointer list-none items-center justify-between font-semibold text-fg-2",
          STUDIO_EASE,
          STUDIO_FOCUS_RING,
        )}
      >
        <span>{bt("레이어 구조 템플릿", "Layer templates")}</span>
        <span className="tabular-nums text-xs text-fg-3">{say("{count}종", "{count}", { count: layerTemplates.length })}</span>
      </summary>
      <div className="space-y-2 border-t border-line/50 pt-2">
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={layers.length === 0}
            onClick={() => {
              const captured = captureLayerStructureAsTemplate({
                name: say("내 구조 ({count}층)", "My layers ({count})", { count: layers.length }),
                groups: (groups ?? []).map((g) => ({
                  id: g.id,
                  name: readGroupName(g),
                  collapsed: false,
                })),
                elements: layers.map((item) => ({
                  id: item.id,
                  opacity: item.opacity,
                  hidden: item.visible === false,
                  groupId: item.groupId,
                })),
              });
              saveLayerTemplateToStorage(captured);
              setLayerTemplates(listAllLayerTemplates());
              setStatusMessage(say("‘{name}’ 템플릿을 등록했어요.", "Saved the template “{name}”.", { name: captured.name }));
            }}
            className={cn(
              "flex min-h-11 w-full items-center justify-center rounded-md border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
            )}
          >
            {bt("현재 레이어 구조를 템플릿으로 등록", "Save the current layers as a template")}
          </button>
          {lineArt ? (
            <button
              type="button"
              disabled={!hasLineArt || copying}
              title={hasLineArt
                ? bt("고른 획이 있으면 그 획만, 없으면 이 페이지에 보이는 획을 모두 복사해요.", "Copies the selected strokes, or every visible stroke on this page when none is selected.")
                : bt("이 페이지에 보이는 획이 없어요.", "There are no visible strokes on this page.")}
              onClick={() => {
                lineArt.settleStrokes?.();
                latest.copyLineArt();
              }}
              className={cn(
                "flex min-h-11 w-full items-center justify-center rounded-md border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
              )}
            >
              {bt("벡터 선화 SVG 복사", "Copy vector line art as SVG")}
            </button>
          ) : null}
        </div>

        {status ? (
          <p
            role="status"
            aria-live="polite"
            className={cn("rounded-md border px-2.5 py-1.5 text-xs font-medium", status.warn ? "border-warning/40 bg-warning/10 text-warning" : "border-accent/35 bg-accent-soft/35 text-fg")}
          >
            {status.text}
          </p>
        ) : null}

        <div className="max-h-44 space-y-1.5 overflow-y-auto overscroll-contain">
          {layerTemplates.map((template) => layerTemplateInLanguage(bt, template)).map((tpl) => (
            <div
              key={tpl.id}
              className="flex items-center justify-between gap-2 rounded-md border border-line/50 bg-canvas/60 px-2.5 py-1 [contain-intrinsic-block-size:auto_3.5rem] [content-visibility:auto] focus-within:[content-visibility:visible]"
            >
              <span className="min-w-0 truncate text-xs font-medium text-fg">{tpl.name}</span>
              <button
                type="button"
                onClick={() => {
                  const inst = instantiateLayerTemplate(tpl, {
                    existingLayerIds: layers.map((l) => l.id),
                    existingGroupIds: (groups ?? []).map((g) => g.id),
                    // 펼칠 때마다 다른 ID를 쓴다. 다른 페이지나 원고의 폴더와 같은 것으로 보이지 않는다.
                    idPrefix: `tpl-${uid().slice(0, 8)}`,
                  });
                  onApplyLayerTemplate?.(inst, tpl);
                  setStatusMessage(
                    onApplyLayerTemplate
                      ? say("‘{name}’ 구조를 페이지에 적용했어요 ({count}개 레이어).", "Added “{name}” to the page (layers: {count}).", { name: tpl.name, count: inst.layers.length })
                      : say("‘{name}’ 구조를 준비했어요 ({count}개 레이어).", "“{name}” is ready (layers: {count}).", { name: tpl.name, count: inst.layers.length }),
                  );
                }}
                className={cn(
                  "min-h-11 shrink-0 rounded border border-line bg-card px-3 text-xs font-semibold tabular-nums text-fg-2 hover:bg-raised hover:text-fg",
                  STUDIO_EASE,
                  STUDIO_FOCUS_RING,
                )}
              >
                {say("적용 ({count})", "Apply ({count})", { count: tpl.layers.length })}
              </button>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}
