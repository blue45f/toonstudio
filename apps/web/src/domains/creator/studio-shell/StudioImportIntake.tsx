import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, FileUp, FolderOpen, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";

import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import {
  STUDIO_CLIP_IMPORT_CONVERSION_NOTICE,
  planStudioImport,
  type StudioImportPlanItem,
} from "../workspace/import-compatibility";
import { importStudioProjectPackage, StudioProjectPackageStorageError } from "../save-first/studio-project-package-import";
import { classifyStudioProjectOpenFailure } from "../studio-cuttoon-editor/studio-project-open-failure";
import {
  registerStudioImportHandoff,
  STUDIO_IMPORT_HANDOFF_ACCEPT,
  studioImportHandoffHref,
  studioImportHandoffTargetForFormat,
} from "../workspace/import-handoff";
import {
  isStudioPwaImportScopeCurrent,
  registerStudioPwaImportHandoff,
  type StudioPwaImportScope,
} from "./studio-pwa-import-handoff";
import {
  consumeStudioPwaEditorReturn,
  getEmptyStudioPwaInbox,
  getStudioPwaInboxFiles,
  hasStudioPwaEditorReturn,
  isStudioPwaImportExtension,
  removeStudioPwaInboxFile,
  subscribeStudioPwaInbox,
  type StudioPwaInboxFile,
} from "./studio-pwa-file-inbox";
import { CLIP_WORK_EXTENSION, hasClipExtension, studioClipWorkFiles } from "../workspace/clip-work-files";
import { ImportCompatibilityVisualBar } from "./ImportCompatibilityVisualBar";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioImportIntake", ko, en);

const expiredReviewMessage = () => bi(
  "받은 파일 검토가 만료되었어요. 파일을 다시 선택해 주세요.",
  "File review expired. Choose the file again.",
);

export type StudioImportIntakeLocale = string;

/**
 * 파일 선택창에 줄 `accept`. 데스크톱에서는 실제로 받는 형식만 보이게 거른다.
 * iOS·iPadOS·Android 파일 선택창은 등록되지 않은 확장자(.toonstudio·.ora 등)를 accept로 거르면
 * 아예 고를 수 없게 만들므로, 그 기기에서는 비워 두고 고른 뒤 같은 호환성 검사로 거른다.
 */
function studioImportIntakeFileAccept(userAgent: string, maxTouchPoints: number): string | undefined {
  const mobileFilePicker = /iPad|iPhone|iPod|Android/u.test(userAgent)
    || (/Macintosh/u.test(userAgent) && maxTouchPoints > 1);
  return mobileFilePicker ? undefined : STUDIO_IMPORT_HANDOFF_ACCEPT;
}

const INTAKE_3D_GUIDANCE = "Open 3D files in the editor with Precision 3D modeling › Import a 3D file.";
const INTAKE_VIDEO_REASON = "video files are not imported here";
const INTAKE_SOUND_REASON = "sound files are not imported on this screen";
/** 오디오 화면(/studio/assets/audio)의 외부 음원 가져오기가 받는 형식(MusicExternalImportPanel accept=.mp3,.wav)에만 붙인다. */
const INTAKE_SOUND_GUIDANCE = "Add MP3 or WAV files from Audio below.";
const INTAKE_OTHER_REASON = "this format is not imported on this screen";
const INTAKE_PAGES_REASON = "the page files (.clip) are not selected";
const INTAKE_PAGES_GUIDANCE = "Choose the .cmc file together with all the .clip files in the same folder.";
const INTAKE_VIDEO_FORMATS: ReadonlySet<StudioImportPlanItem["format"]> = new Set(["mp4", "webm"]);
const INTAKE_SOUND_FORMATS: ReadonlySet<StudioImportPlanItem["format"]> = new Set(["wav", "mp3"]);

