/**
 * 1클릭 웹툰 자동완성 카드 — Calm Atelier 톤으로 한 줄 기획안(또는 4종 장르 칩)에서
 * 컷·대사·효과음·카메라·3D 배경·조명 DNA·스크롤 호흡을 즉시 완성하고 캔버스에 한 번에 배치한다.
 */
import { ArrowRight, Camera, Layers, LoaderCircle, Compass, SunMedium, Undo2, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CameraAngleDiagramSvg } from "../components/StudioShotAngleVisualGuide";
import type { StudioCharacterBibleEntry } from "../studio-character-bible";
import { completeAutomaticFreeText, studioServerAiProviderLabel } from "../workspace/server-ai-client";
import { admitStudioWriterRoomDocument, type StudioWriterRoomDocument } from "../studio-writer-room";
import type { StudioWriterRoomCanvasPlanSummary } from "../StudioWriterRoomReviewSurfaces";
import { enqueueWriterRoomKoreanEditorialSuggestions } from "./scrivenings-korean-editorial-bridge";
import {
  AUTOPILOT_CAMERA_LABELS, AUTOPILOT_LIGHTING_LABELS, buildAutopilotAiPrompt, buildWriterRoomDocumentFromAutopilotPacket,
  generateOneClickAutopilotPacket, mergeAutopilotAiEnhancement, ONE_CLICK_AUTOPILOT_CUT_COUNTS,
  ONE_CLICK_AUTOPILOT_STARTERS, type AutopilotCameraPreset, type AutopilotCutCount, type AutopilotEpisodePacket,
  type AutopilotGenreId, type AutopilotStarterPreset,
} from "./studio-one-click-autopilot";

const AUTOPILOT_ANGLE_DIAGRAM_IDS: Readonly<Record<AutopilotCameraPreset, string>> = {
  "eye-level": "eye-level",
  "high-angle": "high",
  "low-angle": "low",
  "dutch-angle": "dutch",
  "over-the-shoulder": "over-shoulder",
};

const AUTOPILOT_ANGLE_GUIDE_ITEMS: readonly { readonly preset: AutopilotCameraPreset; readonly caption: string }[] = [
  { preset: "eye-level", caption: "평범·대화" },
  { preset: "high-angle", caption: "위축·상황" },
  { preset: "low-angle", caption: "위엄·압박" },
  { preset: "dutch-angle", caption: "불안·충격" },
  { preset: "over-the-shoulder", caption: "시선·대치" },
];

export interface StudioOneClickAutopilotCardProps {
  readonly document: StudioWriterRoomDocument;
  readonly characters: readonly StudioCharacterBibleEntry[];
  readonly onApplyDocument: (document: StudioWriterRoomDocument) => void;
  readonly canvasPlan?: StudioWriterRoomCanvasPlanSummary;
  readonly onApplyCanvasPlan?: () => void | Promise<void>;
  readonly canvasApplyBusy?: boolean;
  readonly onError?: (message: string | null) => void;
  readonly enhanceWithAi?: (
    packet: AutopilotEpisodePacket,
  ) => Promise<{ content: string; providerLabel?: string } | null>;
}

const TACTILE =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const PRIMARY_BTN = `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-2 disabled:cursor-wait disabled:opacity-55 ${FOCUS_RING} ${TACTILE}`;

