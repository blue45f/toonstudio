import { Camera, Check, Copy, ImagePlus, Plus, Compass, Trash2 } from "lucide-react";
import { Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { ModelerImageActionReceipt } from "./modeler-image-handoff";

import {
  WEBTOON_ART_STYLES,
  compileWebtoonModelerToImageGen,
  createDefaultWebtoonModelerScene,
  getWebtoonArtStyle,
  type CompiledWebtoonImageGenRequest,
  type WebtoonCameraShot,
  type WebtoonCutAspectRatio,
  type WebtoonLightingPreset,
  type WebtoonModelerSceneSpec,
} from "./webtoon-modeler-imagegen";

const LazyStudioVisualAi4SuitesPanel = lazyRetry(
  () => import("../ai-creative-suites/StudioVisualAi4SuitesPanel"),
  "StudioWebtoonModelerVisualAi4SuitesPanel",
);

export interface StudioWebtoonModelerImageGenPanelProps {
  /** 계정·작품·로그인 세션이 바뀌면 대기 중인 callback과 표시 상태를 폐기한다. */
  readonly contextKey?: string;
  /** void callback은 유지하되, 확인 영수증이 있을 때만 해당 단계의 완료를 표시한다. */
  readonly onGenerateCutImage?: (request: CompiledWebtoonImageGenRequest, context: { readonly signal: AbortSignal }) => ModelerImageActionReceipt | void | Promise<ModelerImageActionReceipt | void>;
}

const ASPECT_OPTIONS: readonly WebtoonCutAspectRatio[] = ["9:16", "4:5", "1:1", "16:9"];
const CAMERA_OPTIONS: readonly { value: WebtoonCameraShot; labelKo: string }[] = [
  { value: "extreme-closeup", labelKo: "익스트림 클로즈업" },
  { value: "bust-shot", labelKo: "바스트 샷" },
  { value: "waist-shot", labelKo: "웨이스트 샷" },
  { value: "full-body", labelKo: "전신 샷" },
  { value: "low-angle-hero", labelKo: "로우 앵글(영웅)" },
  { value: "high-angle-dramatic", labelKo: "하이 앵글(부감)" },
  { value: "over-the-shoulder", labelKo: "오버 더 숄더" },
];
const LIGHTING_OPTIONS: readonly { value: WebtoonLightingPreset; labelKo: string }[] = [
  { value: "sunlit-window", labelKo: "창가 자연광" },
  { value: "golden-hour-rim", labelKo: "노을 역광 림라이트" },
  { value: "moonlit-blue", labelKo: "달빛 블루" },
  { value: "neon-cyber", labelKo: "네온 사이버" },
  { value: "dramatic-chiaroscuro", labelKo: "극적 명암" },
  { value: "soft-studio-flat", labelKo: "스튜디오 균일광" },
];

export function StudioWebtoonModelerImageGenPanel(props: StudioWebtoonModelerImageGenPanelProps) {
  return <ModelerImageGenPanel key={props.contextKey ?? "local"} {...props} />;
}

function ModelerImageGenPanel({ onGenerateCutImage, contextKey = "local" }: StudioWebtoonModelerImageGenPanelProps) {
  const t = useBilingual("studio.webtoonModelerImage");
  const [scene, setScene] = useState<WebtoonModelerSceneSpec>(() =>
    createDefaultWebtoonModelerScene(),
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ readonly text: string; readonly error: boolean; readonly fingerprint: string; readonly href?: string } | null>(null);
  const [copiedFingerprint, setCopiedFingerprint] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const [visualSuitesLabOpen, setVisualSuitesLabOpen] = useState(false);
  const previewGradientId = useId();

  const compiled = useMemo(() => compileWebtoonModelerToImageGen(scene), [scene]);
  const fingerprint = JSON.stringify([contextKey, compiled]);
  const current = useRef(fingerprint); current.current = fingerprint;
  const currentNotice = notice?.fingerprint === fingerprint ? notice : null;
  const copiedPrompt = copiedFingerprint === fingerprint;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; active.current?.abort(); }; }, []);
  const artStyleMeta = useMemo(() => getWebtoonArtStyle(scene.artStyle), [scene.artStyle]);
  const previewViewBox = useMemo(() => {
    const vw = 360;
    const vh = Math.max(1, Math.round((vw * compiled.height) / Math.max(1, compiled.width)));
    return { vw, vh };
  }, [compiled.height, compiled.width]);

  const handleAddCharacter = () => {
    const nextIdx = scene.characters.length + 1;
    setScene((prev) => ({
      ...prev,
      characters: [
        ...prev.characters,
        {
          id: `char-${nextIdx}`,
          name: `등장인물 ${nextIdx}`,
          consistencySeed: `CHAR-SEED-${nextIdx}`,
          pose: "대화 자세",
          expression: "미소",
          x: Math.min(0.82, 0.25 + nextIdx * 0.2),
          y: 0.6,
          scale: 0.92,
        },
      ],
    }));
  };

  const handleRemoveCharacter = (id: string) => {
    setScene((prev) => ({
      ...prev,
      characters: prev.characters.filter((ch) => ch.id !== id),
    }));
  };

  const handleGenerate = async () => {
    if (!onGenerateCutImage || active.current) return;
    const controller = new AbortController(); active.current = controller;
    const isCurrent = () => mounted.current && active.current === controller && !controller.signal.aborted && current.current === fingerprint;
    setBusy(true); setNotice(null);
    try {
      const receipt = await onGenerateCutImage(compiled, { signal: controller.signal });
      if (!isCurrent()) return;
      const verified = receipt && typeof receipt.receiptId === "string" && receipt.receiptId.trim().length > 0
        && ["prompt-prepared", "generation-submitted", "result-saved"].includes(receipt.stage);
      if (!verified) {
        setNotice({ text: t("요청 처리 결과를 확인하지 못했어요. 연결된 화면에서 확인해 주세요.", "The action result could not be confirmed. Check the connected screen."), error: true, fingerprint });
        return;
      }
      const text = receipt.stage === "prompt-prepared"
        ? t("컷 프롬프트를 준비했어요. 이미지 생성 화면에서 확인해 주세요.", "The panel prompt is prepared. Review it in the image creation screen.")
        : receipt.stage === "generation-submitted"
          ? t("생성 요청 접수를 확인했어요. 결과는 연결된 화면에서 확인해 주세요.", "The generation request was acknowledged. Check its result in the connected screen.")
          : t("생성 결과 저장을 확인했어요.", "The generated result was confirmed saved.");
      const href = receipt.stage === "prompt-prepared" && receipt.href?.startsWith("/studio/generate?") ? receipt.href : undefined;
      setNotice({ text, error: false, fingerprint, ...(href ? { href } : {}) });
    } catch (cause) {
      if (isCurrent()) setNotice({ text: cause instanceof Error ? cause.message : t("컷 프롬프트를 준비하지 못했어요.", "Could not prepare the panel prompt."), error: true, fingerprint });
    } finally {
      if (active.current === controller) { active.current = null; if (mounted.current) setBusy(false); }
    }
  };
  const cancel = () => {
    active.current?.abort(); active.current = null; setBusy(false);
    setNotice({ text: t("프롬프트 준비를 취소했어요.", "Prompt preparation was cancelled."), error: false, fingerprint });
  };
  const copyPrompt = async () => {
    const copied = await copyText(compiled.positivePrompt);
    if (!mounted.current || current.current !== fingerprint) return;
    setCopiedFingerprint(copied ? fingerprint : null);
    if (!copied) setNotice({ text: t("프롬프트를 복사하지 못했어요. 표시된 설명을 직접 선택해 복사해 주세요.", "The prompt could not be copied. Select and copy the displayed description."), error: true, fingerprint });
  };

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-panel p-4 text-fg [overflow-wrap:break-word] [word-break:keep-all] sm:p-5"
      aria-label="웹툰 모델러 및 이미지 생성 패널"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Camera className="size-4 shrink-0 text-fg-2" strokeWidth={1.5} aria-hidden="true" />
          <h3 className="text-sm font-medium leading-[1.4] tracking-[-0.01em] text-fg">
            웹툰 컷 모델러 · AI 이미지 생성
          </h3>
        </div>
        <span className="rounded-md border border-line bg-card px-2.5 py-1 text-xs font-medium tabular-nums text-fg-2">
          {compiled.width}×{compiled.height} · {compiled.renderPasses.length}패스
        </span>
      </header>

      <div className="grid gap-4 md:grid-cols-[1fr_220px]">
        <div className="order-2 flex min-w-0 flex-col gap-3 md:order-1">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs leading-[1.4] text-fg-2">
              <span>웹툰 화풍</span>
              <select
                value={scene.artStyle}
                onChange={(e) => {
                  const matched = WEBTOON_ART_STYLES.find((style) => style.id === e.target.value);
                  if (matched) setScene((prev) => ({ ...prev, artStyle: matched.id }));
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
              >
                {WEBTOON_ART_STYLES.map((style) => (
                  <option key={style.id} value={style.id}>
                    {style.labelKo}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs leading-[1.4] text-fg-2">
              <span>컷 비율</span>
              <select
                value={scene.aspectRatio}
                onChange={(e) => {
                  const matched = ASPECT_OPTIONS.find((ratio) => ratio === e.target.value);
                  if (matched) setScene((prev) => ({ ...prev, aspectRatio: matched }));
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
              >
                {ASPECT_OPTIONS.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs leading-[1.4] text-fg-2">
              <span>카메라 샷</span>
              <select
                value={scene.cameraShot}
                onChange={(e) => {
                  const matched = CAMERA_OPTIONS.find((opt) => opt.value === e.target.value);
                  if (matched) setScene((prev) => ({ ...prev, cameraShot: matched.value }));
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
              >
                {CAMERA_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.labelKo}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs leading-[1.4] text-fg-2">
              <span>조명 프리셋</span>
              <select
                value={scene.lighting}
                onChange={(e) => {
                  const matched = LIGHTING_OPTIONS.find((opt) => opt.value === e.target.value);
                  if (matched) setScene((prev) => ({ ...prev, lighting: matched.value }));
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
              >
                {LIGHTING_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.labelKo}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs leading-[1.4] text-fg-2">
            <span>배경 연출 프롬프트</span>
            <input
              type="text"
              value={scene.backgroundPrompt}
              onChange={(e) => setScene((prev) => ({ ...prev, backgroundPrompt: e.target.value }))}
              className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
            />
          </label>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium tabular-nums text-fg-2">
                배치 캐릭터 ({scene.characters.length}명)
              </span>
              <button
                type="button"
                onClick={handleAddCharacter}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 text-xs text-fg-2 transition-colors duration-150 hover:bg-raised"
              >
                <Plus className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                캐릭터 추가
              </button>
            </div>
            <ul className="flex flex-col gap-1.5">
              {scene.characters.map((ch) => (
                <li
                  key={ch.id}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-1.5 text-xs"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-medium text-fg">{ch.name}</span>{" "}
                    <span className="text-fg-3">({ch.consistencySeed}) · {ch.pose}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`${ch.name} 제거`}
                    onClick={() => handleRemoveCharacter(ch.id)}
                    className="grid min-h-11 min-w-11 shrink-0 place-items-center text-fg-3 transition-colors duration-150 hover:text-bad"
                  >
                    <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="order-1 flex flex-col items-center gap-2.5 rounded-lg border border-line bg-canvas p-2.5 md:order-2">
          <div
            className="max-w-[240px] w-full overflow-hidden rounded-md border border-line md:max-w-none"
            role="img"
            aria-label="웹툰 모델러 컷 프리뷰"
          >
            {/* 문자열 HTML 삽입 대신 React 선언적 SVG로 프리뷰를 렌더링해 DOM XSS 경로를 차단한다. */}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox={`0 0 ${previewViewBox.vw} ${previewViewBox.vh}`}
              width={previewViewBox.vw}
              height={previewViewBox.vh}
              className="block h-auto w-full"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={previewGradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={artStyleMeta.paletteHex[0]} />
                  <stop offset="100%" stopColor={artStyleMeta.paletteHex[1]} stopOpacity="0.35" />
                </linearGradient>
              </defs>
              <rect
                x={0}
                y={0}
                width={previewViewBox.vw}
                height={previewViewBox.vh}
                fill={`url(#${previewGradientId})`}
              />
              <line
                x1={0}
                y1={Math.round(previewViewBox.vh * 0.68)}
                x2={previewViewBox.vw}
                y2={Math.round(previewViewBox.vh * 0.68)}
                stroke={artStyleMeta.paletteHex[2]}
                strokeDasharray="6 4"
                opacity={0.35}
              />
              {scene.characters.map((ch) => {
                const cx = Math.round(Math.min(0.9, Math.max(0.1, ch.x)) * previewViewBox.vw);
                const cy = Math.round(Math.min(0.88, Math.max(0.2, ch.y)) * previewViewBox.vh);
                const rHead = Math.round(22 * ch.scale);
                const bodyW = Math.round(62 * ch.scale);
                const bodyH = Math.round(110 * ch.scale);
                return (
                  <g key={ch.id} data-character-id={ch.id}>
                    <rect
                      x={cx - bodyW / 2}
                      y={cy}
                      width={bodyW}
                      height={bodyH}
                      rx={18}
                      fill={artStyleMeta.paletteHex[1]}
                      stroke={artStyleMeta.paletteHex[2]}
                      strokeWidth={2.5}
                      opacity={0.88}
                    />
                    <circle
                      cx={cx}
                      cy={cy - rHead - 4}
                      r={rHead}
                      fill={artStyleMeta.paletteHex[0]}
                      stroke={artStyleMeta.paletteHex[2]}
                      strokeWidth={2.5}
                    />
                    <text
                      x={cx}
                      y={cy + bodyH + 18}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={600}
                      fill={artStyleMeta.paletteHex[2]}
                    >
                      {ch.name}
                    </text>
                  </g>
                );
              })}
              <rect
                x={10}
                y={10}
                width={previewViewBox.vw - 20}
                height={28}
                rx={6}
                className="fill-card"
                opacity={0.86}
              />
              <text x={20} y={28} fontSize={11} className="fill-fg">
                {`${artStyleMeta.labelKo} · ${scene.aspectRatio} · ${scene.cameraShot}`}
              </text>
            </svg>
          </div>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={busy || !onGenerateCutImage}
            aria-busy={busy}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-medium text-on-accent transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ImagePlus className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            {busy ? t("프롬프트 준비 중…", "Preparing prompt…") : t("컷 프롬프트 준비", "Prepare panel prompt")}
          </button>
          <p className="text-xs leading-5 text-fg-2">{t("단일 이미지 생성용 설명을 준비해요. 생성 화면에서 내용과 크기를 확인한 뒤 요청할 수 있어요.", "Prepare a single-image description, then review the prompt and size in the creation screen before submitting.")}</p>
          {busy ? <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line px-3 text-xs text-fg" onClick={cancel}>{t("준비 취소", "Cancel preparation")}</button> : null}
          {!onGenerateCutImage ? <p className="text-xs leading-5 text-fg-2">{t("이미지 생성 화면 연결이 없어요. 아래 프롬프트를 복사해 사용할 수 있어요.", "No image creation screen is connected. You can copy the prompt below.")}</p> : null}
          {currentNotice ? <p role={currentNotice.error ? "alert" : "status"} className={`text-xs leading-5 ${currentNotice.error ? "text-bad" : "text-fg-2"}`}>{currentNotice.text}</p> : null}
          {currentNotice?.href ? <Link to={currentNotice.href} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-accent px-3 text-xs font-semibold text-fg">{t("이미지 생성 화면에서 확인", "Review in the image creation screen")}</Link> : null}
        </div>
      </div>

      <details className="rounded-lg border border-line bg-card px-3 py-2 text-xs">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-medium text-fg-2 [&::-webkit-details-marker]:hidden">
          <span>컴파일된 생성 프롬프트 · 패스 계획</span>
          <span className="tabular-nums text-fg-3">{compiled.renderPasses.join(" → ")}</span>
        </summary>
        <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2.5">
          <p className="rounded-md border border-line bg-panel p-2.5 font-mono text-xs leading-[1.55] text-fg [word-break:normal]">
            {compiled.positivePrompt}
          </p>
          <button
            type="button"
            onClick={() => void copyPrompt()}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs text-fg-2 transition-colors duration-150 hover:bg-raised sm:w-auto sm:self-end"
          >
            {copiedPrompt ? (
              <Check className="size-3.5 shrink-0 text-good" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Copy className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            )}
            {copiedPrompt ? "프롬프트 복사됨" : "프롬프트 복사"}
          </button>
        </div>
      </details>

      <div className="rounded-lg border border-line bg-card px-3 py-2 text-xs">
        <button
          type="button"
          aria-expanded={visualSuitesLabOpen}
          onClick={() => setVisualSuitesLabOpen((prev) => !prev)}
          className="flex min-h-11 w-full items-center justify-between gap-2 text-left font-medium text-fg transition-colors duration-150 hover:text-accent"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Compass className="size-3.5 shrink-0 text-accent" strokeWidth={1.6} aria-hidden="true" />
            <span>비주얼 AI 4대 스튜디오 랩 (Firefly · CSP · Krita/ComfyUI · AI 페인터)</span>
          </span>
          <span className="shrink-0 text-fg-3">{visualSuitesLabOpen ? "접기" : "펼치기"}</span>
        </button>
        {visualSuitesLabOpen ? (
          <div className="mt-3 border-t border-line pt-3">
            <Suspense
              fallback={
                <p className="py-2 text-xs text-fg-3">비주얼 AI 4대 스튜디오 랩을 불러오는 중…</p>
              }
            >
              <LazyStudioVisualAi4SuitesPanel />
            </Suspense>
          </div>
        ) : null}
      </div>
    </section>
  );
}
