import { Box } from "lucide-react";
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { downloadBlob } from "../export/studio-export";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";

import {
  STUDIO_LIFT3D_LIMITS,
  STUDIO_LIFT3D_SUBJECTS,
  type StudioLift3dSubject,
  type StudioLift3dWarning,
} from "./studio-lift3d-contract";
import {
  StudioLift3dDecodeError,
  decodeStudioLift3dFile,
  type StudioLift3dDecodedFile,
} from "./studio-lift3d-image-decode";
import {
  STUDIO_LIFT3D_PRESETS,
  liftStudioImageTo3dGlb,
  type StudioLift3dExport,
} from "./studio-lift3d-pipeline";
import {
  paintStudioLift3dDepthPreview,
  paintStudioLift3dMaskPreview,
} from "./studio-lift3d-preview-raster";
import {
  STUDIO_LIFT3D_HANDOFF_QUERY_KEY,
  consumeStudioLift3dImageHandoff,
} from "./studio-lift3d-image-handoff";
import {
  loadStudioLift3dSampleDecodedFile,
  type StudioLift3dSamplePreset,
} from "./studio-lift3d-sample-presets";

import type {
  StudioLift3dLibraryRights,
  StudioLift3dRightsDeclaration,
} from "./studio-lift3d-library-handoff";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Studio3dModeSwitcher } from "../studio-shell/StudioSpecialistSuiteBar";

import { Lift3dMaquetteHeroStrip } from "./Lift3dMaquetteHeroStrip";
import { StudioLift3dControlsSidebar } from "./StudioLift3dControlsSidebar";
import {
  PREVIEW_TABS,
  PREVIEW_TAB_LABELS,
  RasterPreview,
  SECONDARY_BUTTON_CLASS,
  rightsLabel,
  type StudioLift3dPreviewTab,
} from "./StudioLift3dUi";

const StudioLift3dPreview = lazyRetry(
  () => import("./StudioLift3dPreview").then((module) => ({
    default: module.StudioLift3dPreview,
  })),
  "StudioLift3dPreview",
);

export interface StudioLift3dPageProps {
  /** 주소의 `?subject=` 프리셋. 알 수 없는 값은 라우터가 이미 떨어뜨린다. */
  readonly initialSubject?: string | null;
}

/**
 * 2D 원화를 3D 모델로 들어올리는 작업대.
 *
 * 편집 문서와 독립된 도구 화면이다. 변환은 전부 이 기기 안에서 끝나고(업로드도, 외부 추론
 * 서비스 호출도 없다), 결과는 이 앱 자신의 모델 가져오기 게이트를 통과하는 GLB 로 나간다 —
 * 그래서 바로 배경 3D 씬에 가져다 쓸 수 있다.
 */
