/**
 * 브러시 스튜디오 "도장 간격과 테이퍼"의 시작·끝 테이퍼 길이와 길이 연동, 펜 뗀 뒤 꼬리.
 *
 * Procreate 핸드북 Brush Studio › Taper 의 Link Tip Sizes(켜면 두 슬라이더 중 하나를 움직일 때 다른 쪽도 같은 값으로 맞춘다)를
 * 옮겼다. 켜는 순간 값을 바꾸지 않고, 켠 뒤 슬라이더를 움직일 때 두 길이를 같은 값으로 둔다. 연동은 편집 화면의 상태라 브러시
 * 설정에 저장하지 않는다(여기서 정함). 펜 뗀 뒤 꼬리(studio-brush-lift-tail)는 테이퍼 길이와 따로 저장하고 연동하지 않는다.
 */
import { useState } from "react";

import { updateStudioBrushDynamicsLiftTail, updateStudioBrushDynamicsTaper } from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_TAPER_I18N_KO } from "./studio-brush-taper-i18n";
import { RangeRow, ToggleRow } from "./StudioBrushSettingRows";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";

import { useT } from "@/shared/lib/i18n";

/** 시작·끝 테이퍼 길이 슬라이더 한 쌍과 길이 연동 토글, 펜 뗀 뒤 꼬리 슬라이더. */
export function StudioBrushTaperLengthControls({
  settings,
  onSettingsChange,
}: {
  settings: NormalizedStudioBrushDynamicsSettings;
  onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
}) {
  const t = useT();
  const copy = STUDIO_BRUSH_TAPER_I18N_KO;
  const [linked, setLinked] = useState(false);
  const liftTail = settings.liftTail ?? 0;
  const change = (key: "startLength" | "endLength", value: number) => onSettingsChange(
    updateStudioBrushDynamicsTaper(
      settings,
      linked ? { startLength: value, endLength: value } : key === "startLength" ? { startLength: value } : { endLength: value },
    ),
  );
  return (
    <>
      <ToggleRow
        label={t("studio.brushTaper.linkLengths", copy["studio.brushTaper.linkLengths"])}
        description={t("studio.brushTaper.linkLengthsHint", copy["studio.brushTaper.linkLengthsHint"])}
        checked={linked}
        onChange={setLinked}
      />
      <RangeRow
        label="시작 테이퍼 길이"
        value={settings.taper.startLength}
        min={0}
        max={0.45}
        step={0.01}
        display={`${Math.round(settings.taper.startLength * 100)}%`}
        hint="획 전체 길이 대비 시작 구간"
        onChange={(startLength) => change("startLength", startLength)}
      />
      <RangeRow
        label="끝 테이퍼 길이"
        value={settings.taper.endLength}
        min={0}
        max={0.45}
        step={0.01}
        display={`${Math.round(settings.taper.endLength * 100)}%`}
        hint="획 전체 길이 대비 끝 구간"
        onChange={(endLength) => change("endLength", endLength)}
      />
      <RangeRow
        label={t("studio.brushTaper.liftTail", copy["studio.brushTaper.liftTail"])}
        value={liftTail}
        min={0}
        max={1}
        step={0.01}
        display={liftTail > 0
          ? `${Math.round(liftTail * 100)}%`
          : t("studio.brushTaper.liftTailOff", copy["studio.brushTaper.liftTailOff"])}
        hint={t("studio.brushTaper.liftTailHint", copy["studio.brushTaper.liftTailHint"])}
        onChange={(value) => onSettingsChange(updateStudioBrushDynamicsLiftTail(settings, value))}
      />
    </>
  );
}
