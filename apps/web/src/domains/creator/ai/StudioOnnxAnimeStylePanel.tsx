// 애니풍 변환 패널 — 사진·스케치·기존 컷을 애니메이션 화풍으로 바꾸는 자리.
// 두 경로가 모두 실제 변환이다(필터 흉내 없음):
// ① 기기 변환 — AnimeGANv2(MIT) ONNX를 브라우저에서 직접 추론. 키도
// 서버도 필요 없고 원본이 기기를 떠나지 않는다. 단, 기기 모델은 화풍만
// 바꾸므로 용도는 본편용만 가능하다(SD 비율 변형·피규어·스케치는 못 한다).
// ② 클라우드 변환 — 사용자가 등록한 API 키(BYOK)로 Images Edits에
// 애니풍 프리셋(anime-cel) 프롬프트를 실어 보낸다. 용도 축(본편용/
// 굿즈·스티커용 SD/소장용 피규어/콘티·스케치용)이 여기서 함께 적용된다.
// 키가 없으면 버튼을 정직하게 비활성으로 표시한다.
// 스티커의 알파 테두리 후처리는 없다 — outline이 불투명 이미지에 no-op인
// 사유가 studio-photo-webtoon-preset.ts에 명시된 별도 경로라 경계로 둔다.
// 모델·런타임·클라이언트는 실행 버튼을 눌렀을 때만 동적 import로 지연 로딩된다.
import { Cloud, Loader2, Palette, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { causeText } from "../workspace/cause-text";
import { hasOwnModelWeights } from "../wasm64/own-model-weights";
import type { StudioAnimeganStyleKind } from "../wasm64/onnx-animegan";
import {
  WEBTOON_STYLE_PURPOSES,
  type WebtoonStylePurposeId,
} from "./studio-ai-webtoon-style-filter";

import { cn } from "@/shared/lib/utils";
import { StudioAiConnectionBadge } from "./StudioAiConnectionBadge";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 풍경 화풍의 모델은 앱에 없어서, 직접 준비한 가중치가 있을 때만 고를 수 있다. */
const STYLE_OPTIONS: readonly {
  readonly kind: StudioAnimeganStyleKind;
  readonly label: readonly [ko: string, en: string];
}[] = [
  { kind: "paprika", label: ["풍경·컷 전반", "Scenery and panels"] },
  { kind: "face-paint", label: ["인물 중심", "People"] },
];

const PURPOSES_EN: Readonly<Record<WebtoonStylePurposeId, string>> = {
  episode: "Episode panels",
  "sd-sticker": "Chibi stickers",
  figure: "Collectible figure",
  sketch: "Storyboard sketch",
};

type BusyRoute = "device" | "cloud" | null;

export function StudioOnnxAnimeStylePanel({
  src,
  cloudConfigured,
  onResult,
}: {
  src: string;
  /** True when the BYOK cloud route is ready (API key registered). */
  cloudConfigured: boolean;
  onResult: (dataUrl: string) => void;
}) {
  const bt = useBilingual("studio.animeStyle");
  const styles = STYLE_OPTIONS.filter((option) => option.kind !== "paprika" || hasOwnModelWeights("animegan2-paprika"));
  const [kind, setKind] = useState<StudioAnimeganStyleKind>("face-paint");
  const [purpose, setPurpose] = useState<WebtoonStylePurposeId>("episode");
  const [busy, setBusy] = useState<BusyRoute>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    setBusy(null);
    setPreviewSrc(null);
    setError(null);
    return () => {
      const controller = abortRef.current;
      abortRef.current = null;
      controller?.abort();
    };
  }, [src]);

  const runDevice = async () => {
    if (busy) return;
    setBusy("device");
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const service = await import("../wasm64/onnx-anime-style");
      const result = await service.convertToAnimeStyleOnDevice(src, {
        kind,
        signal: controller.signal,
      });
      if (abortRef.current !== controller || controller.signal.aborted) return;
      setPreviewSrc(result.dataUrl);
      onResult(result.dataUrl);
    } catch (cause) {
      if (abortRef.current !== controller) return;
      if (cause instanceof Error && cause.name === "AbortError") {
        setError(bt("변환을 취소했어요.", "Conversion canceled."));
      } else {
        setError(causeText(cause, bt("기기 변환에 실패했어요.", "Couldn't convert it on this device. Try a smaller image, and check your connection, since the model is downloaded the first time.")));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(null);
      }
    }
  };

  const runCloud = async () => {
    if (busy || !cloudConfigured) return;
    setBusy("cloud");
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const client = await import("./studio-ai-client");
      const settings = client.loadStudioAiSessionSettings(
        window.sessionStorage,
        window.localStorage,
      );
      const result = await client.convertImageToAnimeStyle(settings, src, "", purpose, {
        signal: controller.signal,
      });
      if (abortRef.current !== controller) return;
      if (controller.signal.aborted) {
        setError(bt("변환을 취소했어요.", "Conversion canceled."));
        return;
      }
      if (result.ok) {
        setPreviewSrc(result.data.dataUrl);
        onResult(result.data.dataUrl);
      } else {
        setError(result.error);
      }
    } catch (cause) {
      if (abortRef.current !== controller) return;
      if (cause instanceof Error && cause.name === "AbortError") {
        setError(bt("변환을 취소했어요.", "Conversion canceled."));
      } else {
        setError(causeText(cause, bt("AI 변환에 실패했어요.", "The AI conversion failed. Try again in a moment.")));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(null);
      }
    }
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-line bg-panel/50 p-3"
      data-studio-anime-style-panel="true"
    >
      <div className="flex items-center gap-1.5 text-sm font-bold text-fg">
        <Palette size={14} className="text-accent" aria-hidden />
        {bt("애니풍 변환", "Anime style")} <StudioAiConnectionBadge kind="local" detail={bt("기기 변환은 로컬 ONNX로 실행돼요. 클라우드 변환 버튼은 개인 키가 있을 때만 활성화돼요.", "Converting on this device needs no key. The AI button works only when you've added your own key.")} /></div>

      <p className="text-xs leading-relaxed text-fg-2">
        {bt("사진, 스케치, 컷을 애니메이션 화풍으로 바꿔요. 기기에서 바로 변환하면 원본이 밖으로 나가지 않아요.", "Turns photos, sketches, and panels into an anime style. When you convert on this device, your image never leaves it.")}
        {styles.length > 1 ? null : <>{" "}{bt("기기 변환은 인물에 맞는 화풍이에요. 풍경이나 컷 전체는 아래 AI 변환으로 해주세요.", "The style on this device is made for people. For scenery and whole panels, use the AI conversion below.")}</>}
      </p>

      {previewSrc && (
        <div className="overflow-hidden rounded-lg border border-line bg-card">
          <img
            src={previewSrc}
            alt={bt("애니풍 변환 결과 미리보기", "Preview of the anime style")}
            className="max-h-32 w-full object-contain"
          />
        </div>
      )}

      {styles.length > 1 ? <div className="flex flex-wrap items-center gap-1">
        <span className="min-w-14 shrink-0 text-xs font-semibold text-fg-3">
          {bt("기기 스타일", "Style")}
        </span>
        {styles.map((option) => (
          <button
            key={option.kind}
            type="button"
            disabled={busy !== null}
            aria-pressed={kind === option.kind}
            onClick={() => setKind(option.kind)}
            className={cn(
              "rounded-full border px-2 py-0.5 text-xs font-semibold",
              STUDIO_FOCUS_RING,
              kind === option.kind
                ? "border-accent/60 bg-accent/10 text-fg"
                : "border-line bg-card text-fg-3 hover:border-accent/40 hover:text-fg",
              "disabled:opacity-50",
            )}
          >
            {bt(option.label[0], option.label[1])}
          </button>
        ))}
      </div> : null}

      <div className="flex flex-wrap items-center gap-1">
        <span className="min-w-14 shrink-0 text-xs font-semibold text-fg-3">
          {bt("용도", "Use")}
        </span>
        {Object.values(WEBTOON_STYLE_PURPOSES).map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={busy !== null}
            aria-pressed={purpose === option.id}
            onClick={() => setPurpose(option.id)}
            className={cn(
              "rounded-full border px-2 py-0.5 text-xs font-semibold",
              STUDIO_FOCUS_RING,
              purpose === option.id
                ? "border-accent/60 bg-accent/10 text-fg"
                : "border-line bg-card text-fg-3 hover:border-accent/40 hover:text-fg",
              "disabled:opacity-50",
            )}
          >
            {bt(option.name, PURPOSES_EN[option.id])}
          </button>
        ))}
      </div>

      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => void runDevice()}
          disabled={busy !== null || purpose !== "episode"}
          className={cn(
            "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-sm font-bold text-on-accent",
            STUDIO_EASE,
            "hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60",
          )}
        >
          {busy === "device"
            ? <Loader2 size={14} className="animate-spin" aria-hidden />
            : <Palette size={14} aria-hidden />}
          {busy === "device" ? bt("변환하는 중…", "Converting…") : bt("기기에서 애니풍으로 변환", "Convert on this device")}
        </button>
        {busy === "device" && (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg-2",
              STUDIO_EASE,
              "hover:text-fg",
            )}
          >
            <X size={14} aria-hidden />
            {bt("취소", "Cancel")}
          </button>
        )}
      </div>

      {purpose !== "episode" && (
        <p className="text-xs leading-relaxed text-fg-3">
          {bt("기기 변환은 본편용만 돼요. SD, 피규어, 스케치 용도는 아래 AI 변환으로 해주세요.", "On this device, only episode panels work. For chibi stickers, figures, and sketches, use the AI conversion below.")}
        </p>
      )}

      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => void runCloud()}
          disabled={busy !== null || !cloudConfigured}
          className={cn(
            "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
            cloudConfigured
              ? "border-line bg-card text-fg-2 hover:text-fg"
              : "cursor-not-allowed border-line bg-card text-fg-3 opacity-60",
          )}
        >
          {busy === "cloud"
            ? <Loader2 size={14} className="animate-spin" aria-hidden />
            : <Cloud size={14} aria-hidden />}
          {busy === "cloud" ? bt("AI로 변환하는 중…", "Converting with AI…") : bt("AI로 고화질 변환", "Convert in high quality with AI")}
        </button>
        {busy === "cloud" && (
          <button
            type="button"
            data-testid="onnx-anime-cloud-cancel-btn"
            onClick={() => abortRef.current?.abort()}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg-2",
              STUDIO_EASE,
              "hover:text-fg",
            )}
          >
            <X size={14} aria-hidden />
            {bt("취소", "Cancel")}
          </button>
        )}
      </div>
      {!cloudConfigured && (
        <p className="text-xs leading-relaxed text-fg-3">
          {bt("AI 고화질 변환은 API 키를 등록하면 쓸 수 있어요. 키가 없어도 위 기기 변환은 그대로 돼요.", "Add an API key to use the AI conversion. Converting on this device works without one.")}
        </p>
      )}

      {error ? (
        <p role="alert" className="text-xs leading-relaxed text-bad">
          {error}
        </p>
      ) : (
        <p className="text-xs leading-relaxed text-fg-3">
          {bt("기기 변환은 512px로 줄여 변환한 뒤 원래 크기로 되돌려서 세밀한 선은 조금 뭉개질 수 있어요. 처음 한 번은 스타일 모델(약 8.7MB)을 내려받고, 기기에 따라 수십 초쯤 걸릴 수 있어요.", "It converts at 512px and scales back up, so fine lines can get a little soft. The first time, it downloads a style model (about 8.7 MB). It can take up to a minute.")}
        </p>
      )}
    </div>
  );
}
