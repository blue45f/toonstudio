import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Clapperboard, Copy, Download, ExternalLink, Film, ShieldCheck, Subtitles, Terminal, X } from "lucide-react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  buildGoogleFlowCaptionPairing,
  buildGoogleFlowCliCommandPlan,
  buildGoogleFlowKeyframePanel,
  buildGoogleFlowProductionPack,
  formatGoogleFlowBytes,
  GOOGLE_FLOW_PACK_FILENAME,
  GOOGLE_FLOW_STAGE_MOOD_HEIGHT,
  GOOGLE_FLOW_STAGE_MOOD_IMAGE,
  GOOGLE_FLOW_STAGE_MOOD_WIDTH,
  GOOGLE_FLOW_URL,
  validateGoogleFlowVideoFile,
  type GoogleFlowModelPreset,
  type GoogleFlowVideoMime,
} from "./google-flow-bridge";
import { PromoGoogleAiProPackSection } from "./PromoGoogleAiProPackSection";
import { downloadPromoBlob } from "./promo-media";
import type { PromoPanel, PromoProject } from "./promo-model";
import type { PromoHookArchetypeId } from "./studio-promo-csv";

interface ImportedFlowClip {
  name: string;
  mime: GoogleFlowVideoMime;
  sizeBytes: number;
  objectUrl: string;
  durationSec: number | null;
  width: number | null;
  height: number | null;
}

export interface PromoGoogleFlowBridgeProps {
  project: PromoProject;
  hookArchetype: PromoHookArchetypeId;
  maxPanels: number;
  disabled?: boolean;
  onAttachPanel: (panel: PromoPanel, summary: string) => void;
  onStatusMessage?: (message: string) => void;
}

function captureVideoFrameDataUrl(video: HTMLVideoElement | null): string | undefined {
  if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return undefined;
  }
  try {
    const canvas = document.createElement("canvas");
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl.startsWith("data:image/png;base64,") ? dataUrl : undefined;
  } catch {
    return undefined;
  }
}

