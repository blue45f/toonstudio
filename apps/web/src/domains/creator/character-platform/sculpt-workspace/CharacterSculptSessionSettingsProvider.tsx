import { useCallback, useEffect, useMemo, useState } from "react";

import { DEFAULT_CHARACTER_OUTPUT_FRAMING } from "./character-sculpt-framing";
import { DEFAULT_TOON_MATERIAL_SETTINGS } from "./character-toon-material-uniforms";
import {
  CharacterHairChoicesContext,
  CharacterShaperSettingsContext,
  useHairChoiceState,
  DEFAULT_CHARACTER_SHAPER_GAZE_OFFSET,
} from "./character-sculpt-session-settings";
import { isCharacterShaperTypingTarget, pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";

import type { CharacterExportEdge } from "./character-sculpt-export";
import type { ToonMaterialSettings } from "./character-toon-material-uniforms";
import type {
  CharacterShaperGazeMode,
  CharacterShaperGazeOffset,
  CharacterShaperPsdOptions,
} from "./character-sculpt-session-settings";
import type { CameraControlStyle } from "./character-viewport-input-guide";
import type { Dispatch, ReactNode, SetStateAction } from "react";

/** 동일 작업실의 HUD·품질 검수·실제 출력이 한 세션 설정을 읽는다. */
export function CharacterShaperSessionSettingsProvider({
  children, modelId = null, gazeAvailable = false, locked = false, primaryMouseOrbit = true,
  initialMaterial = DEFAULT_TOON_MATERIAL_SETTINGS,
}: {
  readonly children: ReactNode;
  readonly initialMaterial?: ToonMaterialSettings;
  readonly modelId?: string | null;
  readonly gazeAvailable?: boolean;
  readonly locked?: boolean;
  readonly primaryMouseOrbit?: boolean;
}) {
  const hairChoices = useHairChoiceState(modelId);
  const [psdOptions, setPsdOptions] = useState<CharacterShaperPsdOptions>({ createHairLayer: true });
  const [exportEdge, setExportEdge] = useState<CharacterExportEdge>(2048);
  const [framing, setFraming] = useState(DEFAULT_CHARACTER_OUTPUT_FRAMING);
  const [cameraStyle, setCameraStyle] = useState<CameraControlStyle>("unity");
  const [gazeMode, setGazeMode] = useState<CharacterShaperGazeMode>("cam");
  const [gazeOffset, setGazeOffset] = useState<CharacterShaperGazeOffset>(DEFAULT_CHARACTER_SHAPER_GAZE_OFFSET);
  // 같은 모델을 쓰는 다른 컷도 처음부터 저장된 재질로 그린다. 뷰포트와 카메라는 다시 만들지 않는다.
  const [material, setMaterial] = useState({ source: initialMaterial, value: initialMaterial });
  if (material.source !== initialMaterial) setMaterial({ source: initialMaterial, value: initialMaterial });
  const shaperMaterial = material.value;
  const setShaperMaterial = useCallback<Dispatch<SetStateAction<ToonMaterialSettings>>>(next => {
    setMaterial(current => {
      if (current.source !== initialMaterial) return current;
      const value = typeof next === "function" ? next(current.value) : next;
      return value === current.value ? current : { ...current, value };
    });
  }, [initialMaterial]);
  const [lensKeepSubjectSize, setLensKeepSubjectSize] = useState(true);
  const value = useMemo(
    () => ({
      psdOptions,
      setPsdOptions,
      exportEdge,
      setExportEdge,
      framing,
      setFraming,
      cameraStyle,
      primaryMouseOrbit: primaryMouseOrbit && !locked,
      setCameraStyle,
      gazeMode,
      setGazeMode,
      gazeOffset,
      setGazeOffset,
      shaperMaterial,
      setShaperMaterial,
      lensKeepSubjectSize,
      setLensKeepSubjectSize,
    }),
    [psdOptions, exportEdge, framing, cameraStyle, primaryMouseOrbit, locked, gazeMode, gazeOffset,
      shaperMaterial, setShaperMaterial, lensKeepSubjectSize],
  );
  useEffect(() => {
    if (locked || !gazeAvailable) return;
    return pushCharacterShaperKeyLayer((event) => {
      if (event.key !== "F10" || event.isComposing || event.repeat || isCharacterShaperTypingTarget(event.target)) return false;
      event.preventDefault();
      event.stopImmediatePropagation();
      setGazeMode((mode) => mode === "cam" ? "fix" : "cam");
      return true;
    }, window);
  }, [gazeAvailable, locked]);
  return (
    <CharacterShaperSettingsContext.Provider value={value}>
      <CharacterHairChoicesContext.Provider value={hairChoices}>{children}</CharacterHairChoicesContext.Provider>
    </CharacterShaperSettingsContext.Provider>
  );
}
