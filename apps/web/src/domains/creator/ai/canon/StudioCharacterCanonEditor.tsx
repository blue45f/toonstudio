// 캐릭터 캐논 등록·수정 폼.
// 이름·외모·의상·특징 태그를 입력받고, 레퍼런스 이미지는 세 가지 경로로 받는다.
//  1) 파일 업로드 — 캔버스에서 512px로 줄인 data URL로 저장한다.
//  2) 기본 아바타 — repo에 번들로 들어 있는 샘플 캐릭터 썸네일에서 고른다.
//  3) 3D 셰이퍼 — 스튜디오 내 3D 캐릭터 셰이퍼 화면으로 연결하고,
//     스냅샷 URL을 붙여넣을 수 있다(앱 경계가 달라 직접 import하지 않는다).
import { useRef, useState } from "react";
import { ImagePlus, Link2, Shapes, Compass, Trash2, UserRound } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  runAssistCharacterCanonArchitect,
  type CharacterCanonArchitectView,
} from "../assist/ai-creator-domain-assist";
import { aiStatusText } from "../studio-ai-status-i18n";
import { cn } from "@/shared/lib/utils";

import {
  CANON_APPEARANCE_MAX,
  CANON_NAME_MAX,
  CANON_OUTFIT_MAX,
  type CanonReferenceSource,
  type CanonSheetDraft,
  type CharacterCanonSheet,
} from "./studio-character-canon";
import { toRenderableReferenceImageSrc } from "./reference-image-src";
import { BUNDLED_CANON_AVATARS } from "./bundled-canon-avatars";
import { StudioCharacterWritingGuide } from "./StudioCharacterWritingGuide";

const REFERENCE_IMAGE_MAX_BYTES = 350_000;
const REFERENCE_IMAGE_MAX_EDGE = 512;

/** 업로드한 파일을 512px JPEG data URL로 줄인다. */
async function fileToCanonDataUrl(
  file: File,
): Promise<{ readonly ok: true; readonly dataUrl: string } | { readonly ok: false; readonly message: string }> {
  if (!file.type.startsWith("image/")) {
    return { ok: false, message: "이미지 파일만 올릴 수 있어요." };
  }
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    return { ok: false, message: aiStatusText("studio.aiStatus.canon.imageReadFailed", "이미지를 읽지 못했어요. 다른 파일로 올려 주세요.") };
  }
  const scale = Math.min(1, REFERENCE_IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    return { ok: false, message: aiStatusText("studio.aiStatus.canon.imageProcessFailed", "이미지를 처리할 수 없어요.") };
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  if (dataUrl.length > REFERENCE_IMAGE_MAX_BYTES * 1.4) {
    return { ok: false, message: "이미지가 너무 커요. 더 작은 파일로 올려 주세요." };
  }
  return { ok: true, dataUrl };
}

type ReferenceTab = "upload" | "avatar" | "shaper";

interface CanonEditorProps {
  readonly sheet?: CharacterCanonSheet | null;
  readonly initialDraft?: CanonSheetDraft | null;
  /** 검증 오류 목록을 돌려준다 — 비어 있으면 저장이 끝난 것으로 보고 부모가 닫는다. */
  readonly onSubmit: (draft: CanonSheetDraft) => readonly string[];
  readonly onCancel: () => void;
  readonly busy?: boolean;
}

export function StudioCharacterCanonEditor(props: CanonEditorProps) {
  return <CanonEditorForm key={props.sheet ? `sheet:${props.sheet.id}` : `new:${props.initialDraft?.writingGuide?.sourceId ?? "blank"}`} {...props} />;
}