/** 편집기로 넘길 길이 없는 형식마다 사용자가 다음에 할 수 있는 일. 3D 안내는 정밀 3D 모델링의 가져오기가 실제로 받는 형식(glb·gltf·vrm·obj)에만 붙인다. */
const INTAKE_NEXT_STEP: Readonly<Partial<Record<StudioImportPlanItem["format"], string>>> = Object.freeze({
  cmc: INTAKE_PAGES_GUIDANCE,
  psb: "Keep your original .psb file. Save a copy as PSD, then import that copy.",
  pdf: "Export each page as a PNG image, then import that image.",
  epub: "Save the pictures you need from the book as PNG images, then import them.",
  pptx: "Export each slide as a PNG image, then import that image.",
  glb: INTAKE_3D_GUIDANCE,
  gltf: INTAKE_3D_GUIDANCE,
  vrm: INTAKE_3D_GUIDANCE,
  obj: INTAKE_3D_GUIDANCE,
  wav: INTAKE_SOUND_GUIDANCE,
  mp3: INTAKE_SOUND_GUIDANCE,
});

function intakeBlockedReason(format: StudioImportPlanItem["format"]): string {
  if (format === "cmc") return INTAKE_PAGES_REASON;
  if (INTAKE_VIDEO_FORMATS.has(format)) return INTAKE_VIDEO_REASON;
  return INTAKE_SOUND_FORMATS.has(format) ? INTAKE_SOUND_REASON : INTAKE_OTHER_REASON;
}

/**
 * 이 화면은 편집기로 넘길 길(handoff 대상)이 있는 형식만 이어서 연다. 길이 없는 형식을 "확인 필요"나
 * "바로 가져올 수 있음"으로 두면 단추가 이유 없이 꺼진 막다른 길이 되므로, 차단으로 바꾸고 이유와 다음 할 일을 붙인다.
 */
function withIntakeHandoffGuidance(item: StudioImportPlanItem, companions: readonly File[]): StudioImportPlanItem {
  // 작품 파일에는 그림이 없어 페이지 파일 없이는 가져올 것이 없다.
  const lacksPages = item.format === "cmc" && companions.length === 0;
  if (item.status === "blocked" || item.format === "toonstudio" || (studioImportHandoffTargetForFormat(item.format) !== null && !lacksPages)) return item;
  const nextStep = INTAKE_NEXT_STEP[item.format];
  return Object.freeze({
    ...item,
    status: "blocked",
    fidelity: "unsupported",
    destination: "none",
    preservedFeatures: Object.freeze([]),
    losses: Object.freeze([intakeBlockedReason(item.format)]),
    warnings: Object.freeze(nextStep ? [nextStep] : []),
    safeAction: "reject",
    requiresConfirmation: false,
  });
}

