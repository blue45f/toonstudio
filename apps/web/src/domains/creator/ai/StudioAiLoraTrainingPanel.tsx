/**
 * 캐릭터·화풍 LoRA 학습 패널 — fal.ai BYOK.
 *
 * 이 패널이 하는 일:
 * 1. 사용자가 고른 참조 이미지 묶음(캔버스에서 선택한 이미지들)을 zip으로 묶어
 *    본인 fal 계정에 학습 잡을 제출한다. 제출이 성공하는 순간부터 과금은
 *    사용자 본인의 fal 계정에 발생하므로, 시작 버튼 위에 그 사실을 명시한다.
 * 2. 잡 상태는 fal 큐 API의 실제 응답으로만 갱신한다(자동 새로고침 15초 +
 *    수동 새로고침). 진행률 흉내·가짜 완료 표시는 없다.
 * 3. 학습이 끝나면 산출 LoRA 파일이 그 캐릭터에 연결된 것으로 기록되고,
 *    아래 생성 섹션에서 그 모델로 이미지를 만들어 캔버스에 넣을 수 있다.
 *
 * 키가 없으면 전체가 비활성으로 표시되고, 완료된 학습 모델이 없으면 위쪽의
 * 기존 참조 이미지 방식(캐릭터 일관성 패널)으로 안내한다 — 폴백은 기존 흐름이
 * 그대로 담당한다.
 */

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ImagePlus, Layers, Loader2, Play, Compass, TriangleAlert, X } from "lucide-react";

import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { STUDIO_LORA_TRAINING_COPY } from "./studio-lora-training-i18n";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { saveAcceptedIllustrationGeneration } from "../illustration/illustration-fal-receipts";
import { StudioAiConnectionBadge } from "./StudioAiConnectionBadge";
import { StudioLoraJobList } from "./StudioLoraJobList";
import { useStudioLoraJobs } from "./use-studio-lora-jobs";
import { currentStudioLoraAccountScope } from "./studio-lora-job-scope";
import { cancelStudioFalJob, FAL_LORA_GENERATION_MODEL_ID, generateStudioLoraImage, loadStudioFalApiKey,
  type FalQueueSubmission, type StudioLoraClientDeps } from "./studio-lora-fal";
import {
  buildStudioLoraGenerationPrompt, DEFAULT_STUDIO_ARTIST_STYLE_TRAIT, isUsableStudioLoraModel,
  STUDIO_ARTIST_LINE_WEIGHT_LABELS, STUDIO_ARTIST_PALETTE_MOOD_LABELS, STUDIO_ARTIST_SHADING_MODE_LABELS,
  studioLoraArchiveEntryFromDataUrl, suggestStudioLoraTriggerWord, validateStudioStyleTrainingDataset,
  STUDIO_LORA_MAX_TRAINING_IMAGES, STUDIO_LORA_MIN_TRAINING_IMAGES,
  type StudioArtistLineWeight, type StudioArtistPaletteMood, type StudioArtistShadingMode, type StudioLoraJobKind,
} from "./studio-lora-training";

const ReceiptPanel = lazyRetry(
  () =>
    import("../illustration/IllustrationReceiptPanel").then(module => ({ default: module.IllustrationReceiptPanel })),
  "IllustrationReceiptPanel",
);

function text(source: string): string {
  return translateCurrentStaticSourceText("domains.creator.ai.StudioAiLoraTrainingPanel", "ko", source);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error(text("파일을 읽지 못했어요.")));
    reader.readAsDataURL(blob);
  });
}

interface StudioAiLoraTrainingPanelBaseProps {
  /** 캔버스에서 현재 선택된 이미지의 data URL — 학습 세트에 담을 수 있다. */
  readonly selectedImageSrc: string | null;
  /** 테스트에서 목 fetch 등을 주입할 때만 쓴다. */
  readonly clientDeps?: StudioLoraClientDeps;
}

export type StudioAiLoraTrainingPanelProps = StudioAiLoraTrainingPanelBaseProps & (
  | { readonly trainingOnly: true; readonly onInsertImage?: never }
  | { readonly trainingOnly?: false; readonly onInsertImage: (dataUrl: string, width: number, height: number) => void }
);

