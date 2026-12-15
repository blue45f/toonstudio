import { useEffect, useId, useMemo, useRef } from "react";

import { StudioColorField } from "../color/StudioColorField";
import { isEffectivelyLocked } from "../layer/layers";
import {
  applyStudioMultiTextFill,
  applyStudioMultiTextFontSize,
  clampStudioMultiTextFontSize,
  resolveStudioMultiTextStyle,
  STUDIO_MULTI_TEXT_FONT_MAX,
  STUDIO_MULTI_TEXT_FONT_MIN,
} from "./studio-multi-text-style";
import "./studio-multi-text-style-i18n";

import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { useT } from "@/shared/lib/i18n";

export function StudioMultiTextStyleControls({
  model,
  documentColors,
}: {
  model: StudioInspectorAsideModel;
  documentColors: readonly string[];
}) {
  const t = useT();
  const latestModel = useRef(model);
  latestModel.current = model;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const { elements, groups, marqueeIds } = model;
  const targetOptions = useMemo(
    () => ({ isLocked: (element: El) => isEffectivelyLocked(element, groups) }),
    [groups],
  );
  const textStyle = useMemo(
    () => resolveStudioMultiTextStyle(elements, marqueeIds, targetOptions),
    [elements, marqueeIds, targetOptions],
  );
  const selectionKey = JSON.stringify([...marqueeIds].sort());
  const textFontId = useId();
  const currentEditableModel = (): StudioInspectorAsideModel | null => {
    const current = latestModel.current;
    if (!mounted.current || current.inspectorInteractionPolicy.selection.disabled) return null;
    if (JSON.stringify([...current.marqueeIds].sort()) !== selectionKey) return null;
    return current;
  };
  const applyTextFill = (color: string, preview: boolean): boolean => {
    const current = currentEditableModel();
    if (!current) return false;
    const next = applyStudioMultiTextFill(current.elements, current.marqueeIds, color, {
      isLocked: (element) => isEffectivelyLocked(element, current.groups),
    });
    if (next.every((element, index) => element === current.elements[index])) return false;
    if (preview && current.commitCoalesced) {
      current.commitCoalesced(next, `color:multi:${selectionKey}:text`);
    } else {
      return current.commit(next);
    }
    return true;
  };
  const applyTextFont = (fontSize: number): void => {
    const current = currentEditableModel();
    if (!current) return;
    const next = applyStudioMultiTextFontSize(current.elements, current.marqueeIds, fontSize, {
      isLocked: (element) => isEffectivelyLocked(element, current.groups),
    });
    if (next.every((element, index) => element === current.elements[index])) return;
    if (current.commitCoalesced) current.commitCoalesced(next, `size:multi:${selectionKey}:text`);
    else current.commit(next);
  };
  const lockedNote = textStyle.lockedCount > 0 ? (
    <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]" data-testid="studio-multi-text-locked-note">
      {t("studio.multiTextStyle.locked", { count: textStyle.lockedCount }, "잠긴 글 {count}개는 바뀌지 않아요. 잠금을 풀면 함께 바꿀 수 있어요.")}
    </p>
  ) : null;

  if (textStyle.targets.length === 0 || !textStyle.fill || textStyle.fontSize === null) return lockedNote;
  return (
    <div className="mb-3 space-y-2 rounded-xl border border-line/55 bg-card/55 p-2.5" data-testid="studio-multi-selection-text-style">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg-2">{t("studio.multiTextStyle.heading", "공통 글자")}</p>
        <span className="text-xs tabular-nums text-fg-2">{t("studio.multiTextStyle.count", { count: textStyle.targets.length }, "{count}개 글")}</span>
      </div>
      <StudioColorField
        label={t("studio.multiTextStyle.color", "글자 색")}
        value={textStyle.fill}
        purpose="fill"
        recentColors={model.recentColors}
        documentColors={documentColors}
        mixed={textStyle.fillMixed}
        className="[&_button]:min-h-11 [&_button]:min-w-11"
        onChange={(color) => { if (color) applyTextFill(color, false); }}
        onPreview={(color) => { if (color) applyTextFill(color, true); }}
        onUseColor={model.rememberColor}
        onLoadRecentColors={model.ensureRecentColorsLoaded}
        onInteractionEnd={model.finishPatchElCoalescing}
        onRequestCanvasEyedropper={model.requestInspectorColorSample
          ? () => model.requestInspectorColorSample?.((color) => {
              if (applyTextFill(color, false)) latestModel.current.rememberColor(color);
            })
          : undefined}
      />
      <div className="flex min-h-11 items-center justify-between gap-2">
        <label htmlFor={textFontId} className="text-xs font-semibold text-fg-2">{t("studio.multiTextStyle.size", "글자 크기")}</label>
        <span className="flex min-w-0 items-center gap-2">
          <input
            id={textFontId}
            type="range"
            min={STUDIO_MULTI_TEXT_FONT_MIN}
            max={STUDIO_MULTI_TEXT_FONT_MAX}
            step={1}
            value={clampStudioMultiTextFontSize(textStyle.fontSize)}
            aria-valuetext={textStyle.fontSizeMixed
              ? t("studio.multiTextStyle.mixedSize", "서로 다른 크기")
              : t("studio.multiTextStyle.pixels", { size: textStyle.fontSize }, "{size}픽셀")}
            onChange={(event) => applyTextFont(Number(event.target.value))}
            onPointerUp={model.finishPatchElCoalescing}
            onPointerCancel={model.finishPatchElCoalescing}
            onKeyUp={model.finishPatchElCoalescing}
            onBlur={model.finishPatchElCoalescing}
            className="min-h-11 w-24 cursor-pointer accent-accent sm:w-28"
          />
          <output htmlFor={textFontId} className="w-14 text-right text-xs tabular-nums text-fg-2">
            {textStyle.fontSizeMixed ? t("studio.multiTextStyle.mixed", "섞임") : `${textStyle.fontSize}px`}
          </output>
        </span>
      </div>
      <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {t("studio.multiTextStyle.baseStyle", "기본 글자 서식을 함께 바꿔요. 부분 글자 서식은 유지돼요. 크기는 12–96px로 조절해요.")}
      </p>
      {lockedNote}
    </div>
  );
}