export function StudioOneClickAutopilotCard({
  document,
  characters,
  onApplyDocument,
  canvasPlan,
  onApplyCanvasPlan,
  canvasApplyBusy = false,
  onError,
  enhanceWithAi,
}: StudioOneClickAutopilotCardProps) {
  const [premise, setPremise] = useState(() => document.stages.premise.text);
  const [selectedGenreId, setSelectedGenreId] = useState<AutopilotGenreId | undefined>(undefined);
  const [cutCount, setCutCount] = useState<AutopilotCutCount>(6);
  const [useFreeAiEnhance, setUseFreeAiEnhance] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [placingCanvas, setPlacingCanvas] = useState(false);
  const [queuedCanvasApply, setQueuedCanvasApply] = useState(false);
  const [packet, setPacket] = useState<AutopilotEpisodePacket | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [previousDocument, setPreviousDocument] = useState<StudioWriterRoomDocument | null>(null);
  const lastAdmittedDocumentRef = useRef<StudioWriterRoomDocument | null>(null);

  useEffect(() => {
    if (!queuedCanvasApply || !canvasPlan?.canApply || !onApplyCanvasPlan) return;
    setQueuedCanvasApply(false);
    setPlacingCanvas(true);
    void Promise.resolve(onApplyCanvasPlan())
      .then(() => setStatusNotice(
        packet ? `캔버스에 ${packet.cutCount}컷·말풍선·3D 연출 노트를 한 번에 배치했어요.` : "캔버스에 자동완성 콘티를 배치했어요.",
      ))
      .catch((cause) => onError?.(cause instanceof Error ? cause.message : "캔버스 배치 중 문제가 생겼어요."))
      .finally(() => setPlacingCanvas(false));
  }, [canvasPlan?.canApply, onApplyCanvasPlan, onError, packet, queuedCanvasApply]);

  const selectStarter = (starter: AutopilotStarterPreset) => {
    setPremise(starter.premise);
    setSelectedGenreId(starter.genreId);
    setStatusNotice(null);
  };

  const commitPacketToWriterRoom = (nextPacket: AutopilotEpisodePacket): StudioWriterRoomDocument | null => {
    const builtDoc = buildWriterRoomDocumentFromAutopilotPacket(document, nextPacket, characters);
    const receipt = admitStudioWriterRoomDocument(builtDoc, document);
    if (receipt.kind === "rejected") {
      onError?.("자동완성 콘티가 저장 예산을 초과해 반영하지 않았어요.");
      return null;
    }
    if (!previousDocument && (document.stages["panel-plan"].items.length > 0 || document.stages.premise.text.trim().length > 0)) {
      setPreviousDocument(document);
    }
    lastAdmittedDocumentRef.current = receipt.document;
    onApplyDocument(receipt.document);
    onError?.(null);
    return receipt.document;
  };

  const handleGenerate = async () => {
    if (generating) return;
    setGenerating(true);
    setStatusNotice(null);
    onError?.(null);
    const effectivePremise = premise.trim() || ONE_CLICK_AUTOPILOT_STARTERS[0]!.premise;
    if (!premise.trim()) setPremise(effectivePremise);
    const basePacket = generateOneClickAutopilotPacket({
      premise: effectivePremise, cutCount, genreId: selectedGenreId, characters,
    });
    try {
      let nextPacket = basePacket;
      if (useFreeAiEnhance) {
        const aiResult = enhanceWithAi
          ? await enhanceWithAi(basePacket)
          : await (async () => {
              const prompt = buildAutopilotAiPrompt(basePacket);
              const res = await completeAutomaticFreeText(prompt.system, prompt.user);
              return res.ok ? { content: res.data.content, providerLabel: studioServerAiProviderLabel(res.data.provider) } : null;
            })();
        if (aiResult?.content) {
          nextPacket = mergeAutopilotAiEnhancement(basePacket, aiResult.content, aiResult.providerLabel);
        }
      }
      if (!commitPacketToWriterRoom(nextPacket)) return;
      setPacket(nextPacket);
      setStatusNotice(
        nextPacket.sourceMode === "free-ai-enhanced"
          ? `${nextPacket.providerLabel ?? "무료 AI"} 보강으로 ${nextPacket.cutCount}컷 콘티를 완성했어요. 바로 캔버스에 배치할 수 있어요.`
          : `오프라인 ₩0 엔진으로 ${nextPacket.cutCount}컷·대사·3D 구도를 즉시 완성했어요. 바로 캔버스에 배치할 수 있어요.`,
      );
    } catch {
      if (commitPacketToWriterRoom(basePacket)) {
        setPacket(basePacket);
        setStatusNotice(`무료 AI 응답 대신 오프라인 ₩0 엔진으로 ${basePacket.cutCount}컷 콘티를 완성했어요.`);
      }
    } finally {
      setGenerating(false);
    }
  };

  const handlePlaceOnCanvas = async () => {
    if (!packet || placingCanvas || canvasApplyBusy) return;
    if (!onApplyCanvasPlan) {
      setStatusNotice("작가실 문서에 반영됐어요. 스튜디오 캔버스와 연결되면 바로 배치할 수 있어요.");
      return;
    }
    if (canvasPlan && !canvasPlan.canApply) {
      if (lastAdmittedDocumentRef.current) onApplyDocument(lastAdmittedDocumentRef.current);
      setQueuedCanvasApply(true);
      return;
    }
    setPlacingCanvas(true);
    onError?.(null);
    try {
      await onApplyCanvasPlan();
      setStatusNotice(`캔버스에 ${packet.cutCount}컷·말풍선·3D 연출 노트를 한 번에 배치했어요.`);
    } catch (cause) {
      onError?.(cause instanceof Error ? cause.message : "캔버스 배치 중 문제가 생겼어요.");
    } finally {
      setPlacingCanvas(false);
    }
  };

  const handleRestorePrevious = () => {
    if (!previousDocument) return;
    onApplyDocument(previousDocument);
    setPreviousDocument(null);
    setPacket(null);
    setStatusNotice("이전 작가실 원고로 되돌렸어요.");
  };

  const editorialPreview = enqueueWriterRoomKoreanEditorialSuggestions(
    document,
    "2026-12-05T00:00:00.000Z",
  );

  const handleEnqueueEditorialSuggestions = () => {
    const queued = enqueueWriterRoomKoreanEditorialSuggestions(
      document,
      new Date().toISOString(),
    );
    if (queued.enqueuedCount === 0) {
      setStatusNotice("현재 작가실 산문은 AI 번역투·맞춤법·용어 일관성이 모두 깨끗해요.");
      return;
    }
    onApplyDocument(queued.document);
    setStatusNotice(
      `작가실 산문에서 3단계 한국어 교열 제안 ${queued.enqueuedCount}건을 우측 AI 제안 검토함에 안전하게 담았어요.`,
    );
  };

  const busyCanvas = placingCanvas || canvasApplyBusy || queuedCanvasApply;

  return (
    <section aria-labelledby="studio-one-click-autopilot-title" className="mx-auto mt-4 max-w-4xl px-4 sm:px-6">
      <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                <Wand2 size={12} aria-hidden /> ₩0 즉시 콘티
              </span>
              <h4 id="studio-one-click-autopilot-title" className="text-sm font-bold tracking-tight text-fg [text-wrap:balance] [word-break:keep-all]">
                한 줄 기획으로 1클릭 웹툰 자동 완성
              </h4>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
              기획 한 줄만 적거나 장르 칩을 고르면 컷 흐름·말풍선 대사·효과음·카메라 구도·3D 배경 조명과 스크롤 간격을 한 번에 채워 드려요.
            </p>
          </div>
          {previousDocument ? (
            <button
              type="button"
              onClick={handleRestorePrevious}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg ${FOCUS_RING} ${TACTILE}`}
            >
              <Undo2 size={13} aria-hidden /> 이전 원고 되돌리기
            </button>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="장르 시작 칩">
          {ONE_CLICK_AUTOPILOT_STARTERS.map((starter) => {
            const active = selectedGenreId === starter.genreId && premise === starter.premise;
            return (
              <button
                key={starter.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectStarter(starter)}
                className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] ${FOCUS_RING} ${TACTILE} ${
                  active ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                }`}
              >
                {starter.label}
              </button>
            );
          })}
        </div>

        <div className="mt-3">
          <label htmlFor="studio-autopilot-premise-input" className="block text-xs font-semibold text-fg-2 [word-break:keep-all]">
            한 줄 기획안
          </label>
          <input
            id="studio-autopilot-premise-input"
            type="text"
            value={premise}
            onChange={(event) => {
              setPremise(event.currentTarget.value);
              setSelectedGenreId(undefined);
            }}
            placeholder="예: 회귀한 공작 영애가 황궁 대연회장에서 북부 대공과 처음 눈을 마주친다."
            maxLength={240}
            className={`mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg outline-none transition-colors placeholder:text-fg-3 hover:border-line-strong focus:border-accent ${FOCUS_RING}`}
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-5" aria-label="자동 컷에 쓰이는 5가지 카메라 구도">
          {AUTOPILOT_ANGLE_GUIDE_ITEMS.map(({ preset, caption }) => (
            <div key={preset} className="flex items-center gap-2 rounded-lg border border-line bg-panel px-2 py-1.5">
              <CameraAngleDiagramSvg angleId={AUTOPILOT_ANGLE_DIAGRAM_IDS[preset]} className="h-7 w-9 shrink-0" />
              <div className="min-w-0 leading-tight [word-break:keep-all]">
                <span className="block truncate text-[11px] font-semibold text-fg">{AUTOPILOT_CAMERA_LABELS[preset]}</span>
                <span className="block truncate text-[11px] text-fg-3">{caption}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-panel p-1" role="group" aria-label="컷 수 선택">
            {ONE_CLICK_AUTOPILOT_CUT_COUNTS.map((count) => {
              const selected = cutCount === count;
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setCutCount(count)}
                  className={`min-h-11 min-w-14 rounded-md px-3 text-xs font-semibold tabular-nums ${FOCUS_RING} ${TACTILE} ${
                    selected ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg"
                  }`}
                >
                  {count}컷
                </button>
              );
            })}
          </div>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 hover:bg-raised">
            <input
              type="checkbox"
              checked={useFreeAiEnhance}
              onChange={(event) => setUseFreeAiEnhance(event.currentTarget.checked)}
              className="size-4 accent-[var(--color-accent)]"
            />
            <span className="[word-break:keep-all]">무료 AI 대사 보강</span>
          </label>
          {editorialPreview.enqueuedCount > 0 ? (
            <button
              type="button"
              data-testid="autopilot-enqueue-korean-editorial-btn"
              onClick={handleEnqueueEditorialSuggestions}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/45 bg-accent-soft px-3 text-xs font-semibold text-accent hover:bg-raised ${FOCUS_RING} ${TACTILE}`}
            >
              3단계 한국어 교열 제안 담기 ({editorialPreview.enqueuedCount}건)
            </button>
          ) : null}
          <button type="button" disabled={generating} onClick={() => void handleGenerate()} className={`ml-auto ${PRIMARY_BTN}`}>
            {generating ? <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Compass size={14} aria-hidden />}
            {generating ? "콘티 구성 중…" : "1클릭 컷·대사·3D 구도 자동 완성"}
          </button>
        </div>

        {statusNotice ? (
          <p role="status" aria-live="polite" className="mt-3 rounded-lg border border-good/30 bg-good/10 px-3 py-2 text-xs leading-relaxed text-good [word-break:keep-all]">
            {statusNotice}
          </p>
        ) : null}

        {packet ? (
          <div className="mt-4 rounded-xl border border-line bg-panel p-3" aria-label="자동 완성 콘티 패킷">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <strong className="text-xs font-bold text-fg [word-break:keep-all]">{packet.episodeTitle}</strong>
                  <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-semibold text-fg-2">{packet.genreLabel}</span>
                  <span className="rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-accent">
                    클리프행어 긴장도 {packet.peakTensionScore}/100
                  </span>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-fg-3">
                  <span className="inline-flex items-center gap-1"><Layers size={12} aria-hidden /> 3D 세트: {packet.heroBgPresetLabel}</span>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1"><SunMedium size={12} aria-hidden /> 조명 DNA: {AUTOPILOT_LIGHTING_LABELS[packet.lightingDna]}</span>
                  <span aria-hidden>·</span>
                  <span>총 세로 간격 {packet.totalScrollGapPx.toLocaleString("ko-KR")}px</span>
                </p>
              </div>
              <button type="button" disabled={busyCanvas} onClick={() => void handlePlaceOnCanvas()} className={`shrink-0 ${PRIMARY_BTN}`}>
                {busyCanvas ? <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <ArrowRight size={14} aria-hidden />}
                {busyCanvas ? "캔버스 배치 중…" : "캔버스에 한 번에 배치"}
              </button>
            </div>
            <ol className="mt-3 max-h-96 space-y-2 overflow-y-auto overscroll-contain pr-1">
              {packet.cuts.map((cut) => (
                <li key={cut.cutNumber} className="rounded-lg border border-line bg-card p-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="grid size-6 place-items-center rounded-md bg-accent-soft font-bold tabular-nums text-accent">
                      {String(cut.cutNumber).padStart(2, "0")}
                    </span>
                    <span className="font-bold text-fg">{cut.beatLabel}</span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2 py-0.5 text-fg-2">
                      <CameraAngleDiagramSvg angleId={AUTOPILOT_ANGLE_DIAGRAM_IDS[cut.cameraAngle]} className="h-4 w-5 shrink-0" />
                      <Camera size={11} aria-hidden /> {cut.cameraAngleLabel}
                    </span>
                    <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-fg-2">{cut.lightingLabel}</span>
                    <span className="ml-auto font-semibold tabular-nums text-fg-3">간격 +{cut.scrollGapPx}px · 긴장 {cut.cliffhangerTensionScore}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{cut.sceneBeat}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {cut.dialogueBubbles.map((bubble, bIndex) => (
                      <span key={`${cut.cutNumber}-${bIndex}`} className="rounded-md border border-line bg-panel px-2 py-1 text-xs text-fg [word-break:keep-all]">
                        <strong className="font-semibold text-accent">{bubble.speaker}</strong>{" "}
                        <span className="text-fg-3">({bubble.emotion})</span> “{bubble.line}”
                      </span>
                    ))}
                    <span className="rounded-md border border-warn/35 bg-warn/10 px-2 py-1 text-xs font-bold text-warn">
                      SFX · {cut.sfxCue.text}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </section>
  );
}