export function StudioAiLoraTrainingPanel({
  selectedImageSrc,
  onInsertImage,
  clientDeps,
  trainingOnly = false,
}: StudioAiLoraTrainingPanelProps) {
  const deps = useMemo<StudioLoraClientDeps>(() => clientDeps ?? {}, [clientDeps]);
  const bt = useBilingual("StudioAiLoraTrainingPanel");
  const copy = STUDIO_LORA_TRAINING_COPY[useI18n((state) => state.lang.startsWith("ko") ? "ko" : "en")];
  const training = useStudioLoraJobs(deps);
  const { jobs, configured, scope, manager } = training;
  const activeManager = useRef<typeof manager | null>(manager);
  useLayoutEffect(() => {
    activeManager.current = manager;
    return () => {
      if (activeManager.current === manager) activeManager.current = null;
    };
  }, [manager]);
  const [characterLabel, setCharacterLabel] = useState("");
  const [triggerWord, setTriggerWord] = useState("");
  const [triggerEdited, setTriggerEdited] = useState(false);
  const [kind, setKind] = useState<StudioLoraJobKind>("character");
  const [lineWeight, setLineWeight] = useState<StudioArtistLineWeight>(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.lineWeight);
  const [shadingMode, setShadingMode] = useState<StudioArtistShadingMode>(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.shadingMode);
  const [paletteMood, setPaletteMood] = useState<StudioArtistPaletteMood>(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.paletteMood);
  const [artistOwnershipConfirmed, setArtistOwnershipConfirmed] = useState(false);
  const [trainingImages, setTrainingImages] = useState<readonly string[]>([]);
  const [generationBusy, setGenerationBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [restoreId, setRestoreId] = useState("");
  const [generationJobId, setGenerationJobId] = useState("");
  const [generationPrompt, setGenerationPrompt] = useState("");
  const [generated, setGenerated] = useState<{ url: string; width: number; height: number; fingerprint: string } | null>(null);
  const busy = training.busy ? "training" : generationBusy ? "generation" : null;
  const operation = useRef<AbortController | null>(null);
  const acceptedGeneration = useRef<{ submission: FalQueueSubmission; apiKey: string } | null>(null);
  const completedJobs = useMemo(() => jobs.filter(isUsableStudioLoraModel), [jobs]);
  const generationJob = completedJobs.find((job) => job.id === generationJobId) ?? completedJobs[0] ?? null;
  const fingerprint = JSON.stringify([scope, generationJob?.id, generationJob?.loraFileUrl, generationPrompt]);
  const currentFingerprint = useRef(fingerprint);
  useLayoutEffect(() => { currentFingerprint.current = fingerprint; }, [fingerprint]);
  const visibleGenerated = generated?.fingerprint === fingerprint ? generated : null;
  const datasetValidation = useMemo(() => validateStudioStyleTrainingDataset({ images: trainingImages, kind, artistOwnershipConfirmed }), [trainingImages, kind, artistOwnershipConfirmed]);

  useLayoutEffect(() => {
    setCharacterLabel(""); setTriggerWord(""); setTriggerEdited(false); setKind("character");
    setLineWeight(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.lineWeight);
    setShadingMode(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.shadingMode);
    setPaletteMood(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.paletteMood);
    setArtistOwnershipConfirmed(false); setTrainingImages([]); setRestoreId("");
    setGenerationJobId(""); setGenerationPrompt(""); setError(null); setNotice(null);
    setGenerated(null); setGenerationBusy(false);
    return () => {
      operation.current?.abort(); operation.current = null; acceptedGeneration.current = null;
    };
  }, [scope]);

  const stopGeneration = async () => {
    operation.current?.abort(); operation.current = null; setGenerationBusy(false);
    const accepted = acceptedGeneration.current; acceptedGeneration.current = null;
    if (!accepted || activeManager.current !== manager || currentStudioLoraAccountScope() !== scope) return;
    const stopped = await cancelStudioFalJob(deps, accepted.apiKey, {
      modelId: FAL_LORA_GENERATION_MODEL_ID, requestId: accepted.submission.requestId, cancelUrl: accepted.submission.cancelUrl,
    });
    if (activeManager.current !== manager || currentStudioLoraAccountScope() !== scope) return;
    setNotice(stopped.ok && stopped.data === "cancelled"
      ? bt("fal 대기열에서 생성 요청을 취소했어요.", "Cancelled the generation request in the fal queue.")
      : bt("결과 대기를 중지했어요. 실행 중인 생성은 완료되거나 요금이 발생할 수 있어요.", "Stopped waiting. A running generation may still finish or incur charges."));
  };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (training.busy) manager.stopWaiting();
      if (operation.current) void stopGeneration();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  });

  const handleLabelChange = (value: string) => {
    setCharacterLabel(value);
    if (!triggerEdited) setTriggerWord(suggestStudioLoraTriggerWord(value));
  };

  const addSelectedImage = () => {
    setError(null);
    if (!selectedImageSrc) {
      setError(text("먼저 캔버스에서 학습에 쓸 이미지를 선택해 주세요."));
      return;
    }
    if (!studioLoraArchiveEntryFromDataUrl(selectedImageSrc, 0)) {
      setError(text("선택한 이미지는 학습에 쓸 수 없는 형식이에요(PNG, JPEG, WebP만 가능)."));
      return;
    }
    if (trainingImages.includes(selectedImageSrc)) {
      setError(text("이미 학습 세트에 담긴 이미지예요."));
      return;
    }
    if (trainingImages.length >= STUDIO_LORA_MAX_TRAINING_IMAGES) {
      setError(text(`학습 이미지는 최대 ${STUDIO_LORA_MAX_TRAINING_IMAGES}장까지 담을 수 있어요.`));
      return;
    }
    setTrainingImages((prev) => [...prev, selectedImageSrc]);
  };

  const startTraining = async () => {
    setError(null); setNotice(null);
    const accepted = await manager.start({ characterLabel, triggerWord, kind, images: trainingImages,
      artistOwnershipConfirmed, styleTraits: kind === "style" ? { lineWeight, shadingMode, paletteMood, artistAttribution: characterLabel } : null });
    if (accepted && activeManager.current === manager && currentStudioLoraAccountScope() === scope) {
      setTrainingImages([]);
      setNotice(bt("학습을 접수했어요. 저장된 요청 ID로 상태를 확인하며, 화면을 다시 열어도 새 학습을 자동 접수하지 않아요.", "Training was submitted. Its saved request ID is used for status checks; reopening this panel does not submit training again."));
    }
  };

  const runGeneration = async () => {
    if (trainingOnly || !generationJob?.loraFileUrl || !isUsableStudioLoraModel(generationJob) || !scope
      || currentStudioLoraAccountScope() !== scope || operation.current) return;
    const prompt = buildStudioLoraGenerationPrompt(generationJob, generationPrompt);
    if (!prompt) { setError(text("만들 장면을 프롬프트로 입력해 주세요.")); return; }
    setError(null); setNotice(null); setGenerated(null); setGenerationBusy(true);
    const controller = new AbortController(); operation.current = controller; acceptedGeneration.current = null;
    const requestFingerprint = fingerprint;
    const apiKey = loadStudioFalApiKey();
    const actorId = getAuthUserId();
    try {
      const result = await generateStudioLoraImage({ ...deps, signal: controller.signal }, apiKey, {
        prompt, loraFileUrl: generationJob.loraFileUrl,
      }, { onSubmitted: (submission) => {
        if (operation.current === controller) acceptedGeneration.current = { submission, apiKey };
        if (actorId) {
          try { saveAcceptedIllustrationGeneration(actorId, scope, submission.requestId, requestFingerprint); }
          catch {
            if (operation.current === controller && currentStudioLoraAccountScope() === scope) {
              setNotice(bt("생성은 접수됐지만 기기에 기록을 저장하지 못했어요. fal 요청 ID", "Generation was accepted, but its receipt could not be saved. fal request ID") + " " + submission.requestId);
            }
          }
        }
      } });
      if (controller.signal.aborted || operation.current !== controller || currentFingerprint.current !== requestFingerprint || currentStudioLoraAccountScope() !== scope) return;
      if (!result.ok) { setError(result.error); return; }
      setGenerated({ url: result.data.imageUrl, width: result.data.width ?? 1024, height: result.data.height ?? 1024, fingerprint: requestFingerprint });
    } finally { if (operation.current === controller) { operation.current = null; setGenerationBusy(false); } }
  };

  const insertGenerated = async () => {
    if (trainingOnly || !onInsertImage || !visibleGenerated || currentStudioLoraAccountScope() !== scope || operation.current) return;
    const result = visibleGenerated;
    const controller = new AbortController(); operation.current = controller; setGenerationBusy(true); setError(null);
    try {
      const response = await (deps.fetchImpl ?? fetch)(result.url, { signal: controller.signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      if (!blob.size || blob.size > 12 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(blob.type)) throw new Error(bt("생성 이미지의 형식이나 크기를 확인하지 못했어요.", "The generated image format or size could not be verified."));
      const dataUrl = await blobToDataUrl(blob);
      if (controller.signal.aborted || operation.current !== controller || currentFingerprint.current !== result.fingerprint || currentStudioLoraAccountScope() !== scope) return;
      onInsertImage(dataUrl, result.width, result.height);
      setNotice(text("생성 이미지를 캔버스에 추가했어요."));
    } catch (cause) {
      if (!controller.signal.aborted && operation.current === controller) setError(cause instanceof Error ? cause.message : bt("이미지를 불러오지 못했어요.", "Could not load the generated image."));
    } finally { if (operation.current === controller) { operation.current = null; setGenerationBusy(false); } }
  };

  return (
    <section
      aria-label={text("캐릭터·화풍 학습 (LoRA)")}
      className="mt-3 min-w-0 [word-break:keep-all] rounded-2xl border border-line bg-panel/50 p-3"
      data-testid="studio-lora-training-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="flex items-center gap-1.5 text-[12px] font-bold text-fg">
            <Layers className="h-3.5 w-3.5 text-accent" aria-hidden />
            {text("캐릭터·화풍 학습 (LoRA)")}
          </h4>
          <StudioAiConnectionBadge configured={configured} className="mt-1" />
          <p className="mt-1 text-xs leading-5 text-fg-3">
            {text(
              "참조 이미지를 몇 장 모아 학습시키면, 그 캐릭터·화풍을 부를 수 있는 나만의 모델이 돼요. 학습과 생성은 본인의 fal.ai 키로 실행돼요.",
            )}
          </p>
        </div>
      </div>

      {!configured ? (
        <div className="mt-3 rounded-xl border border-dashed border-line bg-panel px-3 py-3">
          <p className="flex items-start gap-1.5 text-xs leading-5 text-fg-2" role="status">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
            {text(
              "fal.ai 키가 없어 학습 기능이 꺼져 있어요. 키가 없을 때는 위쪽 참조 이미지 방식(캐릭터 일관성)이 그대로 동작해요.",
            )}
          </p>
          <p className="mt-2 text-xs leading-5 text-fg-2">{copy.presets}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Link
              to="/settings/api-keys"
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-3 text-[12px] font-bold text-on-accent transition hover:bg-accent-2"
            >
              {text("통합 API 키 설정에서 fal.ai 키 등록하기")}
            </Link>

          </div>
        </div>
      ) : (
        <>
          <fieldset disabled={busy !== null} className="mt-3 grid min-w-0 gap-2">
            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              {text("캐릭터(또는 화풍) 이름")}
              <input
                value={characterLabel}
                onChange={(event) => handleLabelChange(event.target.value)}
                placeholder={text("예: 주인공 하루")}
                className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-[12px] text-fg outline-none focus:border-accent"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              {text("트리거 워드 (생성할 때 이 단어로 불러요)")}
              <input
                value={triggerWord}
                onChange={(event) => {
                  setTriggerEdited(true);
                  setTriggerWord(event.target.value);
                }}
                className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-[12px] text-fg outline-none focus:border-accent"
              />
            </label>
            <div className="flex gap-1.5" role="group" aria-label={text("학습 종류")}>
              {(
                [
                  { value: "character", label: "캐릭터 학습" },
                  { value: "style", label: "화풍 학습" },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setKind(option.value)}
                  aria-pressed={kind === option.value}
                  className={`min-h-11 flex-1 rounded-lg border px-2 text-[12px] font-bold transition ${
                    kind === option.value
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-accent"
                  }`}
                >
                  {text(option.label)}
                </button>
              ))}
            </div>
            {kind === "style" ? (
              <div className="grid gap-2 rounded-xl border border-line bg-panel px-2.5 py-2 text-xs">
                <span className="font-bold text-fg">
                  {text("작가 그림체 특성 프로필 (스토리보드·작화 생성에 반영)")}
                </span>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  <label className="grid gap-0.5 text-fg-2">
                    {text("선화 굵기·터치")}
                    <select
                      aria-label={text("선화 굵기·터치")}
                      value={lineWeight}
                      onChange={(e) => setLineWeight(e.target.value as StudioArtistLineWeight)}
                      className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                    >
                      {(Object.keys(STUDIO_ARTIST_LINE_WEIGHT_LABELS) as StudioArtistLineWeight[]).map(
                        (key) => (
                          <option key={key} value={key}>
                            {STUDIO_ARTIST_LINE_WEIGHT_LABELS[key]}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="grid gap-0.5 text-fg-2">
                    {text("채색·명암 방식")}
                    <select
                      aria-label={text("채색·명암 방식")}
                      value={shadingMode}
                      onChange={(e) => setShadingMode(e.target.value as StudioArtistShadingMode)}
                      className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                    >
                      {(Object.keys(STUDIO_ARTIST_SHADING_MODE_LABELS) as StudioArtistShadingMode[]).map(
                        (key) => (
                          <option key={key} value={key}>
                            {STUDIO_ARTIST_SHADING_MODE_LABELS[key]}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="grid gap-0.5 text-fg-2">
                    {text("색감 무드")}
                    <select
                      aria-label={text("색감 무드")}
                      value={paletteMood}
                      onChange={(e) => setPaletteMood(e.target.value as StudioArtistPaletteMood)}
                      className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                    >
                      {(Object.keys(STUDIO_ARTIST_PALETTE_MOOD_LABELS) as StudioArtistPaletteMood[]).map(
                        (key) => (
                          <option key={key} value={key}>
                            {STUDIO_ARTIST_PALETTE_MOOD_LABELS[key]}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                </div>
                <label className="flex min-h-11 items-center gap-1.5 text-xs text-fg-2">
                  <input
                    type="checkbox"
                    checked={artistOwnershipConfirmed}
                    onChange={(e) => setArtistOwnershipConfirmed(e.target.checked)}
                    className="h-11 w-11 shrink-0 accent-accent"
                  />
                  {text("본인 창작 그림체 데이터(또는 학습 허락을 받은 원고)임을 확인해요")}
                </label>
              </div>
            ) : null}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg-2">
                  {text(`학습 이미지 ${trainingImages.length}장 (최소 ${STUDIO_LORA_MIN_TRAINING_IMAGES}장)`)}
                </span>
                <button
                  type="button"
                  onClick={addSelectedImage}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-bold text-fg transition hover:border-accent"
                >
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden />
                  {text("선택한 이미지 담기")}
                </button>
              </div>
              <p className="mt-1 text-xs leading-4 text-fg-3" data-testid="lora-dataset-coaching">
                {text(datasetValidation.coachingTip)}
              </p>
              {trainingImages.length > 0 ? (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {trainingImages.map((src, index) => (
                    <li key={`${index}-${src.slice(0, 32)}`} className="grid w-16 gap-1">
                      <img
                        src={src}
                        alt={text(`학습 이미지 ${index + 1}`)}
                        className="h-16 w-16 rounded-lg border border-line object-cover"
                      />
                      <button
                        type="button"
                        aria-label={text(`학습 이미지 ${index + 1} 빼기`)}
                        onClick={() =>
                          setTrainingImages((prev) => prev.filter((_, i) => i !== index))
                        }
                        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-line text-fg"
                      >
                        <X className="h-3 w-3" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <p className="flex items-start gap-1.5 rounded-lg bg-warning-soft px-2.5 py-2 text-xs leading-5 text-fg-2">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
              {text(
                "학습을 시작하면 본인의 fal 계정에 학습 요금이 청구돼요. 요금은 fal 모델 페이지에서 확인해 주세요.",
              )}
            </p>
            <button
              type="button"
              onClick={() => void startTraining()}
              disabled={busy !== null}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-[12px] font-bold text-on-accent transition hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === "training" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Play className="h-4 w-4" aria-hidden />
              )}
              {text("학습 시작 (fal에 접수)")}
            </button>
            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              {bt("기존 fal 학습 요청 ID", "Existing fal training request ID")}
              <input value={restoreId} onChange={(event) => setRestoreId(event.target.value)} className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-3 text-sm text-fg" />
            </label>
            <button type="button" disabled={!restoreId.trim()} className="min-h-11 rounded-lg border border-line px-3 text-xs font-bold text-fg" onClick={() => void manager.restoreRequest(restoreId.trim(), { characterLabel, triggerWord, kind, styleTraits: kind === "style" ? { lineWeight, shadingMode, paletteMood } : null })}>
              {bt("기존 학습 불러오기 (새 과금 요청 없음)", "Restore training (no new paid submission)")}
            </button>
          </fieldset>

          <p className="mt-2 text-xs leading-5 text-fg-2">{bt("작업은 현재 ToonStudio 계정과 fal 키에 연결해 기기에 저장해요. 키를 다시 연결하면 접수된 작업을 조회해요. 개인 Creator Runtime 학습은 아직 연결하지 않았어요.", "Job records are stored on this device for the current ToonStudio account and fal key. Reconnect that key to check accepted jobs. Personal Creator Runtime training is not connected yet.")}</p>
          <StudioLoraJobList jobs={jobs} onRefresh={manager.refresh} onCancel={manager.cancel} onRecover={manager.recover} onRemove={manager.remove}
            {...(trainingOnly ? {} : { onSelect: setGenerationJobId })} />

          {trainingOnly ? <p className="mt-3 text-xs leading-5 text-fg-2" role="status">
            {bt("완료한 모델은 위 생성 모델에서 선택한 뒤 작화 실행으로 사용할 수 있어요.", "Select a completed model above, then run an illustration tool to use it.")}
          </p> : <div className="mt-3 border-t border-line pt-3">
            <h5 className="flex items-center gap-1.5 text-[12px] font-bold text-fg">
              <Compass className="h-3.5 w-3.5 text-accent" aria-hidden />
              {text("학습 모델로 생성")}
            </h5>
            {scope && getAuthUserId() && <Suspense fallback={null}>
              <ReceiptPanel key={fingerprint} locked={busy !== null} />
            </Suspense>}
            {completedJobs.length === 0 ? (
              <p className="mt-1 text-xs leading-5 text-fg-3" role="status">
                {text(
                  "아직 학습이 완료된 모델이 없어요. 그전까지는 위쪽 캐릭터 일관성(참조 이미지 방식)으로 생성할 수 있어요.",
                )}
              </p>
            ) : (
              <div className="mt-2 grid gap-2">
                <label className="grid gap-1 text-xs font-semibold text-fg-2">
                  {text("사용할 학습 모델")}
                  <select
                    disabled={busy !== null}
                    value={generationJob?.id ?? ""}
                    onChange={(event) => setGenerationJobId(event.target.value)}
                    className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-[12px] text-fg outline-none focus:border-accent"
                  >
                    {completedJobs.map((job) => (
                      <option key={job.id} value={job.id}>
                        {job.characterLabel} ({job.triggerWord})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-semibold text-fg-2">
                  {text("만들 장면")}
                  <input
                    disabled={busy !== null}
                    value={generationPrompt}
                    onChange={(event) => setGenerationPrompt(event.target.value)}
                    placeholder={text("예: 비 오는 골목에서 우산을 쓰고 서 있는 모습")}
                    className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-[12px] text-fg outline-none focus:border-accent"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void runGeneration()}
                  disabled={busy !== null}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-[12px] font-bold text-on-accent transition hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === "generation" ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Compass className="h-4 w-4" aria-hidden />
                  )}
                  {text("학습 모델로 생성 (fal 과금)")}
                </button>
                {generationBusy ? <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-xs font-bold text-fg" onClick={() => void stopGeneration()}>{bt("생성 취소 요청", "Request generation cancellation")}</button> : null}
                {visibleGenerated ? (
                  <div className="grid gap-2">
                    <img
                      src={visibleGenerated.url}
                      onError={() => { setGenerated(null); setError(bt("생성 이미지를 해독하지 못했어요.", "The generated image could not be decoded.")); }}
                      alt={text("학습 모델 생성 결과")}
                      className="w-full rounded-xl border border-line object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => void insertGenerated()}
                      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-accent px-3 text-[12px] font-bold text-accent transition hover:bg-accent-soft"
                    >
                      {text("캔버스에 추가")}
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </div>}
        </>
      )}

      {error || training.error ? (
        <p className="mt-2 text-xs font-semibold leading-5 text-danger" role="alert">
          {error ?? training.error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-2 text-xs leading-5 text-fg-2" role="status" aria-live="polite">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
