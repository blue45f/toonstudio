/**
 * 멀티모달 원고/참조 이미지 첨부 및 브라우저 기본 음성 입력·낭독 컴포저 바.
 *
 * - `.txt` / `.md` / 텍스트 PDF: 기존 원고 백업·교체가 성공한 뒤 적용 결과를 알린다.
 * - `.png` / `.jpg` / `.webp` 파일: DataURL을 읽고 오프스크린 캔버스(또는 결정론 폴백)로
 *   대표 OKLCH 스와치를 추출해 인물·배경·소품 일관성 소재로 즉시 등록한다.
 * - 브라우저 내장 SpeechRecognition(ko-KR / en-US) 받아쓰기 + speechSynthesis 대사 읽어주기(₩0).
 */
import {
  ImagePlus,
  Mic,
  MicOff,
  Paperclip,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useGeneratedVideoWorkAuthority } from "../../generative/use-generated-video-work-authority";
import type { GeneratedVideoProjectScope } from "../../generative/generated-video-project";
import { manuscriptImportErrorText, readStoryManuscript } from "./story-manuscript-import";
import type { PlotrAssetCategory } from "./plotr-types";
import {
  computeOklchSwatchFromChannels,
  deriveDeterministicOklchSwatch,
} from "./story-asset-snapshot-vault";

interface BrowserSpeechRecognitionAlternative {
  readonly transcript: string;
}

interface BrowserSpeechRecognitionResultItem {
  readonly isFinal: boolean;
  readonly 0?: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  readonly results: ArrayLike<BrowserSpeechRecognitionResultItem>;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

interface SpeechWindow extends Window {
  readonly SpeechRecognition?: BrowserSpeechRecognitionCtor;
  readonly webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
}

export interface AttachedReferenceImagePayload {
  readonly category: PlotrAssetCategory;
  readonly name: string;
  readonly dataUrl: string;
  readonly swatchOklch: string;
  readonly fileName: string;
}

export interface StoryMultimodalComposerBarProps {
  readonly onAttachManuscript: (text: string, fileName: string, guard: () => boolean) => boolean | Promise<boolean>;
  readonly onAttachReferenceImage: (payload: AttachedReferenceImagePayload, guard: () => boolean) => boolean | Promise<boolean>;
  readonly onVoiceTranscript: (transcript: string) => void;
  readonly speechPreviewText: string;
  readonly attachmentScope?: GeneratedVideoProjectScope;
  readonly captureAttachmentTarget?: () => (() => boolean);
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function hasSpeechSynthesisSupport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.speechSynthesis !== "undefined" &&
    typeof window.speechSynthesis.speak === "function" &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

function stripExtension(fileName: string): string {
  const idx = fileName.lastIndexOf(".");
  return (idx > 0 ? fileName.slice(0, idx) : fileName).trim() || "첨부 참조 소재";
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했어요."));
    reader.readAsDataURL(file);
  });
}

async function extractDominantOklchSwatch(
  dataUrl: string,
  seed: string,
): Promise<string> {
  const fallback = deriveDeterministicOklchSwatch(`${seed}:${dataUrl.slice(0, 64)}`);
  if (typeof document === "undefined" || typeof Image === "undefined") {
    return fallback;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 12;
    canvas.height = 12;
    const ctx = canvas.getContext("2d");
    if (!ctx) return fallback;
      const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        const timer = window.setTimeout(() => resolve(null), 200);
        img.onload = () => { window.clearTimeout(timer); resolve(img); };
        img.onerror = () => { window.clearTimeout(timer); resolve(null); };
        img.src = dataUrl;
      });
      if (!loaded) return fallback;
      ctx.drawImage(loaded, 0, 0, 12, 12);
      const { data } = ctx.getImageData(0, 0, 12, 12);
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i + 3] ?? 0) < 32) continue;
        rSum += data[i] ?? 0;
        gSum += data[i + 1] ?? 0;
        bSum += data[i + 2] ?? 0;
        count += 1;
      }
      if (count === 0) return fallback;
      return computeOklchSwatchFromChannels(
        Math.round(rSum / count),
        Math.round(gSum / count),
        Math.round(bSum / count),
      );
  } catch {
    return fallback;
  }
}