function CanonEditorForm({ sheet, initialDraft, onSubmit, onCancel, busy }: CanonEditorProps) {
  const bt = useBilingual("canon.editor");
  const [original] = useState(() => sheet ?? initialDraft);
  const [name, setName] = useState(original?.name ?? "");
  const [appearance, setAppearance] = useState(original?.appearance ?? "");
  const [outfit, setOutfit] = useState(original?.outfit ?? "");
  const [tagsText, setTagsText] = useState(original?.tags.join(", ") ?? "");
  const [referenceImage, setReferenceImage] = useState<string | null>(original?.referenceImage ?? null);
  const [referenceSource, setReferenceSource] = useState<CanonReferenceSource | null>(original?.referenceSource ?? null);
  const [referenceLabel, setReferenceLabel] = useState<string | null>(original?.referenceLabel ?? null);
  const [tab, setTab] = useState<ReferenceTab>("upload");
  const [shaperUrl, setShaperUrl] = useState("");
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiCanonInsight, setAiCanonInsight] = useState<CharacterCanonArchitectView | null>(null);
  const [aiUnavailable, setAiUnavailable] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const renderableReferenceImageSrc = toRenderableReferenceImageSrc(referenceImage, document.baseURI);

  const handleRunClaudeCanonArchitect = async () => {
    if (aiDrafting || busy) return;
    setAiDrafting(true);
    setAiUnavailable(false);
    try {
      const existingTags = tagsText
        .split(/[,，\n]/u)
        .map((t) => t.trim())
        .filter(Boolean);
      const view = await runAssistCharacterCanonArchitect({
        name: name.trim() || "유진",
        roughNotes: [appearance.trim(), outfit.trim()].filter(Boolean).join(" / "),
        existingTags,
      });
      // AI를 못 쓸 때 돌아오는 예시 문구는 이 캐릭터와 상관없으므로 작가가 쓴 칸을 덮지 않는다.
      if (view.source !== "claude-live") {
        setAiUnavailable(true);
        return;
      }
      setAppearance(view.appearanceKo);
      setOutfit(view.outfitKo);
      if (view.traitTags.length > 0) {
        setTagsText(view.traitTags.join(", "));
      }
      setAiCanonInsight(view);
    } finally {
      setAiDrafting(false);
    }
  };

  const pickReference = (image: string | null, source: CanonReferenceSource | null, label: string | null) => {
    setReferenceImage(image);
    setReferenceSource(source);
    setReferenceLabel(label);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file || uploading) return;
    setUploading(true);
    setUploadMessage(null);
    const result = await fileToCanonDataUrl(file);
    setUploading(false);
    if (!result.ok) {
      setUploadMessage(result.message);
      return;
    }
    pickReference(result.dataUrl, "upload", bt("업로드 이미지", "Uploaded image"));
  };

  const submit = () => {
    const draft: CanonSheetDraft = {
      name,
      appearance,
      outfit,
      tags: tagsText.split(/[,，\n]/u).map((tag) => tag.trim()).filter(Boolean),
      referenceImage,
      referenceSource,
      referenceLabel,
      ...(original?.writingGuide ? { writingGuide: original.writingGuide } : {}),
    };
    const validation = onSubmit(draft);
    setErrors(validation);
  };

  const tabs: readonly { readonly id: ReferenceTab; readonly label: string; readonly icon: typeof ImagePlus }[] = [
    { id: "upload", label: bt("업로드", "Upload"), icon: ImagePlus },
    { id: "avatar", label: bt("기본 아바타", "Sample avatars"), icon: UserRound },
    { id: "shaper", label: bt("3D 캐릭터 작업실", "3D Character Studio"), icon: Shapes },
  ];

  return (
    <div className="space-y-3 [word-break:keep-all]">
      {original?.writingGuide ? <StudioCharacterWritingGuide guide={original.writingGuide} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/25 bg-accent/5 px-3 py-2">
        <span className="text-xs font-semibold text-fg-2">
          {bt(
            "캐릭터 이름이나 짧은 키워드만 적어도 AI가 컷마다 같은 얼굴을 유지하도록 외모, 의상, 시드 태그를 설계해요.",
            "Enter a character name or a few keywords and AI drafts the appearance, outfit, and seed lock tags that keep the character consistent across cuts.",
          )}
        </span>
        <button
          type="button"
          data-testid="canon-claude-auto-architect-btn"
          disabled={Boolean(busy) || aiDrafting}
          onClick={() => void handleRunClaudeCanonArchitect()}
          className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-on-accent hover:bg-accent/90 disabled:opacity-60"
        >
          <Compass size={13} aria-hidden />
          {aiDrafting
            ? bt("AI 캐논 설계 중...", "Drafting with AI...")
            : bt("AI로 외모, 의상, 태그 자동 완성", "Auto-fill canon with AI")}
        </button>
      </div>
      {aiUnavailable ? (
        <p data-testid="canon-ai-unavailable-notice" role="status" className="text-xs text-fg-3">
          {bt(
            "지금은 AI에 연결하지 못해 입력한 내용을 그대로 두었어요. 잠시 후 다시 시도해 주세요.",
            "Couldn't reach AI right now, so your entries were left as they are. Please try again shortly.",
          )}
        </p>
      ) : null}
      {aiCanonInsight ? (
        <div
          data-testid="canon-claude-insight-box"
          className="space-y-1 rounded-lg border border-line bg-raised/50 px-3 py-2 text-xs text-fg-2"
        >
          <p>
            <strong className="text-accent">영문 시드 락 토큰:</strong>{" "}
            {aiCanonInsight.englishPromptLockTokens}
          </p>
          <p>
            <strong className="text-fg">말투·보이스 가이드:</strong>{" "}
            {aiCanonInsight.speechStyleSummaryKo}
          </p>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-fg-2">
          {bt("캐릭터 이름", "Character name")}
          <input
            value={name}
            onChange={(event) => setName(event.target.value.slice(0, CANON_NAME_MAX))}
            placeholder={bt("예: 유진", "e.g. Yujin")}
            disabled={busy}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none focus:border-accent disabled:opacity-60"
          />
        </label>
        <label className="block text-xs font-semibold text-fg-2">
          {bt("특징 태그 (쉼표로 구분)", "Trait tags (comma separated)")}
          <input
            value={tagsText}
            onChange={(event) => setTagsText(event.target.value.slice(0, 400))}
            placeholder={bt("예: 안경, 왼쪽 눈 밑 점, 차분함", "e.g. glasses, mole under left eye, calm")}
            disabled={busy}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none focus:border-accent disabled:opacity-60"
          />
        </label>
      </div>

      <label className="block text-xs font-semibold text-fg-2">
        {bt("외모 설명", "Appearance")}
        <textarea
          value={appearance}
          onChange={(event) => setAppearance(event.target.value.slice(0, CANON_APPEARANCE_MAX))}
          placeholder={bt("얼굴 생김새, 머리 스타일·색, 눈, 체형: AI가 매 컷마다 똑같이 그리도록 자세히 적어 주세요.", "Face, hairstyle and color, eyes, build — describe in detail so the AI draws the same character every panel.")}
          rows={3}
          disabled={busy}
          className="mt-1 w-full resize-y rounded-lg border border-line bg-card px-3 py-2 text-sm leading-relaxed text-fg outline-none focus:border-accent disabled:opacity-60"
        />
      </label>

      <label className="block text-xs font-semibold text-fg-2">
        {bt("의상", "Outfit")}
        <textarea
          value={outfit}
          onChange={(event) => setOutfit(event.target.value.slice(0, CANON_OUTFIT_MAX))}
          placeholder={bt("예: 남색 교복 재킷, 붉은 넥타이, 검은 로퍼", "e.g. navy school blazer, red necktie, black loafers")}
          rows={2}
          disabled={busy}
          className="mt-1 w-full resize-y rounded-lg border border-line bg-card px-3 py-2 text-sm leading-relaxed text-fg outline-none focus:border-accent disabled:opacity-60"
        />
      </label>

      <fieldset>
        <legend className="text-xs font-semibold text-fg-2">{bt("레퍼런스 이미지", "Reference image")}</legend>
        <div className="mt-1 flex gap-1" role="tablist" aria-label={bt("레퍼런스 출처", "Reference source")}>
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              disabled={busy}
              className={cn(
                "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold",
                tab === id ? "border-accent/50 bg-accent-soft text-fg" : "border-line bg-card text-fg-3 hover:text-fg",
              )}
            >
              <Icon size={14} aria-hidden />
              {label}
            </button>
          ))}
        </div>

        {tab === "upload" ? (
          <div className="mt-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label={bt("레퍼런스 이미지 파일 선택", "Choose reference image file")}
              onChange={(event) => {
                void handleFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy || uploading}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold hover:bg-raised disabled:opacity-60"
            >
              <ImagePlus size={14} aria-hidden />
              {uploading ? bt("처리 중…", "Processing…") : bt("이미지 파일 올리기", "Upload image file")}
            </button>
            {uploadMessage ? <p role="alert" className="mt-1 text-xs text-bad">{uploadMessage}</p> : null}
          </div>
        ) : null}

        {tab === "avatar" ? (
          <ul className="mt-2 grid grid-cols-4 gap-2" aria-label={bt("기본 아바타 목록", "Sample avatar list")}>
            {BUNDLED_CANON_AVATARS.map((avatar) => {
              const selected = referenceImage === avatar.thumbnail;
              return (
                <li key={avatar.id}>
                  <button
                    type="button"
                    onClick={() => pickReference(avatar.thumbnail, "avatar", bt("기본 아바타", "Sample avatar") + ` · ${avatar.name}`)}
                    aria-pressed={selected}
                    disabled={busy}
                    className={cn(
                      "group w-full overflow-hidden rounded-lg border bg-card",
                      selected ? "border-accent ring-2 ring-accent/40" : "border-line hover:border-accent/40",
                    )}
                  >
                    <span className="block aspect-square bg-raised">
                      <img src={avatar.thumbnail} alt={avatar.name} loading="lazy" className="size-full object-cover" />
                    </span>
                    <span className="block truncate px-1 py-1 text-center text-xs text-fg-3 group-hover:text-fg">{avatar.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {tab === "shaper" ? (
          <div className="mt-2 rounded-lg border border-line bg-card p-3 text-xs leading-relaxed text-fg-2">
            <p>
              {bt(
                "3D 캐릭터 작업실에서 만든 캐릭터의 스냅샷을 레퍼런스로 쓸 수 있어요. 작업실에서 스냅샷을 저장한 뒤 아래에 붙여넣거나 파일로 올리세요.",
                "Use a snapshot from the 3D Character Studio as reference. Save a snapshot in the character studio, then paste it below or upload the file.",
              )}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a
                href="/studio/assets/characters/new"
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold hover:bg-raised"
              >
                <Shapes size={14} aria-hidden />
                {bt("3D 캐릭터 작업실 열기", "Open 3D Character Studio")}
              </a>
            </div>
            <label className="mt-2 block text-xs font-semibold text-fg-3">
              {bt("스냅샷 URL 붙여넣기", "Paste snapshot URL")}
              <span className="mt-1 flex gap-1">
                <input
                  id="canon-shaper-url"
                  type="url"
                  inputMode="url"
                  value={shaperUrl}
                  onChange={(event) => setShaperUrl(event.target.value)}
                  placeholder="https://…"
                  disabled={busy}
                  className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2 text-xs text-fg outline-none focus:border-accent disabled:opacity-60"
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    const trimmed = shaperUrl.trim();
                    if (trimmed) {
                      pickReference(trimmed, "shaper", bt("3D 캐릭터 작업실 스냅샷", "3D Character Studio snapshot"));
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const trimmed = shaperUrl.trim();
                    if (trimmed) {
                      pickReference(trimmed, "shaper", bt("3D 캐릭터 작업실 스냅샷", "3D Character Studio snapshot"));
                    }
                  }}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-semibold hover:bg-raised disabled:opacity-60"
                >
                  <Link2 size={13} aria-hidden />
                  {bt("적용", "Apply")}
                </button>
              </span>
            </label>
          </div>
        ) : null}

        {renderableReferenceImageSrc ? (
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-line bg-card p-2">
            <img src={renderableReferenceImageSrc} alt={bt("선택된 레퍼런스", "Selected reference")} className="h-12 w-12 shrink-0 rounded object-cover" />
            <p className="min-w-0 flex-1 truncate text-xs text-fg-2">{referenceLabel ?? bt("레퍼런스 이미지", "Reference image")}</p>
            <button
              type="button"
              onClick={() => pickReference(null, null, null)}
              disabled={busy}
              aria-label={bt("레퍼런스 이미지 제거", "Remove reference image")}
              className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg-3 hover:bg-raised hover:text-bad disabled:opacity-60"
            >
              <Trash2 size={14} aria-hidden />
            </button>
          </div>
        ) : null}
      </fieldset>

      {errors.length > 0 ? (
        <ul role="alert" className="space-y-1 rounded-lg border border-bad/30 bg-bad/10 p-2 text-xs text-bad">
          {errors.map((error) => <li key={error}>{error}</li>)}
        </ul>
      ) : null}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="min-h-11 flex-1 rounded-lg bg-accent px-4 text-sm font-bold text-on-accent hover:bg-accent/90 disabled:opacity-60"
        >
          {sheet ? bt("캐논 저장", "Save canon") : bt("캐논 등록", "Register canon")}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="min-h-11 rounded-lg border border-line bg-card px-4 text-sm font-semibold hover:bg-raised disabled:opacity-60"
        >
          {bt("취소", "Cancel")}
        </button>
      </div>
    </div>
  );
}
