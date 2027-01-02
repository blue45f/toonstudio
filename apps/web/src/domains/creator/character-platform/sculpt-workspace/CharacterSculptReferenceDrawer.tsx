/**
 * 참고 도구는 파일 또는 사용을 확인한 원고 선택에서 팔레트와 조합을 기기 안에서 추천한다.
 * 사용자가 따로 요청한 경우에만 같은 그림을 사진 포즈로 넘긴다. 웹캠은 별도 동의를 받는다.
 * 추천 탭에서는 기존 Avatar Forge의 카탈로그와 미리보기를 활성화하고 닫을 때 이전 탭을 복원한다.
 */
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioVrmWebcamDetectionStatus } from "../../vrm/StudioVrmWebcamDetectionStatus";
import { StudioVrmWebcamFreezeButton } from "../../vrm/StudioVrmWebcamFreezeButton";
import { useStudioVrmWebcamOwner } from "../../vrm/use-studio-vrm-webcam-session";
import { ImagePlus, Info, LoaderCircle, PersonStanding, TriangleAlert, Video, VideoOff, X } from "lucide-react";
import { Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import {
  hasStudioVrmWebcamSessionConsent,
  rememberStudioVrmWebcamSessionConsent,
} from "../../vrm/studio-vrm-poser-preferences-sqlite";
import { StudioVrmAvatarReferenceRecommendationsPanel } from "../../vrm/StudioVrmAvatarReferenceRecommendationsPanel";
import { StudioVrmPhotoPoseScanner } from "../../vrm/StudioVrmPhotoPoseScanner";
import { useAvatarReferenceText } from "../../vrm/studio-vrm-avatar-reference-i18n";
import { studioVrmAvatarReferenceCatalogueDiagnosticMessage } from "../../vrm/useStudioVrmAvatarReferenceCatalogue";

import { extractCharacterReferencePalette } from "./character-sculpt-palette-extract";
import { recommendReferencePresetCombination } from "./character-sculpt-reference-recommend";
import { CharacterReferenceCombination } from "./CharacterReferenceCombination";
import { CharacterReferenceColors } from "./CharacterReferenceColors";
import { useCharacterReferenceArtwork } from "./useCharacterReferenceArtwork";
import { shouldSyncGradePoseAfterPhotoApply } from "./character-sculpt-grade-photo-sync";
import { ToggleRow } from "./CharacterDrawerToggleRow";

import type { CharacterReferencePalette } from "./character-sculpt-palette-extract";
import type { ReferencePresetCombination } from "./character-sculpt-reference-recommend";
import type { CharacterShaperReferenceDrawerProps } from "./character-sculpt-ui-contract";
import { frozenStatus3Text } from "../../studio-authoring-tools-status-i18n";
import type { TrackingOptions } from "../../vrm/studio-vrm-webcam-tracking";
import type { StudioVrmPhotoPoseApplyPayload, StudioVrmPhotoPoseHandoff } from "../../vrm/StudioVrmPhotoPoseScanner";
import type { DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent } from "react";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import "./character-sculpt-i18n";

type DrawerMode = CharacterShaperReferenceDrawerProps["mode"];

const TABS: readonly { readonly id: DrawerMode; readonly label: string; readonly hint: string }[] = [
  { id: "reference", label: "참고 이미지 AI 추천", hint: "이미지와 닮은 프리셋을 찾고 색을 뽑아요" },
  { id: "photo", label: "사진 포즈", hint: "사진 속 자세를 읽어 모델에 적용해요" },
  { id: "webcam", label: "웹캠", hint: "카메라로 표정과 몸, 손 모양을 따라 해요" },
];

const ON_DEVICE_NOTE = "MediaPipe 이미지 임베더 · 기기 내 처리 · 업로드 없음";

// 얼굴 파츠 추천(G05)은 분석기 · MediaPipe 를 쓰므로 참고 이미지를 고른 뒤에만 불러온다.
const CharacterFaceMatchSection = lazyRetry(() => import("./CharacterFaceMatchSection").then((module) => ({ default: module.CharacterFaceMatchSection })), "CharacterFaceMatchSection");

const PALETTE_MAX_EDGE = 96;
const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
const APPLIED_NOTICE_MS = 5000;

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

const PRIMARY_BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent/60 bg-accent px-3 text-xs font-semibold text-on-accent",
  "transition-colors hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

interface PaletteState {
  readonly status: "idle" | "reading" | "ready" | "error";
  readonly palette: CharacterReferencePalette | null;
  readonly fileName: string | null;
  readonly message: string | null;
}

const IDLE_PALETTE: PaletteState = { status: "idle", palette: null, fileName: null, message: null };

/** 2D 설정화 → 프리셋 조합 추천 상태. 분석은 기기 안에서만 돈다. */
interface RecommendState {
  readonly status: "idle" | "analyzing" | "ready";
  readonly result: ReferencePresetCombination | null;
}

const IDLE_RECOMMEND: RecommendState = { status: "idle", result: null };

/** 디코딩 중 원고나 권리가 바뀌면 픽셀은 읽지 않고 비트맵만 닫는다. */
async function decodeReferenceImageData(file: File, current: () => boolean): Promise<ImageData | null> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  const bitmap = await createImageBitmap(file);
  try {
    if (!current()) return null;
    const longest = Math.max(bitmap.width, bitmap.height);
    const scale = longest > PALETTE_MAX_EDGE ? PALETTE_MAX_EDGE / longest : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  } finally {
    bitmap.close?.();
  }
}