function currentImportFileAccept(): string | undefined {
  if (typeof navigator === "undefined") return STUDIO_IMPORT_HANDOFF_ACCEPT;
  return studioImportIntakeFileAccept(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

type Selection = Readonly<{
  file: File;
  /** `file`과 한 작품으로 읽을 파일들. */
  companions: readonly File[];
  item: StudioImportPlanItem;
  pwaScope?: StudioPwaImportScope;
}>;

function statusClasses(status: StudioImportPlanItem["status"]): string {
  if (status === "accepted") return "border-success/35 bg-success/10 text-success";
  if (status === "review") return "border-warning/35 bg-warning/10 text-warning";
  return "border-danger/35 bg-danger/10 text-danger";
}

function statusLabel(status: StudioImportPlanItem["status"], _locale: string): string {
  if (status === "accepted") return bi("바로 가져올 수 있음", "Ready to import");
  if (status === "review") return bi("변환 내용 확인 필요", "Review conversion");
  return bi("가져오기 차단", "Import blocked");
}

const importDetailKo: Readonly<Record<string, string>> = Object.freeze({
  documents: "문서",
  assets: "소재",
  history: "변경 이력",
  rights: "권리 정보",
  "project data": "프로젝트 데이터",
  "document structure": "문서 구조",
  "vector strokes": "벡터 획",
  "editable text": "편집 가능한 텍스트",
  adjustments: "보정 레이어",
  "layer effects": "레이어 효과",
  "textured stroke editing": "질감 있는 획을 선으로 고치기",
  "3D/material/keyframe editing": "3D·소재·키프레임 편집",
  "original file retention": "원본 파일 보관",
  layers: "레이어",
  groups: "그룹",
  masks: "마스크",
  "text when compatible": "호환되는 텍스트",
  "large canvas": "대형 캔버스",
  "basic blend modes": "기본 혼합 모드",
  pixels: "픽셀",
  alpha: "알파 채널",
  "color profile": "색상 프로필",
  "animation when supported": "지원되는 애니메이션",
  "wide color": "넓은 색 영역",
  "high bit depth": "높은 비트 심도",
  paths: "경로",
  text: "텍스트",
  "basic effects": "기본 효과",
  pages: "페이지",
  "vector paths when supported": "지원되는 벡터 경로",
  "text when embedded": "포함된 텍스트",
  chapters: "챕터",
  images: "이미지",
  "reading order": "읽기 순서",
  metadata: "메타데이터",
  "page order": "페이지 순서",
  slides: "슬라이드",
  "basic shapes": "기본 도형",
  "brush tip": "브러시 팁",
  spacing: "간격",
  "basic dynamics": "기본 브러시 반응",
  size: "크기",
  opacity: "불투명도",
  pressure: "필압",
  "basic tip": "기본 팁",
  meshes: "메시",
  materials: "재질",
  textures: "텍스처",
  animation: "애니메이션",
  "character rig": "캐릭터 리그",
  expressions: "표정",
  UVs: "UV 좌표",
  "materials when supplied": "제공된 재질",
  video: "영상",
  audio: "오디오",
  timing: "타이밍",
  frames: "프레임",
  transparency: "투명도",
  "sample rate": "샘플링 주파수",
  "bit depth": "비트 심도",
  "unsupported smart filters": "지원하지 않는 스마트 필터",
  "some blend modes": "일부 혼합 모드",
  "unsupported smart objects": "지원하지 않는 스마트 오브젝트",
  "some effects": "일부 효과",
  "some private tags": "일부 비공개 태그",
  scripts: "스크립트",
  "external resources": "외부 리소스",
  "unsupported filters": "지원하지 않는 필터",
  "interactive forms": "대화형 양식",
  "some transparency effects": "일부 투명도 효과",
  "unsupported scripting": "지원하지 않는 스크립팅",
  "vendor-specific layout": "공급업체별 레이아웃",
  "unsupported metadata": "지원하지 않는 메타데이터",
  "unsupported animations": "지원하지 않는 애니메이션",
  "embedded macros": "포함된 매크로",
  "some charts": "일부 차트",
  "Photoshop-only dynamics and texture modes": "Photoshop 전용 브러시 반응과 텍스처 모드",
  "unsupported MyPaint engine behavior": "지원하지 않는 MyPaint 엔진 동작",
  "unsupported Krita engine behavior": "지원하지 않는 Krita 엔진 동작",
  "unsupported extensions": "지원하지 않는 확장 기능",
  "unsafe external resources are rejected": "안전하지 않은 외부 리소스는 허용되지 않음",
  "unsupported VRM extensions": "지원하지 않는 VRM 확장 기능",
  rigging: "리깅",
  "PBR material data": "PBR 재질 데이터",
  "original color depth": "원본 색 심도",
  [INTAKE_PAGES_REASON]: "페이지 파일(.clip)을 고르지 않음",
  [INTAKE_PAGES_GUIDANCE]: "같은 폴더의 .clip 파일을 모두 .cmc와 함께 골라 주세요.",
  [INTAKE_OTHER_REASON]: "이 화면에서는 가져오지 않는 형식",
  "Export each page as a PNG image, then import that image.": "쪽마다 PNG 이미지로 내보낸 뒤 그 이미지를 가져오세요.",
  "Save the pictures you need from the book as PNG images, then import them.": "책에서 필요한 그림을 PNG 이미지로 저장한 뒤 가져오세요.",
  "Export each slide as a PNG image, then import that image.": "슬라이드마다 PNG 이미지로 내보낸 뒤 그 이미지를 가져오세요.",
  [INTAKE_3D_GUIDANCE]: "3D 파일은 편집기의 정밀 3D 모델링 › 3D 파일 가져오기에서 열어요.",
  [INTAKE_VIDEO_REASON]: "영상 파일은 여기서 가져오지 않아요",
  [INTAKE_SOUND_REASON]: "소리 파일은 이 화면에서 가져오지 않아요",
  [INTAKE_SOUND_GUIDANCE]: "MP3·WAV 파일은 아래 ‘오디오’에서 추가해요.",
  "Keep your original .psb file. Save a copy as PSD, then import that copy.": "원본 .psb는 그대로 두고, PSD로 저장한 사본을 가져오세요.",
  "format is not supported": "지원하지 않는 형식",
  "executable content is not accepted": "실행 가능한 콘텐츠는 허용되지 않음",
  "file exceeds the import size limit": "가져오기 크기 한도 초과",
  "The original file remains linked to the import receipt.": "원본 파일은 가져오기 기록과 연결돼요.",
  "For safety, executable files cannot be imported.": "안전상의 이유로 실행 파일을 가져올 수 없어요.",
  "Split or optimize the source before importing.": "가져오기 전에 원본을 나누거나 최적화해 주세요.",
});

function importDetailLabel(value: string): string {
  if (value === STUDIO_CLIP_IMPORT_CONVERSION_NOTICE) {
    return bi(value, "Convert CLIP layers to editable Studio elements. Review what is lost before importing. Keep the original .clip file separately because it is not stored in the project.");
  }
  const known = Object.hasOwn(importDetailKo, value) ? importDetailKo[value] : undefined;
  if (known) return bi(known, value);
  const unknownExtension = "Unknown extension:";
  if (value.startsWith(unknownExtension)) {
    return `${bi("인식할 수 없는 확장자:", unknownExtension)}${value.slice(unknownExtension.length)}`;
  }
  return value;
}

/** 항목은 소문자 조각("layers")으로 들어오므로, 영어 화면에서도 칸의 첫 글자는 대문자로 시작하게 한다. */
function listLabel(values: readonly string[], fallback = ""): string {
  const label = values.length > 0 ? values.map(importDetailLabel).join(" · ") : fallback;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * Runs a truthful compatibility preview, then hands the original browser File to the existing
 * editor import owner. Files never enter localStorage or URL state and the handoff is single-use.
 */
export function StudioImportIntake({ locale }: { readonly locale: StudioImportIntakeLocale }) {
  useBilingualI18nRevision();
  const navigate = useNavigate();
  const { state } = useLocation();
  const navigation = useNavigationType();
  const { data: session, ready: ownerReady } = useSession();
  const owner = session?.user?.id ?? null;
  const ownerScope = useRef<AbortController | null>(null);
  const pwaRead = useRef<{ entry: StudioPwaInboxFile; controller: AbortController } | null>(null);
  useLayoutEffect(() => {
    const scope = new AbortController();
    ownerScope.current = scope;
    return () => {
      scope.abort();
      pwaRead.current?.controller.abort();
      pwaRead.current = null;
    };
  }, [owner, ownerReady]);
  const [selected, setSelection] = useState<Selection | null>(null);
  const [reading, setReading] = useState<StudioPwaInboxFile | null>(null);
  const [failedSelectionFile, setFailedSelectionFile] = useState<File | null>(null);
  const [feedback, setMessage] = useState("");
  const [importing, setImporting] = useState(false);
  const continuingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const reviewSummaryRef = useRef<HTMLElement | null>(null);
  const pending = useSyncExternalStore(subscribeStudioPwaInbox, getStudioPwaInboxFiles, getEmptyStudioPwaInbox);
  const canReturnToEditor = navigation === "PUSH" && ownerReady && !importing && hasStudioPwaEditorReturn(state);
  const receivedFiles = ownerReady ? pending.filter((entry): entry is StudioPwaInboxFile => (
    entry.kind === "review" && entry.scope.authUserId === owner && !entry.scope.signal.aborted
  )) : [];
  const hiddenSelection = selected?.pwaScope && (!ownerReady || selected.pwaScope.authUserId !== owner || selected.pwaScope.signal.aborted);
  const selection = hiddenSelection ? null : selected;
  const message = hiddenSelection ? "" : feedback;
  useLayoutEffect(() => {
    if (hiddenSelection) {
      setSelection(null);
      setFailedSelectionFile(null);
      setMessage("");
    }
    if (!reading) return;
    const { signal, expiresAt } = reading.scope;
    const expired = expiresAt <= Date.now() && !pending.includes(reading);
    if (!signal.aborted && !expired) return;
    const activeRead = pwaRead.current;
    if (activeRead?.entry === reading) {
      activeRead.controller.abort();
      pwaRead.current = null;
    }
    setReading(null);
    if (expired && !signal.aborted && ownerReady && reading.scope.authUserId === owner) {
      setMessage(expiredReviewMessage());
    }
  }, [hiddenSelection, reading, pending, owner, ownerReady]);
  useLayoutEffect(() => {
    if (!selection?.pwaScope || importing) return;
    reviewSummaryRef.current?.focus();
    const timer = window.setTimeout(() => {
      if (reviewSummaryRef.current?.contains(document.activeElement)) fileInputRef.current?.focus();
      setSelection(null);
      setFailedSelectionFile((failed) => failed === selection.file ? null : failed);
      setMessage(expiredReviewMessage());
    }, Math.max(0, selection.pwaScope.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [selection, importing]);

  const chooseFile = (file: File, companions: readonly File[], pwaScope?: StudioPwaImportScope) => {
    setMessage("");
    setFailedSelectionFile(null);
    try {
      const plan = planStudioImport([{
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type,
      }]);
      const planned = plan.items[0];
      if (!planned) throw new Error("Import preflight failed.");
      const item = withIntakeHandoffGuidance(planned, companions);
      setSelection(Object.freeze({ file, companions, item, ...(pwaScope ? { pwaScope } : {}) }));
    } catch (error) {
      setSelection(null);
      setMessage(error instanceof Error ? error.message : "Import preflight failed.");
    }
  };

  const selectFile = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files[0]) return;
    pwaRead.current?.controller.abort();
    pwaRead.current = null;
    setReading(null);
    const work = studioClipWorkFiles(files);
    if (files.length > 1 && work === null) {
      setSelection(null);
      setFailedSelectionFile(null);
      setMessage(bi(
        "한 번에 파일 하나만 가져와요. 여러 쪽짜리 CLIP 작품만 .cmc와 .clip 파일을 함께 고를 수 있어요.",
        "Import one file at a time. Only a multi-page CLIP work can be chosen as several files: the .cmc file and its .clip files.",
      ));
      return;
    }
    const lead = work?.find((file) => hasClipExtension(file, CLIP_WORK_EXTENSION)) ?? files[0];
    chooseFile(lead, (work ?? []).filter((file) => file !== lead));
  };

  const reviewReceivedFile = async (entry: StudioPwaInboxFile) => {
    const activeRead = pwaRead.current;
    if (!ownerReady || importing || (activeRead && getStudioPwaInboxFiles().includes(activeRead.entry))
      || !isStudioPwaImportExtension(entry.file.extension)
      || !isStudioPwaImportScopeCurrent(entry.scope, getAuthUserId())
      || !getStudioPwaInboxFiles().includes(entry)) return;
    pwaRead.current?.controller.abort();
    const operation = new AbortController();
    pwaRead.current = { entry, controller: operation };
    setReading(entry);
    setSelection(null);
    setMessage("");

    try {
      const file = await entry.file.getFile();
      if (operation.signal.aborted || !isStudioPwaImportScopeCurrent(entry.scope, getAuthUserId())
        || !removeStudioPwaInboxFile(entry)) return;
      if (file.name !== entry.file.fileName) {
        setMessage(bi("받은 파일이 바뀌었어요. 파일 선택으로 다시 열어 주세요.", "The received file changed. Use the file picker to open it again."));
        return;
      }
      chooseFile(file, [], entry.scope);
    } catch {
      if (!operation.signal.aborted && isStudioPwaImportScopeCurrent(entry.scope, getAuthUserId())
        && removeStudioPwaInboxFile(entry)) {
        setMessage(bi("받은 파일을 읽을 수 없어요. 파일 선택으로 다시 열어 주세요.", "Could not read the received file. Use the file picker to open it again."));
      }
    } finally {
      if (pwaRead.current?.controller === operation) {
        pwaRead.current = null;
        setReading(null);
      }
    }
  };

  const continueImport = async () => {
    if (
      !selection
      || selection.item.status === "blocked"
      || failedSelectionFile === selection.file
      || importing
      || continuingRef.current
    ) {
      return;
    }
    const pwaScope = selection.pwaScope;
    if (pwaScope && (!ownerReady || !isStudioPwaImportScopeCurrent(pwaScope, getAuthUserId()))) {
      setSelection(null);
      setFailedSelectionFile((failed) => failed === selection.file ? null : failed);
      setMessage(expiredReviewMessage());
      return;
    }
    continuingRef.current = true;
    try {
      if (selection.item.format === "toonstudio") {
        const pageSignal = ownerScope.current?.signal;
        if (!ownerReady || !pageSignal || pageSignal.aborted) return;
        const operation = pwaScope ? new AbortController() : undefined;
        const abortImport = () => operation?.abort();
        if (operation) {
          pageSignal.addEventListener("abort", abortImport, { once: true });
          pwaScope?.signal.addEventListener("abort", abortImport, { once: true });
        }
        const signal = operation?.signal ?? pageSignal;
        setImporting(true);
        setMessage("");
        try {
          const restored = await importStudioProjectPackage(selection.file, {
            storage: window.localStorage,
            target: window,
            authUserId: owner, signal,
          });
          if (signal.aborted) return;
          consumeStudioPwaEditorReturn(state);
          navigate(restored.href, { replace: true });
        } catch (error) {
          if (signal.aborted) return;
          setFailedSelectionFile(error instanceof StudioProjectPackageStorageError ? null : selection.file);
          setMessage(error instanceof StudioProjectPackageStorageError
            ? bi("기기 저장소에 원고를 복원하지 못했어요. 같은 파일로 다시 시도해 주세요.", "The manuscript could not be restored to this device. Try the same file again.")
            : error instanceof Error
            ? error.message
            : bi("ToonStudio 프로젝트 파일을 복원하지 못했어요.", "The ToonStudio project file could not be restored."));
        } finally {
          pageSignal.removeEventListener("abort", abortImport);
          pwaScope?.signal.removeEventListener("abort", abortImport);
          setImporting(false);
        }
        return;
      }
      try {
        const href = pwaScope
          ? registerStudioPwaImportHandoff(selection.file, selection.item.format, pwaScope, getAuthUserId()).href
          : studioImportHandoffHref(registerStudioImportHandoff(selection.file, selection.item.format, Date.now(), selection.companions));
        consumeStudioPwaEditorReturn(state);
        navigate(href);
      } catch (error) {
        setFailedSelectionFile(selection.file);
        setMessage(error instanceof Error ? error.message : "Import handoff failed.");
      }
    } finally {
      continuingRef.current = false;
    }
  };

  const selectionRejected = Boolean(selection && failedSelectionFile === selection.file);
  const canContinue = selection !== null && selection.item.status !== "blocked" && !selectionRejected
    && !importing && (selection.item.format !== "toonstudio" || ownerReady);
  const retryableStorageFailure = Boolean(message && selection?.item.format === "toonstudio" && !selectionRejected);
  const failureKind = message ? classifyStudioProjectOpenFailure(message) : null;
  const Icon = selection?.item.status === "accepted"
    ? CheckCircle2
    : selection?.item.status === "review"
      ? AlertTriangle
      : Ban;

  return (
    <section className="mt-4 min-w-0" aria-labelledby="studio-import-intake-title">
      <h2 id="studio-import-intake-title" className="sr-only">{bi("프로젝트·이미지", "Projects & images")}</h2>
      <div className="grid gap-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          {canReturnToEditor ? (
            <button
              type="button"
              onClick={() => {
                if (!continuingRef.current && consumeStudioPwaEditorReturn(state)) void navigate(-1);
              }}
              className={buttonClass({ variant: "outline", size: "lg", className: "min-h-11 gap-2" })}
            >
              <ArrowLeft size={17} aria-hidden="true" />
              {bi("원고로 돌아가기", "Return to manuscript")}
            </button>
          ) : null}
          <label className={buttonClass({
            variant: canContinue || importing ? "outline" : "solid",
            size: "lg",
            className: "min-h-14 flex-1 cursor-pointer gap-2 text-base sm:max-w-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent",
          })}>
            <FileUp size={17} aria-hidden="true" />
            {bi("파일 선택", "Choose file")}
            {/* iOS 파일 앱에서도 미등록 확장자를 선택한 뒤 동일한 호환성 검사를 거친다(모바일은 accept를 비움). */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={currentImportFileAccept()}
              aria-describedby="studio-import-intake-help"
              disabled={importing}
              className="sr-only"
              onChange={selectFile}
            />
          </label>
        </div>
        <p id="studio-import-intake-help" className="m-0 text-center text-sm text-fg-2 sm:text-start">
          {bi("원고 · PSD · CLIP · ORA · 그림", "Projects, PSD, CLIP, ORA, images")}
        </p>
      </div>

      {receivedFiles.length > 0 ? (
        <div className="mt-4 rounded-xl border border-line bg-panel p-3">
          <h3 className="text-sm font-semibold text-fg">{bi("운영체제에서 받은 파일", "Files received from your device")}</h3>
          <ul className="mt-2 space-y-2">
            {receivedFiles.map((entry) => {
              const supported = isStudioPwaImportExtension(entry.file.extension);
              return (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-all text-sm text-fg">{entry.file.fileName}</p>
                    {!supported ? (
                      <p className="mt-1 text-xs text-fg-2">
                        {bi("이 형식은 운영체제에서 바로 가져올 수 없어요. 지원 파일을 다시 선택해 주세요.", "This format cannot be imported from the operating system. Choose a supported file.")}
                      </p>
                    ) : null}
                  </div>
                  {supported ? (
                    <button
                      type="button"
                      onClick={() => { void reviewReceivedFile(entry); }}
                      disabled={importing || (reading !== null && receivedFiles.includes(reading))}
                      className={buttonClass({ size: "sm", className: "min-h-11" })}
                    >
                      {reading === entry ? bi("읽는 중…", "Reading…") : bi("파일 검토", "Review file")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      if (reading === entry) {
                        pwaRead.current?.controller.abort();
                        pwaRead.current = null;
                        setReading(null);
                      }
                      removeStudioPwaInboxFile(entry);
                      fileInputRef.current?.focus();
                    }}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                  >
                    {bi("닫기", "Dismiss")}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {selection ? (
        <ImportCompatibilityVisualBar
          item={selection?.item ?? null}
          rejected={selectionRejected}
        />
      ) : null}

      <PageExtra>
        <details className="mt-3 text-xs leading-5 text-fg-2">
          <summary className="min-h-12 cursor-pointer content-center font-semibold">{bi("지원 파일 형식", "Supported file formats")}</summary>
          <p>{bi("ToonStudio 프로젝트(.toonstudio), 아카이브(.toonproject.zip), JSON, PSD, CLIP, ORA, CBZ, 브러시 팩과 이미지 파일을 확인할 수 있어요. 실제 보존 내용과 제한은 파일을 선택한 뒤 표시돼요. 여러 쪽짜리 CLIP 작품은 .cmc와 같은 폴더의 .clip 파일을 모두 함께 선택해 주세요.", "You can preview ToonStudio projects (.toonstudio), archives (.toonproject.zip), JSON, PSD, CLIP, ORA, CBZ, brush packs and image files. Preservation details and limitations appear after you select a file. For a multi-page CLIP work, choose the .cmc file together with all the .clip files in its folder.")}</p>
        </details>
      </PageExtra>

      {selection ? (
        <article ref={reviewSummaryRef} tabIndex={selection.pwaScope ? -1 : undefined} className="mt-5 rounded-2xl border border-line bg-panel/55 p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn(
                  "inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-bold",
                  selectionRejected
                    ? "border-danger/35 bg-danger/10 text-danger"
                    : statusClasses(selection.item.status),
                )}>
                  <Icon size={14} aria-hidden="true" />
                  {selectionRejected
                    ? bi("열기 차단됨", "Open blocked")
                    : statusLabel(selection.item.status, locale)}
                </span>
                <strong className="truncate text-sm text-fg">{selection.file.name}</strong>
                {selection.companions.length > 0 ? (
                  <span className="text-xs text-fg-2">{bi(`외 ${selection.companions.length}개`, `and ${selection.companions.length} more`)}</span>
                ) : null}
                <span className="text-xs uppercase text-fg-3">{selection.item.format}</span>
              </div>
              <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="font-bold text-fg-2">{bi("보존", "Preserved")}</dt>
                  <dd className="mt-1 leading-5 text-fg-3">
                    {listLabel(selection.item.preservedFeatures, bi("보존 항목 없음", "No preserved features"))}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold text-fg-2">{bi("변환·손실", "Conversion and loss")}</dt>
                  <dd className="mt-1 leading-5 text-fg-3">
                    {listLabel(selection.item.losses, bi("알려진 손실 없음", "No known loss"))}
                  </dd>
                </div>
              </dl>
              {selection.item.warnings.length > 0 ? (
                <p className="mt-3 rounded-lg border border-warning/30 bg-warning-soft/10 px-3 py-2 text-xs leading-5 text-warning">
                  {listLabel(selection.item.warnings)}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                disabled={!canContinue}
                onClick={() => { void continueImport(); }}
                className={buttonClass({ variant: canContinue || importing ? "solid" : "outline", className: "shrink-0 gap-2" })}
              >
                {importing
                  ? bi("프로젝트 복원 중…", "Restoring project…")
                  : selection.item.format === "toonstudio"
                    ? bi("프로젝트 복원", "Restore project")
                    : selection.pwaScope
                      ? bi("새 작업으로 열기", "Open as new work")
                      : bi("편집기에서 가져오기", "Import in editor")}
                <FileUp size={15} aria-hidden="true" />
              </button>
              {selection.pwaScope ? (
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => {
                    setSelection(null);
                    setMessage("");
                    fileInputRef.current?.focus();
                  }}
                  className={buttonClass({ variant: "outline", className: "min-h-11" })}
                >
                  {bi("검토 취소", "Cancel review")}
                </button>
              ) : null}
            </div>
          </div>
        </article>
      ) : null}

      {message ? (
        <div
          data-studio-import-failure-recovery={retryableStorageFailure ? "device-storage" : failureKind ?? "invalid-format"}
          className="mt-4 rounded-2xl border border-danger/35 bg-danger-soft/15 p-4 text-xs text-danger"
          role="alert"
        >
          <p className="font-semibold leading-5">{message}</p>
          <p className="mt-1.5 leading-5 text-fg-2">
            {retryableStorageFailure
              ? bi("저장 공간을 확인하거나 같은 원고를 연 다른 탭을 닫은 뒤 ‘프로젝트 복원’을 눌러 주세요.", "Check device storage or close other tabs editing the manuscript, then choose Restore project.")
              : failureKind === "incompatible-version"
              ? bi(
                  "기존에 저장된 내 작업과 원고는 변경되지 않았어요. 현재 빌드가 지원하는 호환 버전 파일이나 .toonproject.zip 아카이브를 선택해 열어 주세요.",
                  "Your saved projects and manuscripts remain untouched. Choose a compatible file version or a .toonproject.zip archive.",
                )
              : failureKind === "missing-resource"
                ? bi(
                    "기존에 저장된 내 작업과 원고는 변경되지 않았어요. 원고 스냅샷과 첨부 리소스가 모두 포함된 .toonproject.zip 아카이브 또는 정상 백업 파일을 선택해 주세요.",
                    "Your saved projects and manuscripts remain untouched. Select a .toonproject.zip archive or complete backup containing all snapshots and linked resources.",
                  )
                : bi(
                    "기존에 저장된 내 작업과 원고는 변경되지 않았어요. 다른 호환 파일을 다시 선택하거나 내 작업에서 기존 원고를 열어 이어서 작업할 수 있어요.",
                    "Your saved projects and manuscripts remain untouched. Choose another compatible file or open an existing project from My Works.",
                  )}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className={buttonClass({ variant: "outline", size: "sm", className: "gap-1.5" })}
            >
              <FileUp size={14} aria-hidden="true" />
              {bi("다른 호환 파일 선택", "Choose compatible file")}
            </button>
            <Link
              to="/studio"
              className={buttonClass({ variant: "ghost", size: "sm", className: "gap-1.5 border border-line bg-card" })}
            >
              <FolderOpen size={14} aria-hidden="true" />
              {bi("내 작업 열기", "Open My Works")}
            </Link>
            <Link
              to="/studio/new"
              className={buttonClass({ variant: "ghost", size: "sm", className: "gap-1.5 border border-line bg-card" })}
            >
              <Plus size={14} aria-hidden="true" />
              {bi("새 작품 시작", "Start new work")}
            </Link>
          </div>
        </div>
      ) : null}
    </section>
  );
}
