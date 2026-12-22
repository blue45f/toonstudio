import { Upload } from "lucide-react";

import Link from "@/shared/navigation/router-link";

import {
  STUDIO_LIFT3D_LIMITS,
  STUDIO_LIFT3D_SUBJECTS,
  type StudioLift3dGeometryMode,
  type StudioLift3dSubject,
  type StudioLift3dWarning,
} from "./studio-lift3d-contract";
import {
  STUDIO_LIFT3D_ACCEPTED_MIME_TYPES,
  type StudioLift3dDecodedFile,
} from "./studio-lift3d-image-decode";
import type {
  StudioLift3dLibraryRights,
  StudioLift3dRightsDeclaration,
} from "./studio-lift3d-library-handoff";
import { STUDIO_LIFT3D_PRESETS, type StudioLift3dExport } from "./studio-lift3d-pipeline";
import {
  STUDIO_LIFT3D_SAMPLE_PRESETS,
  type StudioLift3dSamplePreset,
} from "./studio-lift3d-sample-presets";
import {
  CARD_CLASS,
  FIELD_LABEL_CLASS,
  LIBRARY_RIGHTS_OPTIONS,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
  SliderField,
  WarningList,
} from "./StudioLift3dUi";
import {
  Lift3dCrossSectionGauge,
  Lift3dSubjectGeometryGlyph,
} from "./StudioLift3dVisualDiagrams";

export interface StudioLift3dControlsSidebarProps {
  readonly subjectGroupName: string;
  readonly subject: StudioLift3dSubject;
  readonly geometryMode: StudioLift3dGeometryMode;
  readonly decoded: StudioLift3dDecodedFile | null;
  readonly decodeError: string | null;
  readonly resolution: number;
  readonly depthScale: number;
  readonly smoothing: number;
  readonly unlit: boolean;
  readonly invertRelief: boolean;
  readonly frontRatio: number;
  readonly layerBands: number;
  readonly busy: boolean;
  readonly librarySaving: boolean;
  readonly libraryRights: StudioLift3dLibraryRights;
  readonly rightsDeclaration: StudioLift3dRightsDeclaration;
  readonly libraryNotice: string | null;
  readonly result: StudioLift3dExport | null;
  readonly warnings: readonly StudioLift3dWarning[];
  readonly liftError: string | null;
  readonly onPickFile: (file: File | null | undefined) => Promise<void>;
  readonly onPickSample: (sample: StudioLift3dSamplePreset) => void;
  readonly onSelectSubject: (next: StudioLift3dSubject) => void;
  readonly onResolutionChange: (value: number) => void;
  readonly onDepthScaleChange: (value: number) => void;
  readonly onSmoothingChange: (value: number) => void;
  readonly onFrontRatioChange: (value: number) => void;
  readonly onLayerBandsChange: (value: number) => void;
  readonly onInvertReliefChange: (value: boolean) => void;
  readonly onUnlitChange: (value: boolean) => void;
  readonly onLibraryRightsChange: (value: StudioLift3dLibraryRights) => void;
  readonly onCommercialUseChange: (value: boolean) => void;
  readonly onSaveToLibrary: () => Promise<void>;
  readonly onDownload: () => void;
}

/**
 * Lift3D 4단계 작업 사이드바(1. 원화 선택 · 2. 피사체 · 3. 다듬기 · 4. 내보내기) 순수 UI 슬라이스.
 */