export function StoryMultimodalComposerBar({
  onAttachManuscript,
  onAttachReferenceImage,
  onVoiceTranscript,
  speechPreviewText,
  attachmentScope,
  captureAttachmentTarget,
}: StoryMultimodalComposerBarProps) {
  const t = useBilingual("studio.storyImport");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileWork = useRef<AbortController | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const [imageCategory, setImageCategory] = useState<PlotrAssetCategory>("character");
  const [speechLang, setSpeechLang] = useState<"ko-KR" | "en-US">("ko-KR");
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [feedbackKo, setFeedbackKo] = useState<string | null>(null);
  const [lastSwatch, setLastSwatch] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const captureAuthority = useGeneratedVideoWorkAuthority(attachmentScope, fileWork, (controller) => {
    if (fileWork.current !== controller) return;
    fileWork.current = null;
    setImporting(false);
    setFeedbackKo(null);
  });

  const sttSupported = getSpeechRecognitionCtor() !== null;
  const ttsSupported = hasSpeechSynthesisSupport();

  useEffect(() => {
    return () => {
      try { recognitionRef.current?.stop(); } catch { /* 무시 */ }
      if (hasSpeechSynthesisSupport()) {
        try { window.speechSynthesis.cancel(); } catch { /* 무시 */ }
      }
    };
  }, []);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    fileWork.current?.abort();
    const pending = new AbortController();
    fileWork.current = pending;
    const current = captureAuthority(pending);
    const target = captureAttachmentTarget?.() ?? (() => true);
    const canApply = () => current() && target();
    const lower = file.name.toLowerCase();
    setImporting(true);
    setFeedbackKo(t("파일을 읽는 중이에요.", "Reading the file."));
    let applying = false;
    try {
      if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".pdf") || file.type.startsWith("text/") || file.type === "application/pdf") {
        const text = await readStoryManuscript(file, pending.signal);
        if (!current()) return;
        applying = true;
        setFeedbackKo(t("이전 원고를 보관하고 적용하는 중이에요.", "Preserving the previous manuscript and applying the import."));
        const applied = canApply() && await onAttachManuscript(text, file.name, canApply);
        if (current()) setFeedbackKo(applied
          ? t("원고를 대본 편집기에 불러왔어요.", "The manuscript was imported into the script editor.")
          : t("원고를 적용하지 않았어요. 현재 원고와 저장 상태를 확인한 뒤 다시 선택해 주세요.", "The manuscript was not applied. Check the current document and save status, then select the file again."));
        return;
      }
      if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".webp") || file.type.startsWith("image/")) {
        const dataUrl = await readFileAsDataUrl(file);
        if (!dataUrl || !current()) return;
        const swatchOklch = await extractDominantOklchSwatch(dataUrl, file.name);
        if (!current()) return;
        const assetName = stripExtension(file.name);
        applying = true;
        const applied = canApply() && await onAttachReferenceImage({
          category: imageCategory,
          name: assetName,
          dataUrl,
          swatchOklch,
          fileName: file.name,
        }, canApply);
        if (!current()) return;
        if (applied) setLastSwatch(swatchOklch);
        setFeedbackKo(applied
          ? t("참조 이미지를 일관성 소재로 등록했어요.", "The reference image was added to the consistency assets.")
          : t("참조 이미지를 적용하지 않았어요. 현재 원고를 확인해 주세요.", "The reference image was not applied. Check the current document."));
        return;
      }
      setFeedbackKo(t("원고(.txt, .md, .pdf) 또는 참조 이미지(.png, .jpg, .webp)를 선택해 주세요.", "Choose a manuscript (.txt, .md, .pdf) or reference image (.png, .jpg, .webp)."));
    } catch (cause) {
      if (current()) setFeedbackKo(applying
        ? t("파일을 적용하지 못했어요. 현재 원고와 저장 상태를 확인해 주세요.", "The file could not be applied. Check the current document and save status.")
        : manuscriptImportErrorText(cause, t));
    } finally {
      if (fileWork.current === pending) { fileWork.current = null; setImporting(false); }
    }
  };

  const cancelImport = () => {
    fileWork.current?.abort(); fileWork.current = null;
    setImporting(false);
    setFeedbackKo(t("파일 가져오기를 취소했어요.", "File import canceled."));
  };

  const handleToggleVoiceDictation = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const recognition = new Ctor();
    recognition.lang = speechLang;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const collected: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        const text = event.results[i]?.[0]?.transcript?.trim();
        if (text) collected.push(text);
      }
      const joined = collected.join(" ").trim();
      if (joined) {
        onVoiceTranscript(joined);
        setFeedbackKo(`음성으로 받아쓴 문장을 반영했어요: "${joined.slice(0, 28)}"`);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      setFeedbackKo("음성 인식이 중단되었어요. 마이크 권한을 확인해 주세요.");
    };
    recognition.onend = () => {
      setListening(false);
    };
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const handleToggleSpeak = () => {
    if (!ttsSupported) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const cleanText = speechPreviewText.trim();
    if (!cleanText) {
      setFeedbackKo("먼저 대본이나 컷 대사를 입력해 주세요.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanText.slice(0, 600));
    utterance.lang = speechLang;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div
      data-testid="story-multimodal-composer-bar"
      className="space-y-2 rounded-xl border border-line bg-card/90 p-2.5"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md,.pdf,.png,.jpg,.jpeg,.webp,text/plain,text/markdown,application/pdf,image/png,image/jpeg,image/webp"
          aria-label="원고 또는 참조 이미지 파일 붙이기"
          data-testid="story-multimodal-file-input"
          onChange={(e) => void handleFileChange(e)}
          className="sr-only"
        />

        <select
          aria-label="참조 이미지 등록 분류"
          data-testid="story-multimodal-image-category"
          value={imageCategory}
          onChange={(e) => setImageCategory(e.target.value as PlotrAssetCategory)}
          className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg"
        >
          <option value="character">인물 참조</option>
          <option value="location">배경 참조</option>
          <option value="prop">소품 참조</option>
        </select>

        <button
          type="button"
          data-testid="story-attach-file-btn"
          aria-busy={importing}
          onClick={() => fileInputRef.current?.click()}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Paperclip className="size-3.5 text-accent" aria-hidden="true" />
          <span>{t("파일 붙이기 (.txt·.md·PDF·이미지)", "Attach file (.txt·.md·PDF·image)")}</span>
        </button>
        {importing ? <button type="button" onClick={cancelImport} className={`${BTN} border-line bg-panel text-fg`}>
          {t("가져오기 취소", "Cancel import")}
        </button> : null}

        <select
          aria-label="음성 인식 및 낭독 언어"
          data-testid="story-voice-lang-select"
          value={speechLang}
          onChange={(e) => setSpeechLang(e.target.value as "ko-KR" | "en-US")}
          className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg"
        >
          <option value="ko-KR">한국어</option>
          <option value="en-US">English</option>
        </select>

        <button
          type="button"
          data-testid="story-voice-dictate-btn"
          aria-pressed={listening}
          disabled={!sttSupported}
          title={
            sttSupported
              ? "브라우저 기본 음성 인식으로 줄거리를 말해서 입력해요"
              : "현재 브라우저에서는 음성 인식을 지원하지 않아요"
          }
          onClick={handleToggleVoiceDictation}
          className={`${BTN} disabled:opacity-45 ${
            listening
              ? "border-accent bg-accent text-on-accent"
              : "border-line bg-panel text-fg hover:bg-raised"
          }`}
        >
          {listening ? (
            <>
              <MicOff className="size-3.5" aria-hidden="true" />
              <span>듣는 중… 멈추기</span>
              <svg viewBox="0 0 24 12" aria-hidden="true" className="h-3 w-6">
                <rect x={2} y={4} width={2.5} height={4} rx={1} fill="currentColor" />
                <rect x={7} y={1.5} width={2.5} height={9} rx={1} fill="currentColor" />
                <rect x={12} y={3} width={2.5} height={6} rx={1} fill="currentColor" />
                <rect x={17} y={1} width={2.5} height={10} rx={1} fill="currentColor" />
              </svg>
            </>
          ) : (
            <>
              <Mic className="size-3.5 text-accent" aria-hidden="true" />
              <span>말로 줄거리 입력</span>
            </>
          )}
        </button>

        <button
          type="button"
          data-testid="story-voice-readaloud-btn"
          aria-pressed={speaking}
          disabled={!ttsSupported || !speechPreviewText.trim()}
          title={
            !ttsSupported
              ? "현재 브라우저에서는 음성 읽어주기를 지원하지 않아요"
              : !speechPreviewText.trim()
                ? "먼저 대본이나 컷을 만들어 주세요"
                : "현재 컷 지문과 대사를 브라우저 음성으로 읽어 줘요"
          }
          onClick={handleToggleSpeak}
          className={`${BTN} disabled:opacity-45 ${
            speaking
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-panel text-fg hover:bg-raised"
          }`}
        >
          {speaking ? (
            <>
              <VolumeX className="size-3.5" aria-hidden="true" />
              <span>읽기 멈춤</span>
            </>
          ) : (
            <>
              <Volume2 className="size-3.5 text-accent" aria-hidden="true" />
              <span>컷 대사 읽어주기</span>
            </>
          )}
        </button>

        {lastSwatch ? (
          <span
            data-testid="story-extracted-swatch-badge"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg-2"
          >
            <ImagePlus className="size-3.5 text-accent" aria-hidden="true" />
            <span
              aria-hidden="true"
              className="size-3 rounded-full border border-line"
              style={{ backgroundColor: lastSwatch }}
            />
            <span>추출 색 반영됨</span>
          </span>
        ) : null}
      </div>

      {feedbackKo ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="story-multimodal-feedback"
          className="text-xs text-fg-2 [word-break:keep-all]"
        >
          {feedbackKo}
        </p>
      ) : null}
    </div>
  );
}

export default StoryMultimodalComposerBar;