export function CharacterShaperReferenceDrawer({
  h,
  binding,
  mode,
  onModeChange: changeMode,
  onClose: closeDrawer,
}: CharacterShaperReferenceDrawerProps) {
  const t = useT();
  useStudioVrmWebcamOwner(mode === "webcam" ? h.vrm : null, h.setWebcamActive, h.setShowConsent);
  const bt = useBilingual("CharacterShaperReferenceDrawer");
  const referenceText = useAvatarReferenceText();
  const tabsId = useId();
  const hostRef = useRef(h);
  const tabRefs = useRef(new Map<DrawerMode, HTMLButtonElement | null>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const handoffTokenRef = useRef(0);
  const [palette, setPalette] = useState<PaletteState>(IDLE_PALETTE);
  // 참고 탭에서 이미 받은 이미지. 같은 사진으로 포즈까지 읽고 싶은 사람이 파일을 두 번 고르지
  // 않도록 들고 있다가 사진 탭으로 넘긴다. 토큰이 스캐너의 재실행 트리거다.
  const [pickedImage, setPickedImage] = useState<File | null>(null);
  const [photoHandoff, setPhotoHandoff] = useState<StudioVrmPhotoPoseHandoff | null>(null);
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [applied, setApplied] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [recommend, setRecommend] = useState<RecommendState>(IDLE_RECOMMEND);
  const [gradeImage, setGradeImage] = useState<{ width: number; height: number; rgba: Uint8ClampedArray } | null>(null);
  const photoSource = useRef<File | null>(null);
  const artwork = useCharacterReferenceArtwork({ h, binding, mode }, () => {
    requestRef.current += 1;
    photoSource.current = null;
    setPhotoHandoff(null);
    setPickedImage(null);
    setGradeImage(null);
    setRecommend(IDLE_RECOMMEND);
    setPalette(IDLE_PALETTE);
    setSelectedColor(null);
    setApplied(null);
  });
  const onClose = () => { artwork.clear(); closeDrawer(); };
  const previousMode = useRef(mode);
  useLayoutEffect(() => {
    if (previousMode.current === "photo" && mode !== "photo") setPhotoHandoff(null);
    previousMode.current = mode;
  }, [mode]);

  useEffect(() => {
    hostRef.current = h;
  });

  useLayoutEffect(() => () => {
    requestRef.current += 1;
  }, []);

  useEffect(() => {
    if (applied === null) return;
    const timer = window.setTimeout(() => setApplied(null), APPLIED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [applied]);

  // Initial focus lands on the active tab; the shell focuses the drawer shell first, so this is
  // deferred by a task to run after the shell's own effect.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!document.getElementById(tabsId + "-panel")?.contains(document.activeElement)) {
        tabRefs.current.get(mode)?.focus({ preventScroll: true });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [mode, tabsId]);

  // The runtime only loads the recommendation catalogue (and accepts preview/apply) while the
  // Avatar Forge surface is active, so claim it for as long as this tab is open.
  useEffect(() => {
    if (mode !== "reference") return;
    const host = hostRef.current;
    const previousTab = typeof host.activePanelTab === "string" ? host.activePanelTab : "character";
    const previousSection =
      typeof host.activeCharacterSection === "string" ? host.activeCharacterSection : "library";
    host.handlePanelTabChange?.("character");
    host.handleCharacterSectionChange?.("forge");
    return () => {
      const restore = hostRef.current;
      restore.handlePanelTabChange?.(previousTab);
      restore.handleCharacterSectionChange?.(previousSection);
    };
  }, [mode]);

  const readFile = (file: File, valid?: () => boolean) => {
    // 거절되는 파일도 이전 비동기 읽기를 무효화해야 이전 이미지가 다시 적용되지 않는다.
    if (!(valid ?? artwork.sameSession)()) return;
    if (!valid) artwork.clear();
    const request = requestRef.current + 1;
    requestRef.current = request;
    const current = () => requestRef.current === request && (valid ?? artwork.sameSession)();
    setPhotoHandoff(null);
    if (!file.type.startsWith("image/")) {
      setPickedImage(null);
      setPalette({ status: "error", palette: null, fileName: file.name, message: frozenStatus3Text("studio.frozenStatus3.refDrawer.imageOnlyAllowed", "이미지 파일만 읽을 수 있어요.") });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setPickedImage(null);
      setPalette({ status: "error", palette: null, fileName: file.name, message: frozenStatus3Text("studio.frozenStatus3.refDrawer.imageTooLarge", "24MB 이하 이미지를 올려 주세요.") });
      return;
    }
    setPickedImage(file);
    setPalette({ status: "reading", palette: null, fileName: file.name, message: null });
    void (async () => {
      try {
        const image = await decodeReferenceImageData(file, current);
        if (!current()) return;
        if (!image) {
          setGradeImage(null);
          setPalette({ status: "error", palette: null, fileName: file.name, message: frozenStatus3Text("studio.frozenStatus3.refDrawer.imageUnreadableHere", "이 브라우저에서는 이미지를 읽을 수 없어요.") });
          return;
        }
        setGradeImage({ width: image.width, height: image.height, rgba: image.data });
        const extracted = extractCharacterReferencePalette(image);
        setPalette({ status: "ready", palette: extracted, fileName: file.name, message: null });
        setSelectedColor(extracted.hair ?? extracted.swatches[0] ?? null);
        // 2D 설정화 → 체형/헤어/의상 프리셋 조합 추천. 팔레트와 같은 96px 디코딩 결과를
        // 그대로 쓰며, 기기 안에서만 계산한다 (서버 전송·유료 AI 없음).
        setRecommend({ status: "analyzing", result: null });
        await Promise.resolve();
        if (!current()) return;
        const combination = recommendReferencePresetCombination(
          { width: image.width, height: image.height, data: image.data },
          { hairColor: extracted.hair },
        );
        setRecommend({ status: "ready", result: combination });
      } catch {
        if (!current()) return;
        setGradeImage(null);
        setRecommend(IDLE_RECOMMEND);
        setPalette({ status: "error", palette: null, fileName: file.name, message: frozenStatus3Text("studio.frozenStatus3.refDrawer.imageReadFailed", "이미지를 읽지 못했어요. 다른 파일로 다시 시도해 주세요.") });
      }
    })();
  };

  const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) readFile(file);
  };

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.findIndex((tab) => tab.id === mode);
    if (index < 0) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      const next = TABS[(index + delta + TABS.length) % TABS.length];
      if (next) changeMode(next.id);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      const first = TABS[0];
      if (first) changeMode(first.id);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      const last = TABS[TABS.length - 1];
      if (last) changeMode(last.id);
    }
  };

  /* ---------------------------------------------------------------------- */
  /* Reference tab                                                           */
  /* ---------------------------------------------------------------------- */

  const catalogue = h.avatarForgeReferenceCatalogue ?? null;
  const referenceBlocked =
    typeof h.avatarForgeReferenceInteractionBlocked === "function"
      ? Boolean(h.avatarForgeReferenceInteractionBlocked())
      : !h.vrm;
  const activeSwatch = selectedColor ?? palette.palette?.swatches[0] ?? null;
  const modelChanged = binding.profile.modelId && h.activeModelId && binding.profile.modelId !== h.activeModelId;
  const blockedReason = binding.busyReason ?? binding.modelSwitchLockReason
    ?? (!h.vrm || h.status !== "ready" || modelChanged
      ? bt("캐릭터를 불러온 뒤 적용할 수 있어요.", "Load the character before applying suggestions.")
      : binding.compareActive
        ? bt("원본 비교를 마친 뒤 적용해 주세요.", "Finish comparing looks before applying suggestions.")
        : h.vrmCreativeReadOnly || referenceBlocked
          ? bt("지금은 캐릭터를 편집할 수 없어요.", "Character editing is currently unavailable.")
          : null);
  const editingBlocked = blockedReason ?? (binding.previewEntryId
    ? bt("미리보기를 마친 뒤 적용해 주세요.", "Finish previewing before applying changes.")
    : null);

  const retryRecommendation = () => {
    if (!gradeImage || !artwork.current()) return;
    const request = requestRef.current;
    setRecommend({ status: "analyzing", result: null });
    void Promise.resolve().then(() => {
      if (requestRef.current !== request || !artwork.current()) return;
      const combination = recommendReferencePresetCombination(
        { width: gradeImage.width, height: gradeImage.height, data: gradeImage.rgba },
        { hairColor: palette.palette?.hair ?? null },
      );
      setRecommend({ status: "ready", result: combination });
    }).catch(() => {
      if (requestRef.current !== request || !artwork.current()) return;
      const reason = bt("설정화를 분석하지 못했어요. 다른 이미지를 선택해 주세요.", "Could not analyze this character sheet. Try a different image.");
      setRecommend({ status: "ready", result: { ok: false, reason } });
    });
  };

  const comboResult = recommend.status === "ready" ? recommend.result : null;

  const referencePanel = (
    <div className="space-y-3">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        className={cn(
          "rounded-2xl border border-dashed p-3 text-center transition-colors motion-reduce:transition-none",
          dragActive ? "border-accent bg-accent-soft/40" : "border-line bg-card/50",
        )}
      >
        <p className="text-xs font-bold text-fg">참고 이미지에서 색 뽑기</p>
        <p className="mt-1 text-xs leading-relaxed text-fg-3">
          이미지를 끌어다 놓거나 파일을 골라 주세요. 96px로 줄여 기기 안에서만 색을 계산해요.
        </p>
        <button
          type="button"
          ref={artwork.fileTrigger}
          className={cn(BUTTON, "mt-2")}
          aria-describedby={palette.status === "error" ? `${tabsId}-image-error` : undefined}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus size={14} aria-hidden />
          {palette.status === "error" ? t("studio.character.reference.chooseAnotherImage", "다른 이미지 고르기") : "이미지 고르기"}
        </button>
        <input
          key={artwork.sessionKey}
          ref={fileInputRef}
          type="file"
          accept="image/*"
          aria-label="참고 이미지 선택"
          className="sr-only"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) readFile(file);
            event.currentTarget.value = "";
          }}
        />
        {artwork.controls(file => readFile(file, artwork.current))}
        {palette.fileName ? (
          <p className="mt-1.5 truncate text-xs text-fg-3" title={palette.fileName}>
            {palette.fileName}
          </p>
        ) : null}
        {palette.status === "reading" ? (
          <p role="status" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-accent">
            <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />
            색을 뽑는 중
          </p>
        ) : null}
        {palette.status === "error" && palette.message ? (
          <p id={`${tabsId}-image-error`} role="alert" className="mt-1 text-xs leading-relaxed font-semibold text-bad">
            {palette.message}
          </p>
        ) : null}
        {palette.status === "error" && pickedImage ? (
          <button type="button" className={cn(BUTTON, "mt-2 w-full")} onClick={() => {
            if (artwork.current()) readFile(pickedImage, artwork.current);
          }}>
            {t("studio.character.reference.retryImage", "이 이미지 다시 읽기")}
          </button>
        ) : null}
        {pickedImage ? (
          <button
            type="button"
            className={cn(BUTTON, "mt-2 w-full")}
            onClick={() => {
              if (!artwork.current()) return;
              photoSource.current = pickedImage;
              handoffTokenRef.current += 1;
              setPhotoHandoff({ file: pickedImage, token: handoffTokenRef.current });
              changeMode("photo");
            }}
          >
            <PersonStanding size={14} aria-hidden />
            이 사진에서 포즈도 읽기
          </button>
        ) : null}
      </div>

      {pickedImage && <div className="min-w-0 space-y-3" onClickCapture={event => {
        if (!artwork.current()) { event.preventDefault(); event.stopPropagation(); }
      }}>
        {palette.status === "ready" && palette.palette ? (
          <CharacterReferenceColors
            binding={binding}
            palette={palette.palette}
            activeSwatch={activeSwatch}
            onSelect={setSelectedColor}
            applied={applied}
            onApplied={setApplied}
            blockedReason={editingBlocked}
            garment={h.wardrobeState?.outer ? "outer" : h.wardrobeState?.top ? "top" : null}
          />
        ) : null}

        {gradeImage ? (
          <button
            type="button"
            className={cn(PRIMARY_BUTTON, "w-full")}
            disabled={editingBlocked !== null || !binding.applyGradeRecommend}
            onClick={() => {
              if (editingBlocked !== null) return;
              const result = binding.applyGradeRecommend?.(gradeImage);
              if (result?.ok) setApplied(frozenStatus3Text("studio.frozenStatus3.refDrawer.gradePresetApplied", "참고 이미지 프리셋 추천을 적용했어요."));
              else if (result?.reason) setApplied(result.reason);
            }}
          >
            참고 실루엣으로 프리셋 추천 적용
          </button>
        ) : null}

        {recommend.status !== "idle" ? (
          <section
            aria-label={t("studio.character.reference.comboSection", "2D 설정화 프리셋 조합 추천")}
            data-character-reference-combo={recommend.status}
            className="min-w-0 rounded-2xl border border-line bg-card/60 p-3 [overflow-wrap:anywhere] [word-break:keep-all]"
          >
            <h3 className="text-xs font-bold text-fg">
              {t("studio.character.reference.comboTitle", "2D 설정화 AI 프리셋 추천")}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-fg-3">
              {t(
                "studio.character.reference.comboNote",
                "기기 안에서 실루엣과 색을 분석해 체형, 헤어, 의상 프리셋을 골라요. 서버로 보내지 않아요.",
              )}
            </p>

            {recommend.status === "analyzing" ? (
              <p role="status" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />
                {t("studio.character.reference.comboAnalyzing", "설정화를 분석하는 중")}
              </p>
            ) : null}

            {comboResult?.ok ? (
              <CharacterReferenceCombination
                key={binding.profile.modelId}
                binding={binding}
                blockedReason={blockedReason}
                result={comboResult}
                applyOneLabel={t("studio.character.reference.comboApplyOne", "이 프리셋 적용")}
                applyAllLabel={t("studio.character.reference.comboApplyAll", "조합 전체 적용")}
                browseLabel={t("studio.character.reference.browseManually", "프리셋 직접 고르기")}
                onClose={onClose}
              />
            ) : null}

            {comboResult && !comboResult.ok ? (
              <>
                <p role="alert" className="mt-2 text-xs leading-relaxed font-semibold text-bad">
                  {comboResult.reason}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className={BUTTON}
                    disabled={!gradeImage}
                    onClick={retryRecommendation}
                  >
                    {t("studio.character.reference.comboRetry", "다시 분석")}
                  </button>
                  <button type="button" className={BUTTON} onClick={onClose}>
                    {t("studio.character.reference.browseManually", "프리셋 직접 고르기")}
                  </button>
                </div>
              </>
            ) : null}
          </section>
        ) : null}

        <Suspense fallback={null}>
          <CharacterFaceMatchSection file={pickedImage} binding={binding} />
        </Suspense>
      </div>}

      <StudioVrmAvatarReferenceRecommendationsPanel
        key={artwork.sessionKey}
        catalogue={catalogue?.catalogue ?? null}
        catalogueStatus={catalogue?.status ?? "idle"}
        catalogueUnavailableReason={
          catalogue?.status === "unavailable"
            ? studioVrmAvatarReferenceCatalogueDiagnosticMessage(catalogue.diagnosticCode ?? null, referenceText)
            : undefined
        }
        disabled={referenceBlocked}
        previewingPresetId={h.avatarForgeReferencePreviewActive?.presetId ?? null}
        onCatalogueRetry={catalogue?.retry}
        onPreview={(selection) => h.handleAvatarForgeReferencePreview?.(selection)}
        onPreviewClear={() => h.setAvatarForgeReferencePreview?.(null)}
        onApply={(selection) => h.handleAvatarForgeReferenceApply?.(selection)}
      />

      <button type="button" className={cn(BUTTON, "w-full")} onClick={onClose}>
        {t("studio.character.reference.editManually", "참고 도구 닫고 직접 편집")}
      </button>

      <p className="flex items-start gap-1.5 rounded-lg border border-line bg-card/50 px-2.5 py-2 text-xs leading-relaxed text-fg-3">
        <Info size={13} aria-hidden className="mt-0.5 shrink-0" />
        {ON_DEVICE_NOTE}
      </p>
    </div>
  );

  /* ---------------------------------------------------------------------- */
  /* Photo tab                                                               */
  /* ---------------------------------------------------------------------- */

  const photoPanel = (
    <div className="space-y-3" onChangeCapture={event => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.type === "file" && input.files?.length) photoSource.current = null;
    }}>
      {artwork.notice}
      <StudioVrmPhotoPoseScanner
        key={artwork.sessionKey + ":" + (photoHandoff?.token ?? 0)}
        disabled={!h.vrm || binding.busyReason !== null}
        handoff={photoHandoff}
        onApply={(payload: StudioVrmPhotoPoseApplyPayload) => {
          if (!artwork.current()) return false;
          const applied = Boolean(h.handlePhotoPoseApply?.(payload));
          // Grade twin must follow the host bone write — never advance on a rejected apply.
          if (shouldSyncGradePoseAfterPhotoApply(applied) && gradeImage && photoHandoff
            && photoSource.current === photoHandoff.file && artwork.current()) {
            binding.applyGradePoseFromImage?.(gradeImage, "photo");
          }
          return applied;
        }}
      />
      <p className="text-xs leading-relaxed text-fg-3">
        {t("studio.character.reference.photoRecovery", "사진을 읽지 못하면 ‘사진 선택’에서 JPG, PNG, WebP 파일을 다시 골라 주세요. 전신과 팔다리가 선명한 사진이 좋아요.")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={() => changeMode("webcam")}>
          <Video size={14} aria-hidden />
          {t("studio.character.reference.tryWebcam", "웹캠으로 전환")}
        </button>
        <button type="button" className={BUTTON} onClick={onClose}>
          {t("studio.character.reference.editManually", "참고 도구 닫고 직접 편집")}
        </button>
      </div>
    </div>
  );

  /* ---------------------------------------------------------------------- */
  /* Webcam tab                                                              */
  /* ---------------------------------------------------------------------- */

  const webcamActive = Boolean(h.webcamActive);
  const webcamLoading = Boolean(h.webcamLoading);
  const webcamError: string | null = typeof h.webcamError === "string" && h.webcamError ? h.webcamError : null;
  const detected = { face: Boolean(h.faceDetected), body: Boolean(h.bodyDetected), hand: Boolean(h.handDetected) };
  const showConsent = Boolean(h.showConsent);
  const tracking = (h.trackingOptions ?? {}) as Partial<TrackingOptions>;
  const setTracking = (patch: Partial<TrackingOptions>) => {
    h.setTrackingOptions?.((previous: TrackingOptions) => ({ ...previous, ...patch }));
  };

  const startWebcam = () => {
    h.setWebcamError?.(null);
    if (h.webcamConsentGranted || hasStudioVrmWebcamSessionConsent()) {
      h.setWebcamActive?.(true);
      return;
    }
    h.setShowConsent?.(true);
  };

  const webcamPanel = (
    <div className="space-y-3">
      {!h.vrm ? (
        <p className="rounded-xl border border-dashed border-line bg-card/50 px-3 py-3 text-xs leading-relaxed text-fg-3">
          {bt("모델을 불러오면 웹캠으로 포즈와 표정, 손 모양을 옮길 수 있습니다.", "Load a model to capture a pose, expression or hand shape with your camera.")}
        </p>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-fg-3">
            {bt("카메라 영상은 기기 안에서만 분석해요. 몸이 다 보이게 물러서면 얼굴이 작아 인식되지 않을 수 있는데, 그때는 표정을 그대로 두고 포즈만 고정해요. 손만 보이면 그 손의 모양만 고정해요.", "Camera video is processed on your device. When you step back to show your whole body, your face may be too small to detect; only the pose is frozen then, and the expression stays as it is. Show just a hand to freeze its pose on its own.")}
          </p>

          {webcamActive ? (
            <div className="relative overflow-hidden rounded-xl border border-line bg-canvas">
              <video
                ref={h.videoRef}
                autoPlay
                playsInline
                muted
                aria-label="웹캠 미리 보기"
                className={cn("aspect-video w-full object-cover", tracking.mirrorMode ? "scale-x-[-1]" : "")}
              />
              <StudioVrmWebcamDetectionStatus {...detected} />
            </div>
          ) : null}

          {webcamLoading ? (
            <p role="status" className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
              <LoaderCircle size={13} aria-hidden className="animate-spin motion-reduce:animate-none" />
              {frozenStatus3Text("studio.frozenStatus3.refDrawer.webcamPreparing", "카메라와 트래킹 모델을 준비하는 중")}
            </p>
          ) : null}

          {webcamError ? (
            <div id={`${tabsId}-webcam-error`} role="alert" className="flex items-start gap-1.5 rounded-xl border border-bad/45 bg-bad/10 px-2.5 py-2 text-xs leading-relaxed text-bad">
              <TriangleAlert size={13} aria-hidden className="mt-0.5 shrink-0" />
              <p className="min-w-0 break-keep text-fg">{webcamError}</p>
            </div>
          ) : null}

          {showConsent && !webcamActive ? (
            <div className="rounded-xl border border-accent/35 bg-accent-soft/40 p-3">
              <p className="text-xs font-bold text-accent">{bt("카메라 권한이 필요해요", "Allow camera access")}</p>
              <p className="mt-1 text-xs leading-relaxed text-fg-2">
                {bt("영상은 브라우저 밖으로 나가지 않아요. 이 탭을 닫으면 동의도 함께 사라져요.", "Video stays in your browser. Closing the tab clears your consent.")}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className={PRIMARY_BUTTON}
                  onClick={() => {
                    rememberStudioVrmWebcamSessionConsent();
                    h.setWebcamConsentGranted?.(true);
                    h.setShowConsent?.(false);
                    h.setWebcamActive?.(true);
                  }}
                >
                  {bt("동의하고 카메라 켜기", "Agree and turn on camera")}
                </button>
                <button type="button" className={BUTTON} onClick={() => h.setShowConsent?.(false)}>
                  {bt("취소", "Cancel")}
                </button>
              </div>
            </div>
          ) : null}

          {!showConsent ? (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={cn(BUTTON, "flex-1", webcamActive && "border-bad/45 text-bad hover:bg-bad/10")}
                aria-pressed={webcamActive}
                aria-describedby={webcamError ? `${tabsId}-webcam-error` : undefined}
                onClick={() => (webcamActive || webcamLoading ? h.setWebcamActive?.(false) : startWebcam())}
              >
                {webcamActive ? <VideoOff size={14} aria-hidden /> : <Video size={14} aria-hidden />}
                {webcamLoading
                  ? t("studio.character.reference.cancelWebcam", "카메라 준비 취소")
                  : webcamActive ? bt("트래킹 중지", "Stop tracking")
                    : webcamError ? t("studio.character.reference.retryWebcam", "카메라 다시 시도") : bt("트래킹 시작", "Start tracking")}
              </button>
              {webcamActive ? (
                <StudioVrmWebcamFreezeButton {...detected}
                  className={cn(PRIMARY_BUTTON, "flex-1")} onClick={() => h.handleCapturePose?.()} />
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} onClick={() => changeMode("photo")}>
              <PersonStanding size={14} aria-hidden />
              {t("studio.character.reference.usePhotoWithoutCamera", "카메라 없이 사진 포즈 사용")}
            </button>
            <button type="button" className={BUTTON} onClick={() => changeMode("reference")}>
              <ImagePlus size={14} aria-hidden />
              {t("studio.character.reference.useReferenceImage", "참고 이미지 사용")}
            </button>
          </div>

          {webcamActive ? (
            <div className="space-y-1.5">
              <ToggleRow
                label="거울 모드 (좌우 반전)"
                checked={Boolean(tracking.mirrorMode)}
                onToggle={(next) => setTracking({ mirrorMode: next })}
              />
              <ToggleRow
                label="손가락 추적 (다시 시작할 때 적용)"
                checked={Boolean(tracking.fingerTracking)}
                onToggle={(next) => setTracking({ fingerTracking: next })}
              />
              <ToggleRow
                label="표정 정리 (한 번에 한 감정만)"
                checked={tracking.resolveExpressionConflicts !== false}
                onToggle={(next) => setTracking({ resolveExpressionConflicts: next })}
              />
              <ToggleRow
                label="시선 고정 (정면 보기)"
                checked={Boolean(tracking.gazeLock)}
                onToggle={(next) => setTracking({ gazeLock: next })}
              />
            </div>
          ) : null}
        </>
      )}
      <p className="flex items-start gap-1.5 rounded-lg border border-line bg-card/50 px-2.5 py-2 text-xs leading-relaxed text-fg-3">
        <Info size={13} aria-hidden className="mt-0.5 shrink-0" />
        MediaPipe 얼굴·손 랜드마커 · 기기 내 처리 · 업로드 없음
      </p>
    </div>
  );

  const activeTab = TABS.find((tab) => tab.id === mode) ?? TABS[0];

  return (
    <div className="flex h-full min-h-0 flex-col" data-character-shaper-drawer-body={mode}>
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-line px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-bold text-fg">참고 도구</p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{activeTab?.hint}</p>
        </div>
        <button
          type="button"
          aria-label="참고 도구 닫기"
          onClick={onClose}
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2",
            "transition-colors hover:bg-raised hover:text-fg motion-reduce:transition-none",
            STUDIO_FOCUS_RING,
          )}
        >
          <X size={16} aria-hidden />
        </button>
      </div>

      <div role="tablist" aria-label="참고 도구" className="flex shrink-0 gap-1 border-b border-line px-2 py-1.5">
        {TABS.map((tab) => {
          const active = tab.id === mode;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current.set(tab.id, node);
              }}
              id={`${tabsId}-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${tabsId}-panel`}
              tabIndex={active ? 0 : -1}
              title={tab.hint}
              onClick={() => changeMode(tab.id)}
              onKeyDown={onTabKeyDown}
              className={cn(
                "min-h-11 flex-1 rounded-xl px-2 text-xs font-semibold transition-colors motion-reduce:transition-none",
                STUDIO_FOCUS_RING,
                active ? "bg-accent-soft text-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-${mode}`}
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3"
      >
        {mode === "reference" ? referencePanel : mode === "photo" ? photoPanel : webcamPanel}
      </div>
    </div>
  );
}