export function StudioLift3dControlsSidebar({
  subjectGroupName,
  subject,
  geometryMode,
  decoded,
  decodeError,
  resolution,
  depthScale,
  smoothing,
  unlit,
  invertRelief,
  frontRatio,
  layerBands,
  busy,
  librarySaving,
  libraryRights,
  rightsDeclaration,
  libraryNotice,
  result,
  warnings,
  liftError,
  onPickFile,
  onPickSample,
  onSelectSubject,
  onResolutionChange,
  onDepthScaleChange,
  onSmoothingChange,
  onFrontRatioChange,
  onLayerBandsChange,
  onInvertReliefChange,
  onUnlitChange,
  onLibraryRightsChange,
  onCommercialUseChange,
  onSaveToLibrary,
  onDownload,
}: StudioLift3dControlsSidebarProps) {
  return (
    <div className="space-y-4">
      <div className={CARD_CLASS}>
        <h2 className="text-sm font-semibold">1. 원화 선택</h2>
        <label className="mt-3 flex min-h-14 w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg bg-[var(--spectrum-pigment-3d-soft)] px-4 py-3.5 text-center ring-1 ring-inset ring-[var(--spectrum-pigment-3d-border)] transition-[background-color,transform] duration-150 hover:bg-raised active:scale-[0.99] motion-reduce:transition-none motion-reduce:transform-none has-[input:focus-visible]:outline has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-accent">
          <input
            type="file"
            aria-label="변환할 이미지 파일"
            accept={STUDIO_LIFT3D_ACCEPTED_MIME_TYPES.join(",")}
            onChange={(event) => {
              void onPickFile(event.target.files?.[0]);
              event.target.value = "";
            }}
            className="sr-only"
          />
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-fg [word-break:keep-all]">
            <Upload className="size-4 shrink-0 text-pigment-3d" aria-hidden="true" />
            <span>원화 이미지 선택 · PNG · JPEG · WebP</span>
          </span>
          <span className="text-xs text-fg-2 [word-break:keep-all]">
            {decoded !== null
              ? "다른 원화 파일을 골라 바로 바꿀 수 있어요"
              : "기기 안에서만 변환해요 · 배경을 지운 PNG 권장"}
          </span>
        </label>

        <div className="mt-3 space-y-1.5 border-t border-line/60 pt-3">
          <p className="text-xs font-semibold text-fg-2">파일 없이 내장 샘플로 바로 체험하기</p>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="내장 샘플 원화">
            {STUDIO_LIFT3D_SAMPLE_PRESETS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                disabled={busy || librarySaving}
                data-testid={`lift3d-sample-${sample.subject}`}
                title={sample.hintKo}
                onClick={() => onPickSample(sample)}
                className="min-h-11 rounded-lg bg-raised/65 px-2 py-1.5 text-xs font-semibold text-fg-2 transition-[background-color,color,transform] duration-150 hover:bg-raised hover:text-fg enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45 [word-break:keep-all]"
              >
                {sample.labelKo}
              </button>
            ))}
          </div>
        </div>
        {decoded !== null ? (
          <p className="mt-2 font-mono text-xs text-fg-3">
            {decoded.fileName} · {decoded.naturalWidth}×{decoded.naturalHeight}px
          </p>
        ) : null}
        {decodeError !== null ? (
          <p role="alert" className="mt-2 text-xs leading-relaxed text-danger">{decodeError}</p>
        ) : null}
      </div>

      <div className={CARD_CLASS}>
        <h2 className="text-sm font-semibold">2. 무엇을 만들까요</h2>
        <fieldset className="mt-3 grid gap-2">
          <legend className="sr-only">피사체 종류</legend>
          {STUDIO_LIFT3D_SUBJECTS.map((candidate) => {
            const option = STUDIO_LIFT3D_PRESETS[candidate];
            return (
              <label
                key={candidate}
                className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-lg bg-raised/65 px-3 py-2 transition-[background-color,box-shadow] duration-150 hover:bg-raised has-[input:checked]:bg-[var(--spectrum-pigment-3d-soft)] has-[input:checked]:ring-1 has-[input:checked]:ring-inset has-[input:checked]:ring-[var(--spectrum-pigment-3d-border)] has-[input:focus-visible]:outline has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-accent"
              >
                <input
                  type="radio"
                  name={`${subjectGroupName}-subject`}
                  value={candidate}
                  checked={candidate === subject}
                  onChange={() => onSelectSubject(candidate)}
                  className="sr-only"
                />
                <span className="text-sm font-semibold text-fg [word-break:keep-all]">{option.label}</span>
                <Lift3dSubjectGeometryGlyph subject={candidate} />
              </label>
            );
          })}
        </fieldset>
      </div>

      <div className={CARD_CLASS}>
        <h2 className="text-sm font-semibold">3. 다듬기</h2>
        <div className="mt-3 space-y-3.5">
          <Lift3dCrossSectionGauge
            mode={geometryMode}
            depthScale={depthScale}
            frontRatio={frontRatio}
            layerBands={layerBands}
            invertRelief={invertRelief}
          />
          <SliderField
            label="해상도"
            value={resolution}
            min={STUDIO_LIFT3D_LIMITS.minResolution}
            max={STUDIO_LIFT3D_LIMITS.maxResolution}
            step={8}
            display={`${resolution}px`}
            onChange={onResolutionChange}
          />
          <SliderField
            label={geometryMode === "relief" ? "돌출 깊이" : "두께"}
            value={depthScale}
            min={0.02}
            max={1}
            step={0.02}
            display={`${Math.round(depthScale * 100)}%`}
            onChange={onDepthScaleChange}
          />
          <SliderField
            label="매끄럽게"
            value={smoothing}
            min={0}
            max={12}
            step={1}
            display={`${smoothing}회`}
            onChange={onSmoothingChange}
          />
          {geometryMode === "inflate" ? (
            <SliderField
              label="앞쪽 두께 비율"
              value={frontRatio}
              min={0.2}
              max={0.8}
              step={0.02}
              display={`앞 ${Math.round(frontRatio * 100)}%`}
              onChange={onFrontRatioChange}
            />
          ) : (
            <SliderField
              label="시차 레이어"
              value={layerBands}
              min={1}
              max={12}
              step={1}
              display={layerBands < 2 ? "연속 부조" : `${layerBands}층`}
              onChange={onLayerBandsChange}
            />
          )}
          {geometryMode === "relief" ? (
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-semibold text-fg-2">
              <input
                type="checkbox"
                checked={invertRelief}
                onChange={(event) => onInvertReliefChange(event.target.checked)}
                className="size-5 accent-[var(--spectrum-pigment-3d)]"
              />
              어두운 면을 앞으로 (역광 배경)
            </label>
          ) : null}
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-semibold text-fg-2">
            <input
              type="checkbox"
              checked={unlit}
              onChange={(event) => onUnlitChange(event.target.checked)}
              className="size-5 accent-[var(--spectrum-pigment-3d)]"
            />
            조명 없이 원화 그대로 (unlit)
          </label>
        </div>
      </div>

      <div className={CARD_CLASS}>
        <h2 className="text-sm font-semibold">4. 내보내기</h2>
        <label className="mt-3 block space-y-1.5">
          <span className={FIELD_LABEL_CLASS}>
            <span>이용 권리</span>
          </span>
          <select
            value={libraryRights}
            disabled={librarySaving}
            onChange={(event) => onLibraryRightsChange(event.target.value as StudioLift3dLibraryRights)}
            className="min-h-11 w-full rounded-lg border border-line bg-raised px-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
          >
            {LIBRARY_RIGHTS_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-semibold text-fg-2">
          <input
            type="checkbox"
            checked={rightsDeclaration.commercialUse}
            disabled={librarySaving || libraryRights === "unknown"}
            onChange={(event) => onCommercialUseChange(event.target.checked)}
            className="size-5 accent-[var(--spectrum-pigment-3d)] disabled:opacity-40"
          />
          상업적 이용 가능
          {libraryRights === "unknown" ? (
            <span className="font-normal text-fg-3">(확인 전에는 선언할 수 없어요)</span>
          ) : null}
        </label>
        <button
          type="button"
          onClick={() => void onSaveToLibrary()}
          disabled={result === null || busy || librarySaving}
          className={`${PRIMARY_BUTTON_CLASS} mt-3 w-full`}
        >
          {librarySaving ? "등록하는 중..." : "배경 3D 모델로 등록"}
        </button>

        <div className="mt-2 space-y-2">
          {libraryNotice !== null ? <p role="status" className="text-xs leading-relaxed text-fg-2">{libraryNotice}</p> : null}
          {libraryNotice?.includes("등록했어요") ? (
            <Link href="/studio/bg3d" data-testid="studio-lift3d-open-bg3d" className={`${SECONDARY_BUTTON_CLASS} w-full`}>배경 3D에서 바로 열기</Link>
          ) : null}
        </div>
        <button type="button" onClick={onDownload} disabled={result === null || busy} className={`${SECONDARY_BUTTON_CLASS} mt-3 w-full`}>
          GLB 파일로 저장
        </button>
        {liftError !== null ? <p role="alert" className="mt-3 text-xs leading-relaxed text-danger">{liftError}</p> : null}
        <div className="mt-3"><WarningList warnings={warnings} /></div>
      </div>
    </div>
  );
}