export function PromoGoogleFlowBridge({
  project,
  hookArchetype,
  maxPanels,
  disabled = false,
  onAttachPanel,
  onStatusMessage,
}: PromoGoogleFlowBridgeProps) {
  const bt = useBilingual("PromoGoogleFlowBridge");
  const idPrefix = useId();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [modelPreset, setModelPreset] = useState<GoogleFlowModelPreset>("veo-3-1-fast");
  const [applyAtelierArtDirectionLock, setApplyAtelierArtDirectionLock] = useState(true);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [bridgeNotice, setBridgeNotice] = useState("");
  const [importError, setImportError] = useState("");
  const [importedClip, setImportedClip] = useState<ImportedFlowClip | null>(null);
  const [moodImageFailed, setMoodImageFailed] = useState(false);

  const pack = useMemo(
    () =>
      buildGoogleFlowProductionPack(project, {
        hookArchetype,
        modelPreset,
        applyAtelierArtDirectionLock,
      }),
    [project, hookArchetype, modelPreset, applyAtelierArtDirectionLock],
  );
  const cliPlan = useMemo(
    () => buildGoogleFlowCliCommandPlan(pack, modelPreset),
    [pack, modelPreset],
  );

  const captionPairing = useMemo(
    () =>
      importedClip
        ? buildGoogleFlowCaptionPairing(project, importedClip.name, importedClip.durationSec)
        : null,
    [project, importedClip],
  );

  const [vttTrackUrl, setVttTrackUrl] = useState<string | null>(null);

  useEffect(() => {
    const activeUrl = importedClip?.objectUrl;
    return () => {
      if (activeUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [importedClip?.objectUrl]);

  useEffect(() => {
    if (!importedClip || !captionPairing || captionPairing.captionCount === 0) {
      setVttTrackUrl(null);
      return;
    }
    if (typeof URL.createObjectURL !== "function") {
      setVttTrackUrl(null);
      return;
    }
    const url = URL.createObjectURL(
      new Blob([captionPairing.vttContent], { type: "text/vtt;charset=utf-8" }),
    );
    setVttTrackUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(url);
      }
    };
  }, [importedClip, captionPairing]);

  const atPanelCap = project.panels.length >= maxPanels;
  const copiedPrompt = copiedText !== null && copiedText === pack.clipboardPromptText;
  const copiedCli = copiedText !== null && copiedText === cliPlan.combinedScript;

  const handleCopyPrompts = async () => {
    const ok = await copyText(pack.clipboardPromptText);
    setCopiedText(ok ? pack.clipboardPromptText : null);
    const nextMessage = ok
      ? bt(
          "Google Flow용 Veo 3.1 프롬프트와 Ingredients 안내를 복사했어요. Flow 장면 빌더에 붙여 넣어 바로 생성하세요.",
          "Copied Google Flow Veo 3.1 prompts and Ingredients guide.",
        )
      : bt(
          "클립보드에 복사하지 못했어요. 아래 JSON 저장을 이용해 주세요.",
          "Could not copy to clipboard. Use JSON download instead.",
        );
    setBridgeNotice(nextMessage);
    onStatusMessage?.(nextMessage);
  };

  const handleCopyCliCommands = async () => {
    const ok = await copyText(cliPlan.combinedScript);
    setCopiedText(ok ? cliPlan.combinedScript : null);
    const nextMessage = ok
      ? bt(
          "gflow CLI 배치 명령을 복사했어요. 먼저 gflow auth login 로그인 후 gflow credits list 로 잔액을 확인하세요.",
          "Copied gflow CLI batch commands. Run gflow auth login and gflow credits list first.",
        )
      : bt(
          "CLI 명령을 클립보드에 복사하지 못했어요. 아래 명령을 직접 선택해 복사해 주세요.",
          "Could not copy CLI commands. Copy them manually below.",
        );
    setBridgeNotice(nextMessage);
    onStatusMessage?.(nextMessage);
  };

  const handleDownloadPack = () => {
    downloadPromoBlob(
      new Blob([JSON.stringify(pack, null, 2)], { type: "application/json;charset=utf-8" }),
      GOOGLE_FLOW_PACK_FILENAME,
    );
    const nextMessage = bt(
      "Google Flow Ingredients 팩 JSON을 저장했어요. 유료 API 호출 없이 내 Flow 크레딧으로 바로 이어갈 수 있어요.",
      "Saved Google Flow Ingredients pack JSON.",
    );
    setBridgeNotice(nextMessage);
    onStatusMessage?.(nextMessage);
  };

  const handleVideoImport = (file: File | undefined) => {
    if (!file) return;
    setImportError("");
    const result = validateGoogleFlowVideoFile(file);
    if (!result.ok) {
      setImportedClip(null);
      setImportError(result.reason);
      return;
    }
    const objectUrl =
      typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "";
    setImportedClip({
      name: result.name,
      mime: result.mime,
      sizeBytes: result.sizeBytes,
      objectUrl,
      durationSec: null,
      width: null,
      height: null,
    });
    const nextMessage = bt(
      `Flow 영상(${result.name})을 불러왔어요. 대표 프레임을 컷으로 추가하거나 현재 SRT·VTT 자막과 함께 저장할 수 있어요.`,
      `Loaded Flow clip (${result.name}). Extract a keyframe or pair with SRT/VTT captions.`,
    );
    setBridgeNotice(nextMessage);
    onStatusMessage?.(nextMessage);
  };

  const handleVideoMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    const durationSec =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
    const width = video.videoWidth > 0 ? video.videoWidth : null;
    const height = video.videoHeight > 0 ? video.videoHeight : null;
    setImportedClip((prev) =>
      prev
        ? {
            ...prev,
            durationSec,
            width,
            height,
          }
        : null,
    );
  };

  const handleExtractKeyframe = () => {
    if (!importedClip) return;
    if (atPanelCap) {
      setImportError(
        bt(
          `${project.seconds}초 영상은 최대 ${maxPanels}컷까지만 추가할 수 있어요. 기존 컷을 정리한 뒤 다시 시도해 주세요.`,
          `A ${project.seconds}s project holds at most ${maxPanels} panels.`,
        ),
      );
      return;
    }
    setImportError("");
    const video = videoRef.current;
    const currentTime = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const capturedSrc = captureVideoFrameDataUrl(video);
    const panel = buildGoogleFlowKeyframePanel({
      clipName: importedClip.name,
      mime: importedClip.mime,
      timeSec: currentTime,
      src: capturedSrc,
      existingPanelCount: project.panels.length,
      width: importedClip.width,
      height: importedClip.height,
    });
    const summary = capturedSrc
      ? bt(
          `Flow 영상(${importedClip.name}) ${currentTime.toFixed(1)}초 대표 프레임을 컷으로 추가했어요. 실행 취소로 되돌릴 수 있어요.`,
          `Added keyframe at ${currentTime.toFixed(1)}s from ${importedClip.name}.`,
        )
      : bt(
          `Flow 영상(${importedClip.name})의 장면 카드(안전 폴백 프레임)를 컷으로 추가했어요. 실행 취소로 되돌릴 수 있어요.`,
          `Added scene reference panel from ${importedClip.name} using safe fallback frame.`,
        );
    onAttachPanel(panel, summary);
    setBridgeNotice(summary);
  };

  const handleDownloadPairedCaptions = (format: "srt" | "vtt") => {
    if (!captionPairing || captionPairing.captionCount === 0) return;
    if (format === "srt") {
      downloadPromoBlob(
        new Blob([captionPairing.srtContent], { type: "text/plain;charset=utf-8" }),
        captionPairing.srtFilename,
      );
      const msg = bt(
        `Flow 영상용 연동 자막(${captionPairing.srtFilename})을 저장했어요.`,
        `Saved paired subtitles (${captionPairing.srtFilename}).`,
      );
      setBridgeNotice(msg);
      onStatusMessage?.(msg);
      return;
    }
    downloadPromoBlob(
      new Blob([captionPairing.vttContent], { type: "text/vtt;charset=utf-8" }),
      captionPairing.vttFilename,
    );
    const msg = bt(
      `Flow 영상용 연동 자막(${captionPairing.vttFilename})을 저장했어요.`,
      `Saved paired subtitles (${captionPairing.vttFilename}).`,
    );
    setBridgeNotice(msg);
    onStatusMessage?.(msg);
  };

  const handleCloseImportedClip = () => {
    setImportedClip(null);
    setImportError("");
    setBridgeNotice(bt("불러온 Flow 영상 미리보기를 닫았어요.", "Closed Flow clip preview."));
  };

  const headingId = `${idPrefix}-title`;
  const modelId = `${idPrefix}-model`;
  const fileId = `${idPrefix}-video-file`;

  return (
    <section
      className="promo-card"
      data-testid="promo-google-flow-bridge"
      aria-labelledby={headingId}
    >
      <div className="promo-section-head">
        <div className="min-w-0">
          <h2 id={headingId} className="flex items-center gap-2 [word-break:keep-all]">
            <Clapperboard size={16} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{bt("Google Flow 브리지", "Google Flow Bridge")}</span>
          </h2>
          <p className="promo-muted mt-1 [word-break:keep-all]">
            {bt(
              "현재 콘티를 Veo 3.1 · Nano Banana · Gemini Omni용 프롬프트와 Ingredients 앵커로 묶어 Google Flow 무료·Pro·Ultra 크레딧으로 이어 만들고, 완성 영상(.mp4·.webm)을 불러와 자막과 마무리해요.",
              "Pack your storyboard for Veo 3.1, Nano Banana, Gemini Omni, and Ingredients in Google Flow, then import rendered clips back to pair captions.",
            )}
          </p>
        </div>
      </div>

      <figure
        className="atelier-surface-card ink-frame mt-3 mb-0 flex flex-col gap-3 rounded-xl border border-line bg-card p-3 sm:flex-row sm:items-center"
        data-testid="flow-stage-mood-card"
      >
        {!moodImageFailed ? (
          <img
            src={GOOGLE_FLOW_STAGE_MOOD_IMAGE}
            width={GOOGLE_FLOW_STAGE_MOOD_WIDTH}
            height={GOOGLE_FLOW_STAGE_MOOD_HEIGHT}
            loading="lazy"
            decoding="async"
            alt={bt(
              "햇살 드는 웹툰 아틀리에 책상과 6컷 스토리보드 모니터 무드 레퍼런스",
              "Sunlit ToonStudio atelier desk and 6-panel storyboard monitor mood reference",
            )}
            onError={() => setMoodImageFailed(true)}
            className="aspect-video w-full shrink-0 rounded-lg border border-line object-cover sm:w-44"
          />
        ) : (
          <div className="flex aspect-video w-full shrink-0 items-center justify-center rounded-lg border border-line bg-panel px-2 text-center text-xs font-semibold text-fg-2 sm:w-44">
            {bt("아틀리에 16:9 무드", "Atelier 16:9 mood")}
          </div>
        )}
        <figcaption className="min-w-0 space-y-1 text-xs leading-relaxed">
          <strong className="block font-semibold text-fg [word-break:keep-all]">
            {bt("아틀리에 16:9 기준 무드 · 스타일 앵커", "Atelier 16:9 reference mood · Style anchor")}
          </strong>
          <p className="m-0 text-fg-2 [word-break:keep-all]">
            {bt(
              "따뜻한 크림 종이광·소나무 그린·오크 우드 톤을 기준 무드로 고정해 Flow 샷 전환 시 색감과 선화 톤이 흔들리지 않게 묶어요.",
              "Anchors warm cream paper light, pine green, and oak wood tones across Google Flow cuts.",
            )}
          </p>
        </figcaption>
      </figure>

      <ul
        className="promo-chip-row tabular-nums"
        aria-label={bt("Google Flow 예상 샷과 크레딧 요약", "Google Flow shot and credit summary")}
      >
        <li className="promo-chip" data-testid="flow-bridge-counts">
          {bt(
            `샷 ${pack.shots.length}개 · 재료 ${pack.ingredients.length}개`,
            `${pack.shots.length} shots · ${pack.ingredients.length} ingredients`,
          )}
        </li>
        <li className="promo-chip" data-testid="flow-bridge-credits">
          {bt(`예상 ${pack.estimatedCredits} 크레딧`, `Est. ${pack.estimatedCredits} credits`)}
        </li>
        <li
          className="promo-chip [word-break:keep-all]"
          data-tone={pack.creditTierGuidance.withinDailyFreeLimit ? "good" : "warn"}
          data-testid="flow-bridge-tier-badge"
        >
          {pack.creditTierGuidance.summaryKo}
        </li>
        <li
          className="promo-chip gap-1 [word-break:keep-all]"
          data-tone="good"
          data-testid="flow-bridge-overage-badge"
          title={bt("툰스튜디오는 유료 API를 자동 호출하지 않아요.", "ToonStudio never auto-calls paid APIs.")}
        >
          <ShieldCheck size={12} className="shrink-0" aria-hidden="true" />
          <span>{bt("추가 과금 차단", "Paid overage blocked")}</span>
        </li>
      </ul>

      <p className="promo-muted [word-break:keep-all]">
        {pack.creditTierGuidance.recommendationKo}
      </p>

      <label htmlFor={modelId} className="[word-break:keep-all]">
        {bt("Veo 3.1 크레딧 계산 기준", "Veo 3.1 credit estimation preset")}
        <select
          id={modelId}
          value={modelPreset}
          disabled={disabled}
          onChange={(event) => {
            setModelPreset(event.target.value as GoogleFlowModelPreset);
          }}
        >
          <option value="veo-3-1-fast">
            {bt("Veo 3.1 Fast · 10크레딧/샷 (일일 무료)", "Veo 3.1 Fast · 10 credits/shot")}
          </option>
          <option value="veo-3-1-quality">
            {bt("Veo 3.1 Quality · 20크레딧/샷 (Pro·Ultra)", "Veo 3.1 Quality · 20 credits/shot")}
          </option>
        </select>
      </label>

      <label className="promo-toggle min-h-11 cursor-pointer [word-break:keep-all]">
        <input
          type="checkbox"
          checked={applyAtelierArtDirectionLock}
          disabled={disabled}
          onChange={(event) => {
            setApplyAtelierArtDirectionLock(event.target.checked);
          }}
        />
        <span>
          {bt(
            "아틀리에 톤 잠금 · 자연광·크림 종이·소나무 그린·오크 우드·깔끔한 선화 유지 (보라/시안 네온·워터마크 배제)",
            "Lock Atelier art direction (warm paper light, pine green, oak wood, clean ink; exclude purple/cyan neon & watermarks)",
          )}
        </span>
      </label>

      <div
        className="promo-button-row"
        role="group"
        aria-label={bt("Google Flow 내보내기 동작", "Google Flow export actions")}
      >
        <button
          type="button"
          className="promo-primary inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          disabled={disabled}
          onClick={() => void handleCopyPrompts()}
        >
          {copiedPrompt ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copiedPrompt ? bt("Flow 프롬프트 복사됨", "Flow prompts copied") : bt("Flow 프롬프트 복사", "Copy Flow prompts")}</span>
        </button>

        <button
          type="button"
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          disabled={disabled}
          onClick={handleDownloadPack}
        >
          <Download size={14} aria-hidden="true" />
          <span>{bt("Ingredients 팩 JSON 저장", "Save Ingredients pack JSON")}</span>
        </button>

        <a
          href={GOOGLE_FLOW_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="promo-link-button inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span>{bt("Google Flow 열기", "Open Google Flow")}</span>
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      </div>

      <details className="promo-shot-direction">
        <summary className="min-h-11 py-2.5 leading-6 font-semibold [word-break:keep-all]">
          {bt(
            `샷별 프롬프트 · Ingredients 앵커 미리보기 (${pack.shots.length}샷 · ${pack.ingredients.length}재료)`,
            `Preview Veo 3.1 shots & Ingredients (${pack.shots.length} shots · ${pack.ingredients.length} anchors)`,
          )}
        </summary>
        <div className="mt-3 grid gap-3">
          <div className="rounded-xl border border-line bg-card p-3 text-xs leading-relaxed">
            <strong className="block font-semibold text-fg [word-break:keep-all]">
              {bt("연동 모델 구성", "Supported Flow model stack")}
            </strong>
            <p className="mt-1 mb-0 text-fg-2 [word-break:keep-all]" data-testid="flow-bridge-models">
              {pack.models.join(" · ")} —{" "}
              {bt(
                "Nano Banana로 인물·배경 기준 컷을 고정하고, Veo 3.1로 샷 모션을 만든 뒤, Gemini Omni 흐름 메모로 톤을 맞춰요.",
                "Lock character & backdrop stills with Nano Banana, animate shots with Veo 3.1, and keep tone consistent with Gemini Omni notes.",
              )}
            </p>
          </div>
          <div>
            <h3 className="m-0 text-xs font-bold text-accent [word-break:keep-all]">
              {bt("Ingredients 일관성 앵커", "Ingredients continuity anchors")}
            </h3>
            <ul className="mt-2 grid list-none gap-2 p-0">
              {pack.ingredients.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-line bg-card p-3 text-xs leading-relaxed"
                >
                  <strong className="block font-semibold text-fg [word-break:keep-all]">
                    {item.label}
                  </strong>
                  <p className="mt-1 mb-0 text-fg-2 [word-break:keep-all]">{item.usageHintKo}</p>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="m-0 text-xs font-bold text-accent [word-break:keep-all]">
              {bt("샷별 Veo 3.1 시네마틱 프롬프트", "Per-shot Veo 3.1 prompts")}
            </h3>
            {pack.shots.length === 0 ? (
              <p className="promo-muted [word-break:keep-all]">
                {bt(
                  "컷을 1개 이상 추가하면 각 장면의 카메라 방향·분위기·자막을 반영한 Veo 3.1 샷 목록이 채워져요.",
                  "Add at least one cut to populate per-shot Veo 3.1 prompts.",
                )}
              </p>
            ) : (
              <ol className="mt-2 grid list-none gap-2 p-0">
                {pack.shots.map((shot) => (
                  <li
                    key={shot.panelId}
                    className="rounded-xl border border-line bg-card p-3 text-xs leading-relaxed"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                      <strong className="font-semibold text-fg">
                        {bt(`샷 ${shot.shotNumber}`, `Shot ${shot.shotNumber}`)} · {shot.startSec.toFixed(1)}s–{(shot.startSec + shot.durationSec).toFixed(1)}s
                      </strong>
                      <span className="text-fg-2">~{shot.estimatedCredits} cr</span>
                    </div>
                    <p className="mt-1 mb-0 font-mono text-[11px] text-fg-2 [overflow-wrap:anywhere]">
                      {shot.veoPrompt}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </details>

      <details className="promo-shot-direction" data-testid="flow-cli-disclosure">
        <summary className="flex min-h-11 items-center gap-2 py-2.5 leading-6 font-semibold [word-break:keep-all]">
          <Terminal size={15} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{bt("gflow CLI · 무료 크레딧 실행 명령", "gflow CLI · Free credit commands")}</span>
        </summary>
        <div className="atelier-surface-card ink-frame mt-3 grid gap-3 rounded-xl p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className="m-0 font-semibold text-good [word-break:keep-all]"
              data-testid="flow-cli-budget-note"
            >
              {cliPlan.budgetPolicyNoteKo}
            </p>
            <button
              type="button"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              disabled={disabled}
              onClick={() => void handleCopyCliCommands()}
            >
              {copiedCli ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>
                {copiedCli
                  ? bt("gflow CLI 명령 복사됨", "Copied gflow CLI commands")
                  : bt("gflow CLI 명령 복사", "Copy gflow CLI commands")}
              </span>
            </button>
          </div>

          <div className="rounded-lg border border-warn/60 bg-panel px-3 py-2 text-xs leading-relaxed text-fg" data-testid="flow-cli-auth-notice">
            <strong className="block font-semibold tabular-nums [word-break:keep-all]">
              {bt(
                `로컬 gflow ${cliPlan.cliVersion} · 저장 인증 프로필 ${cliPlan.authProfileCount}건 (직접 인증 필요)`,
                `Local gflow ${cliPlan.cliVersion} · ${cliPlan.authProfileCount} saved auth profiles (direct login required)`,
              )}
            </strong>
            <p className="mt-1 mb-0 text-fg-2 [word-break:keep-all]">
              {bt(cliPlan.authNoticeKo, `Run ${cliPlan.authLoginCommand} directly in your terminal before executing.`)}
            </p>
            <code className="mt-1.5 inline-block rounded border border-line bg-canvas px-2 py-1 font-mono text-xs text-fg">
              {cliPlan.authLoginCommand}
            </code>
          </div>

          <ol className="m-0 grid list-none gap-2.5 p-0">
            {cliPlan.recipes.map((recipe) => (
              <li key={recipe.id} className="rounded-lg bg-panel/70 p-2.5 leading-relaxed">
                <strong className="block font-semibold text-fg [word-break:keep-all]">
                  {recipe.labelKo}
                </strong>
                <p className="mt-1 mb-1.5 text-fg-2 [word-break:keep-all]">{recipe.descriptionKo}</p>
                <pre className="m-0 overflow-x-auto rounded-lg border border-line bg-canvas p-2 font-mono text-xs text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
                  <code>{recipe.command}</code>
                </pre>
              </li>
            ))}
          </ol>
        </div>
      </details>

      <div className="promo-subcard mt-4 mb-0">
        <h3 className="flex items-center gap-1.5 [word-break:keep-all]">
          <Film size={15} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{bt("Flow 렌더링 영상 가져오기 · 자막 연동", "Import Flow video · pair captions")}</span>
        </h3>
        <label htmlFor={fileId} className="[word-break:keep-all]">
          {bt("Flow 영상(.mp4) 불러오기", "Import Flow video (.mp4 / .webm)")}
        </label>
        <input
          id={fileId}
          type="file"
          accept="video/mp4,video/webm,.mp4,.webm"
          disabled={disabled}
          onChange={(event) => {
            handleVideoImport(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <p className="promo-muted [word-break:keep-all]">
          {bt(
            "MP4 또는 WebM · 최대 120MB · 서버로 올리지 않고 이 브라우저 안에서 바로 미리보고 대표 프레임 추출과 자막(SRT·VTT) 연동을 처리해요.",
            "MP4 or WebM up to 120MB. Previewed locally in this browser with keyframe extraction and SRT/VTT pairing.",
          )}
        </p>

        {importError ? (
          <p className="promo-notice [word-break:keep-all]" data-tone="error" role="alert">
            {importError}
          </p>
        ) : null}

        {importedClip && captionPairing ? (
          <div className="mt-3 grid gap-3" data-testid="flow-imported-preview">
            {importedClip.objectUrl ? (
              <div className="overflow-hidden rounded-xl border border-line bg-[#0d1525]">
                <video
                  ref={videoRef}
                  src={importedClip.objectUrl}
                  controls
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={handleVideoMetadata}
                  aria-label={bt("불러온 Google Flow 영상 미리보기", "Imported Google Flow video preview")}
                  className="block max-h-64 w-full object-contain"
                >
                  <track
                    kind="captions"
                    src={vttTrackUrl ?? undefined}
                    srcLang="ko"
                    label={bt("툰스튜디오 자막", "ToonStudio captions")}
                    default={Boolean(vttTrackUrl && captionPairing.captionCount > 0)}
                  />
                </video>
              </div>
            ) : null}

            <ul
              className="promo-chip-row tabular-nums"
              aria-label={bt("불러온 Flow 영상 정보", "Imported Flow clip metadata")}
            >
              <li className="promo-chip" data-testid="flow-imported-name">{importedClip.name}</li>
              <li className="promo-chip">
                {importedClip.mime === "video/mp4" ? "MP4" : "WebM"} · {formatGoogleFlowBytes(importedClip.sizeBytes)}
              </li>
              {importedClip.durationSec !== null ? (
                <li className="promo-chip">{importedClip.durationSec.toFixed(1)}초</li>
              ) : null}
              {importedClip.width && importedClip.height ? (
                <li className="promo-chip">{importedClip.width}×{importedClip.height}</li>
              ) : null}
              <li
                className="promo-chip"
                data-tone={captionPairing.captionCount > 0 ? "good" : "warn"}
              >
                {bt(`자막 ${captionPairing.captionCount}줄 연동`, `${captionPairing.captionCount} captions paired`)}
              </li>
            </ul>

            <p className="promo-muted my-0 [word-break:keep-all]">
              {captionPairing.alignmentNoteKo}
            </p>

            <div
              className="promo-button-row my-0"
              role="group"
              aria-label={bt("불러온 Flow 영상 활용 동작", "Imported Flow clip actions")}
            >
              <button
                type="button"
                className="promo-primary inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                disabled={disabled || atPanelCap}
                onClick={handleExtractKeyframe}
              >
                <Clapperboard size={14} aria-hidden="true" />
                <span>{bt("대표 프레임을 컷으로 추가", "Extract keyframe as panel")}</span>
              </button>

              <button
                type="button"
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                disabled={disabled || captionPairing.captionCount === 0}
                onClick={() => handleDownloadPairedCaptions("srt")}
              >
                <Subtitles size={14} aria-hidden="true" />
                <span>{bt("연동 자막 SRT 저장", "Save paired SRT")}</span>
              </button>

              <button
                type="button"
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                disabled={disabled || captionPairing.captionCount === 0}
                onClick={() => handleDownloadPairedCaptions("vtt")}
              >
                <Subtitles size={14} aria-hidden="true" />
                <span>{bt("연동 자막 VTT 저장", "Save paired VTT")}</span>
              </button>

              <button
                type="button"
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                disabled={disabled}
                onClick={handleCloseImportedClip}
              >
                <X size={14} aria-hidden="true" />
                <span>{bt("영상 닫기", "Close clip")}</span>
              </button>
            </div>

            {atPanelCap ? (
              <p className="promo-muted my-0 [word-break:keep-all]">
                {bt(
                  `현재 ${project.seconds}초 영상 컷 상한(${maxPanels}컷)에 도달해 컷 추가가 잠겨 있어요.`,
                  `Panel limit (${maxPanels}) reached for ${project.seconds}s video.`,
                )}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <PromoGoogleAiProPackSection
        project={project}
        hookArchetype={hookArchetype}
        applyAtelierArtDirectionLock={applyAtelierArtDirectionLock}
        disabled={disabled}
        onNotice={(message) => {
          setBridgeNotice(message);
          onStatusMessage?.(message);
        }}
      />

      {bridgeNotice ? (
        <p className="promo-notice mb-0 [word-break:keep-all]" data-tone="good" role="status">
          {bridgeNotice}
        </p>
      ) : null}
    </section>
  );
}