export function StudioLift3dPage({ initialSubject = null }: StudioLift3dPageProps) {
  const bt = useBilingual("StudioLift3dPage");
  useDocumentTitle("2D를 3D로 변환 · Studio");
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const subjectGroupName = useId();
  const consumedHandoffTokenRef = useRef<string | null>(null);

  const [subject, setSubject] = useState<StudioLift3dSubject>(
    (STUDIO_LIFT3D_SUBJECTS as readonly string[]).includes(initialSubject ?? "")
      ? initialSubject as StudioLift3dSubject
      : "character",
  );
  const preset = STUDIO_LIFT3D_PRESETS[subject];

  const [decoded, setDecoded] = useState<StudioLift3dDecodedFile | null>(null);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [resolution, setResolution] = useState(preset.resolution);
  const [depthScale, setDepthScale] = useState(preset.depthScale);
  const [smoothing, setSmoothing] = useState(preset.smoothing);
  const [unlit, setUnlit] = useState(true);
  const [invertRelief, setInvertRelief] = useState(false);
  const [frontRatio, setFrontRatio] = useState(preset.frontRatio);
  const [layerBands, setLayerBands] = useState(1);
  const [busy, setBusy] = useState(false);
  const [librarySaving, setLibrarySaving] = useState(false);
  const [fromHandoff, setFromHandoff] = useState(false);
  const [libraryRights, setLibraryRights] = useState<StudioLift3dLibraryRights>("unknown");
  const [commercialUse, setCommercialUse] = useState(false);
  const [libraryNotice, setLibraryNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<StudioLift3dPreviewTab>("source");
  const [result, setResult] = useState<StudioLift3dExport | null>(null);
  const [warnings, setWarnings] = useState<readonly StudioLift3dWarning[]>([]);
  const [liftError, setLiftError] = useState<string | null>(null);

  // 미리보기 URL 은 텍스처 한도와 무관하게 원본 바이트에서 만든다. 16MB 를 넘어 GLB 에
  // 싣지 못하는 그림이라도 화면에서는 그대로 보여줘야 한다.
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  useEffect(() => {
    if (decoded === null) {
      setSourceUrl(null);
      return;
    }
    const url = URL.createObjectURL(
      new Blob([decoded.bytes as BlobPart], { type: decoded.mimeType }),
    );
    setSourceUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [decoded]);

  /** 프리셋을 바꾸면 손대지 않은 수치는 그 프리셋의 기본값으로 되돌린다. */
  const selectSubject = useCallback((next: StudioLift3dSubject) => {
    const nextPreset = STUDIO_LIFT3D_PRESETS[next];
    setSubject(next);
    setResolution(nextPreset.resolution);
    setDepthScale(nextPreset.depthScale);
    setSmoothing(nextPreset.smoothing);
    setFrontRatio(nextPreset.frontRatio);
    setLayerBands(1);
    setLibraryNotice(null);
  }, []);

  // 원화마다 번호를 매겨 늦게 끝난 디코딩과 등록 결과를 현재 원화와 구분한다.
  const sourceRevisionRef = useRef(0);

  // 원화가 바뀌는 즉시 이전 변환 결과와 권리 선언을 함께 폐기한다.
  const beginSource = useCallback((handoff: boolean) => {
    sourceRevisionRef.current += 1;
    setFromHandoff(handoff);
    setDecoded(null);
    setResult(null);
    setLibraryRights("unknown");
    setCommercialUse(false);
    setLibraryNotice(null);
    setDecodeError(null);
    setLiftError(null);
    setBusy(true);
    return sourceRevisionRef.current;
  }, []);

  const onPickFile = useCallback(async (file: File | null | undefined, handoff = false) => {
    if (!file) return;
    const revision = beginSource(handoff);
    const superseded = (): boolean => sourceRevisionRef.current !== revision;
    try {
      const next = await decodeStudioLift3dFile(file);
      if (superseded()) return;
      setDecoded(next);
      setTab("source");
    } catch (error) {
      if (superseded()) return;
      setDecoded(null);
      setResult(null);
      setDecodeError(error instanceof StudioLift3dDecodeError ? error.message : frozenStatus5Text("studio.frozenStatus5.lift.decodeFailed", "이미지를 여는 중 문제가 생겼어요. 다른 파일로 다시 시도해 주세요."));
    } finally {
      // 뒤늦게 끝난 호출이 아직 도는 최신 디코딩의 "변환 중" 을 풀어 버리면 안 된다.
      if (!superseded()) setBusy(false);
    }
  }, [beginSource]);

  const onPickSample = useCallback(
    (sample: StudioLift3dSamplePreset) => {
      const revision = beginSource(false);
      selectSubject(sample.subject);
      void loadStudioLift3dSampleDecodedFile(sample.id)
        .then((next) => {
          if (sourceRevisionRef.current !== revision) return;
          setDecoded(next);
          setTab("model");
        })
        .catch((error: unknown) => {
          if (sourceRevisionRef.current !== revision) return;
          setDecoded(null);
          setResult(null);
          setDecodeError(error instanceof Error && error.message.trim()
            ? error.message
            : "예시 이미지를 불러오지 못했어요. 다시 시도하거나 직접 파일을 선택해 주세요.");
          setBusy(false);
        });
    },
    [beginSource, selectSubject],
  );

  // 역자산화 저장 바 등 다른 화면에서 넘어온 liftHandoff 토큰을 단 한 번 소비하고 주소를 정리한다.
  useEffect(() => {
    const token = searchParams.get(STUDIO_LIFT3D_HANDOFF_QUERY_KEY);
    if (!token || consumedHandoffTokenRef.current === token) return;
    consumedHandoffTokenRef.current = token;
    const handoff = consumeStudioLift3dImageHandoff(token);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete(STUDIO_LIFT3D_HANDOFF_QUERY_KEY);
    setSearchParams(nextParams, { replace: true });
    if (!handoff) return;
    if (handoff.subject && (STUDIO_LIFT3D_SUBJECTS as readonly string[]).includes(handoff.subject)) {
      selectSubject(handoff.subject);
    }
    // 원고를 활용해도 된다는 확인은 소유권이나 원본 파일의 저장 허가를 의미하지 않는다.
    void onPickFile(handoff.file, true);
  }, [onPickFile, searchParams, selectSubject, setSearchParams]);

  // 설정이 바뀔 때마다 변환을 다시 돌린다. 한 프레임 미뤄 두면 슬라이더를 끄는 동안의
  // 중간 값들이 자연스럽게 합쳐지고, 무거운 계산이 입력 반응을 막지 않는다.
  /**
   * 화면의 입력이 가리키는 결과의 지문. 슬라이더를 움직이면 **그 순간** 새 객체가 된다.
   *
   * `result` 만으로는 최신 여부를 알 수 없다. 변환은 32ms 디바운스 뒤에야 돌고, 그 창이
   * 열려 있는 동안 `result` 는 아직 이전 값이다. 슬라이더를 계속 잡고 있으면 창이 무한정
   * 늘어나므로, 등록 완료가 그 사이에 떨어지면 "지금 보이는 모델을 등록했다" 고 잘못 알린다.
   */
  const conversionRevision = useMemo(
    () => ({
      decoded,
      key: JSON.stringify([
        subject, resolution, depthScale, smoothing, invertRelief, unlit, frontRatio, layerBands,
      ]),
    }),
    [decoded, subject, resolution, depthScale, smoothing, invertRelief, unlit, frontRatio, layerBands],
  );
  const latestRevisionRef = useRef(conversionRevision);
  latestRevisionRef.current = conversionRevision;
  /** 지금 화면에 있는 `result` 를 만든 지문. 결과가 없으면 null. */
  const resultRevisionRef = useRef<typeof conversionRevision | null>(null);

  useEffect(() => {
    if (decoded === null) {
      setResult(null);
      setWarnings([]);
      resultRevisionRef.current = null;
      return;
    }
    setBusy(true);
    setLibraryNotice(null);
    const handle = globalThis.setTimeout(() => {
      // 타이머 콜백의 예외는 React 에러 경계가 잡지 못한다. 감싸지 않으면 busy 가 영원히
      // true 로 남아 저장 버튼이 잠기고, 화면에는 이전 결과와 지표가 그대로 남는다.
      try {
        const lifted = liftStudioImageTo3dGlb(
          decoded.source,
          {
            subject,
            resolution,
            depthScale,
            smoothing,
            invertRelief,
            frontRatio,
            layerBands,
          },
          {
            name: decoded.fileName.length > 0 ? decoded.fileName : "lift3d",
            // Oversized original bytes already exist for preview. Let the encoder report its
            // omission and discard them before allocating any GLB texture payload.
            texture: decoded.texture ?? (decoded.bytes.byteLength > STUDIO_LIFT3D_LIMITS.maxTextureBytes
              ? { mimeType: decoded.mimeType, bytes: decoded.bytes } : null),
            unlit,
          },
        );
        if (lifted.ok) {
          setResult(lifted.value);
          setWarnings(lifted.warnings);
          setLiftError(null);
          resultRevisionRef.current = conversionRevision;
        } else {
          setResult(null);
          setWarnings([]);
          setLiftError(lifted.detail);
          resultRevisionRef.current = null;
        }
      } catch (error) {
        setResult(null);
        setWarnings([]);
        resultRevisionRef.current = null;
        setLiftError(error instanceof Error
          ? frozenStatus5Text("studio.frozenStatus5.lift.convertFailedWithDetail", { detail: error.message }, "변환 중 문제가 생겼어요: {detail}")
          : frozenStatus5Text("studio.frozenStatus5.lift.convertFailedUnknown", "변환 중 알 수 없는 문제가 생겼어요. 해상도를 낮춰 다시 시도해 주세요."));
      } finally {
        setBusy(false);
      }
    }, 32);
    return () => {
      globalThis.clearTimeout(handle);
    };
  }, [
    conversionRevision,
    decoded, subject, resolution, depthScale, smoothing, invertRelief, unlit, frontRatio, layerBands,
  ]);

  // 내보내기가 이미 만들어 둔 버퍼를 그대로 쓴다. 여기서 다시 만들면 슬라이더를 한 칸 옮길
  // 때마다 삼각형화와 법선 계산을 두 번씩 하게 된다.
  const buffers = result?.buffers ?? null;
  const maskPixels = useMemo(
    () => (result === null ? null : paintStudioLift3dMaskPreview(result.lift.mask)),
    [result],
  );
  const depthPixels = useMemo(
    () => (result === null ? null : paintStudioLift3dDepthPreview(result.lift.mask, result.lift.depth)),
    [result],
  );

  const checkHandoffExport = fromHandoff && libraryRights === "unknown" && result !== null;
  const onDownload = useCallback(() => {
    if (result === null || busy || resultRevisionRef.current !== conversionRevision) return;
    if (checkHandoffExport && !window.confirm(bt(
      "이 원고를 담은 GLB 파일을 저장할 권한이 있나요?",
      "Do you have permission to save a GLB file containing this artwork?",
    ))) return;
    downloadBlob(
      new Blob([result.glb.bytes as BlobPart], { type: result.glb.mimeType }),
      result.glb.fileName,
    );
  }, [result, busy, conversionRevision, checkHandoffExport, bt]);

  // 등록은 비동기라, 그 사이에 사용자가 원화나 설정을 바꾸면 화면의 모델과 저장된 모델이
  // 달라진다. 클릭 시점의 결과를 기억해 두고, 완료 시점에 화면이 그대로인지 확인한다.
  const latestResultRef = useRef<StudioLift3dExport | null>(null);
  latestResultRef.current = result;
  // `unknown` 은 라이브러리가 상업 이용을 언제나 false 로 굳힌다. 화면에서도 같은 규칙을 써야
  // 체크 상태와 저장될 값이 갈라지지 않는다.
  const rightsDeclaration = useMemo<StudioLift3dRightsDeclaration>(
    () => ({
      status: libraryRights,
      commercialUse: libraryRights !== "unknown" && commercialUse,
    }),
    [libraryRights, commercialUse],
  );
  const onSaveToLibrary = useCallback(async () => {
    const target = result;
    const targetRights = rightsDeclaration;
    const targetRevision = resultRevisionRef.current;
    const targetSource = sourceRevisionRef.current;
    if (target === null || busy || librarySaving || targetRevision !== conversionRevision) return;
    setLibrarySaving(true);
    setLibraryNotice(null);
    try {
      // 모델 라이브러리는 OPFS·SQLite 까지 끌고 오는 큰 그래프다. 저장을 누르는 순간에만
      // 불러와, 변환만 하고 나가는 사용자가 그 비용을 내지 않게 한다.
      const { saveStudioLift3dToBg3dLibrary } = await import("./studio-lift3d-library-handoff");
      const saved = await saveStudioLift3dToBg3dLibrary(target.glb, targetRights);
      // 입력 지문까지 본다. `result` 만 비교하면 디바운스 창 안에서 이전 결과가 그대로
      // 남아 있어, 화면이 이미 다른 설정을 보여주는데도 "그대로" 로 읽힌다.
      // 새 원화를 고른 직후 React가 다음 화면을 그리기 전에도 원화 번호는 이미 달라진다.
      const staleModel = latestResultRef.current !== target
        || latestRevisionRef.current !== targetRevision
        || sourceRevisionRef.current !== targetSource;
      // 성공만 단서를 다는 것으로는 부족하다. 실패 사유도 **누른 시점의 모델** 이야기다 —
      // 예를 들어 옛 GLB 의 rights-conflict 가, 이미 등록될 수 있는 새 모델 옆에 그대로 붙어
      // 남는다. 성공·실패 모두 같은 단서를 단다.
      const prefix = staleModel ? `등록을 누른 시점의 모델(${rightsLabel(targetRights)}) — ` : "";
      setLibraryNotice(saved.ok
        ? staleModel
          // 모델이 달라졌으면 GLB 해시도 달라, 지금 설정으로 다시 등록하는 것이 실제로 통한다.
          // 권리 표기는 저장 중 잠겨 있으므로 이 문구가 통하지 않는 조합을 권할 일이 없다.
          ? frozenStatus5Text("studio.frozenStatus5.lift.libraryRegisteredStale", { prefix }, "{prefix}등록했어요. 지금 화면의 설정으로는 다시 등록해 주세요.")
          : frozenStatus5Text("studio.frozenStatus5.lift.libraryRegistered", "배경 3D 편집기의 모델 목록에 등록했어요.")
        : `${prefix}${saved.detail}`);
    } catch {
      setLibraryNotice(frozenStatus5Text("studio.frozenStatus5.lift.libraryOpenFailed", "3D 모델 라이브러리를 열 수 없어요. 대신 GLB 파일로 저장해 주세요."));
    } finally {
      setLibrarySaving(false);
    }
  }, [result, rightsDeclaration, busy, librarySaving, conversionRevision]);

  const metrics = result?.lift.metrics ?? null;
  // 텍스처가 빠진 채 내보내졌다면 미리보기도 무채색이어야 한다 — 파일과 화면이 달라지면
  // 사용자가 "저장하면 왜 밋밋하지"를 뒤늦게 발견한다.
  const previewTextureUrl = (result?.glb.metrics.textureByteLength ?? 0) > 0 ? sourceUrl : null;

  return (
    <section
      aria-labelledby="studio-lift3d-title"
      className="min-h-dvh bg-canvas px-3 py-3 text-fg sm:px-6 sm:py-8 lg:px-8"
    >
      <div className="mx-auto max-w-6xl">
        <Studio3dModeSwitcher activeMode="lift-3d" className="mb-2.5 rounded-xl border border-line sm:mb-4" />
        <header className="flex flex-wrap items-end justify-between gap-2.5 sm:gap-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-pigment-3d">
              <Box className="size-3.5 shrink-0" aria-hidden="true" />
              <span>3D 변환 작업대</span>
            </p>
            <h1 id="studio-lift3d-title" className="text-xl font-bold tracking-tight [text-wrap:balance] [word-break:keep-all] sm:mt-1 sm:text-3xl">
              2D를 3D로 변환
            </h1>
            <p className="mt-1 max-w-[54ch] text-xs text-fg-2 [word-break:keep-all] sm:text-sm">
              기기 안에서 원화를 GLB 입체 모델로 즉시 변환해요.
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              data-studio-route-exit="editor"
              onClick={() => navigate("/studio")}
              className={SECONDARY_BUTTON_CLASS}
            >
              Studio 편집기 열기
            </button>
            <div className="hidden sm:flex sm:flex-wrap sm:gap-2">
              <Link href="/studio/3d/dcc/model" className={SECONDARY_BUTTON_CLASS}>정밀 3D 모델러</Link>
              <Link href="/studio/bg3d" className={SECONDARY_BUTTON_CLASS}>3D 배경 편집기</Link>
              <Link href="/studio/character-convert" className={SECONDARY_BUTTON_CLASS}>캐릭터 AI 2D ↔ 3D</Link>
              <Link href="/showcase" data-studio-route-exit="site" className={SECONDARY_BUTTON_CLASS}>
                창작 게시판으로
              </Link>
            </div>
            <details
              data-testid="lift3d-mobile-nav-disclosure"
              className="relative flex-1 sm:hidden"
            >
              <summary className="inline-flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 [word-break:keep-all] hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                <span>다른 도구 · 이동</span>
                <span className="text-xs text-fg-3">4개</span>
              </summary>
              <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-panel p-2">
                <Link href="/studio/3d/dcc/model" className={SECONDARY_BUTTON_CLASS}>정밀 3D 모델러</Link>
                <Link href="/studio/bg3d" className={SECONDARY_BUTTON_CLASS}>3D 배경 편집기</Link>
                <Link href="/studio/character-convert" className={SECONDARY_BUTTON_CLASS}>캐릭터 AI 2D ↔ 3D</Link>
                <Link href="/showcase" className={SECONDARY_BUTTON_CLASS}>
                  창작 게시판으로
                </Link>
              </div>
            </details>
          </div>
        </header>

        <Lift3dMaquetteHeroStrip
          subject={subject}
          resolution={resolution}
          geometryMode={preset.geometryMode}
        />

        <div className="mt-4 grid gap-4 sm:mt-8 sm:gap-6 lg:grid-cols-[22rem_1fr]">
          <StudioLift3dControlsSidebar
            subjectGroupName={subjectGroupName}
            subject={subject}
            geometryMode={preset.geometryMode}
            decoded={decoded}
            decodeError={decodeError}
            resolution={resolution}
            depthScale={depthScale}
            smoothing={smoothing}
            unlit={unlit}
            invertRelief={invertRelief}
            frontRatio={frontRatio}
            layerBands={layerBands}
            busy={busy}
            librarySaving={librarySaving}
            libraryRights={libraryRights}
            rightsDeclaration={rightsDeclaration}
            libraryNotice={libraryNotice ?? (checkHandoffExport
              ? bt("원고 활용 동의와 파일 저장 권한은 별도예요.", "Permission to use artwork does not cover saving the source file.")
              : null)}
            result={result}
            warnings={warnings}
            liftError={liftError}
            onPickFile={onPickFile}
            onPickSample={onPickSample}
            onSelectSubject={selectSubject}
            onResolutionChange={setResolution}
            onDepthScaleChange={setDepthScale}
            onSmoothingChange={setSmoothing}
            onFrontRatioChange={setFrontRatio}
            onLayerBandsChange={setLayerBands}
            onInvertReliefChange={setInvertRelief}
            onUnlitChange={setUnlit}
            onLibraryRightsChange={(next) => {
              setLibraryRights(next);
              setCommercialUse(false);
              setLibraryNotice(null);
            }}
            onCommercialUseChange={(next) => {
              setCommercialUse(next);
              setLibraryNotice(null);
            }}
            onSaveToLibrary={onSaveToLibrary}
            onDownload={onDownload}
          />

          <div className="space-y-3">
            <div role="tablist" aria-label="미리보기 화면" className="flex flex-wrap gap-1 rounded-lg border border-line bg-card/60 p-1">
              {PREVIEW_TABS.map((candidate, index) => (
                <button
                  key={candidate}
                  id={`lift3d-tab-${candidate}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === candidate}
                  aria-controls={`lift3d-tabpanel-${candidate}`}
                  tabIndex={tab === candidate ? 0 : -1}
                  onClick={() => setTab(candidate)}
                  onKeyDown={(event) => {
                    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                    const nextIdx = step ? (index + step + PREVIEW_TABS.length) % PREVIEW_TABS.length : event.key === "Home" ? 0 : event.key === "End" ? PREVIEW_TABS.length - 1 : -1;
                    if (nextIdx < 0) return;
                    event.preventDefault();
                    const nextTab = PREVIEW_TABS[nextIdx]!;
                    setTab(nextTab);
                    document.getElementById(`lift3d-tab-${nextTab}`)?.focus();
                  }}
                  className={`min-h-11 min-w-11 flex-1 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${tab === candidate ? "bg-[var(--spectrum-pigment-3d)] text-[var(--spectrum-pigment-3d-on)]" : "text-fg-2 hover:bg-raised"}`}
                >
                  {PREVIEW_TAB_LABELS[candidate]}
                </button>
              ))}
            </div>

            <div role="tabpanel" id={`lift3d-tabpanel-${tab}`} aria-labelledby={`lift3d-tab-${tab}`} className="grid min-h-[24rem] place-items-center overflow-hidden rounded-xl border border-line bg-panel p-3 lg:min-h-[32rem]">
              {decoded === null ? (
                <p className="max-w-[36ch] text-center text-sm leading-relaxed text-fg-3">
                  변환할 원화를 선택하면 실루엣, 깊이, 3D 결과를 여기에서 확인할 수 있어요.
                </p>
              ) : tab === "source" ? (
                sourceUrl === null ? (
                  <p className="text-sm text-fg-3">{frozenStatus5Text("studio.frozenStatus5.lift.previewUnavailable", "원화 미리보기를 사용할 수 없어요.")}</p>
                ) : (
                  <img
                    src={sourceUrl}
                    alt="선택한 원화"
                    className="max-h-full max-w-full object-contain"
                  />
                )
              ) : result === null ? (
                <p className="max-w-[36ch] text-center text-sm leading-relaxed text-fg-3">
                  {busy ? frozenStatus5Text("studio.frozenStatus5.lift.converting", "변환하는 중이에요...") : liftError ?? frozenStatus5Text("studio.frozenStatus5.lift.noResultYet", "아직 변환 결과가 없어요.")}
                </p>
              ) : tab === "mask" && maskPixels !== null ? (
                <RasterPreview
                  width={result.lift.mask.width}
                  height={result.lift.mask.height}
                  pixels={maskPixels}
                  label="추출한 실루엣 마스크"
                />
              ) : tab === "depth" && depthPixels !== null ? (
                <RasterPreview
                  width={result.lift.mask.width}
                  height={result.lift.mask.height}
                  pixels={depthPixels}
                  label="추정한 깊이장"
                />
              ) : buffers !== null ? (
                <div className="h-[24rem] w-full lg:h-[32rem]">
                  <Suspense fallback={<StudioPanelLoading labelKey="studio.canvas.panelLoading.preview3d" labelFallback="3D 미리보기를 여는 중..." />}>
                    <StudioLift3dPreview
                      buffers={buffers}
                      textureUrl={previewTextureUrl}
                      material={result.glb.material}
                      canDownloadGlb={!checkHandoffExport}
                    />
                  </Suspense>
                </div>
              ) : null}
            </div>

            {metrics !== null ? (
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                {[
                  ["삼각형", metrics.triangleCount.toLocaleString("ko-KR")],
                  ["정점", metrics.vertexCount.toLocaleString("ko-KR")],
                  // 층 수가 아니라 **위상**으로 고른다. 명암이 고른 배경은 밴드가 하나로 뭉쳐
                  // 카드가 한 장만 남는데, 층 수로 고르면 그때 이 칸이 통째로 사라져 슬라이더는
                  // "12층" 인데 결과가 몇 층인지 알 길이 없어진다.
                  result?.lift.geometry.mode === "parallax"
                    ? ["레이어", `${metrics.layerCount}층`]
                    : metrics.symmetryScore !== null
                      ? [
                        "좌우대칭",
                        `${Math.round(metrics.symmetryScore * 100)}%${metrics.symmetryApplied ? " · 보정" : ""}`,
                      ]
                      : ["작업 격자", `${metrics.gridWidth}×${metrics.gridHeight}`],
                  [
                    "위상",
                    metrics.closed
                      ? "닫힌 solid"
                      : metrics.boundaryEdgeCount > 0
                        ? `열린 변 ${metrics.boundaryEdgeCount}`
                        : `위상 오류 ${metrics.topologyErrorCount}`,
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-line bg-card/60 px-3 py-2">
                    <dt className="text-fg-3">{label}</dt>
                    <dd className="mt-0.5 font-mono text-sm text-fg">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
