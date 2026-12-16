import { useEffect, useId, useRef, useState } from "react";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import type { ProductionCommandExecutor } from "./production-command-execution";
import {
  prepareProductionProjectCoverUpload, productionProjectCoverFileError,
  PRODUCTION_PROJECT_COVER_FILE_ACCEPT, PRODUCTION_PROJECT_COVER_MAX_DATA_URL_CHARS,
  type PreparedProductionProjectCover,
} from "./production-project-cover-upload";
import { ProductionSectionCard } from "./production-ui";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function isCoverImageUrl(value: string): boolean {
  return value.length <= PRODUCTION_PROJECT_COVER_MAX_DATA_URL_CHARS
    && (value.startsWith("https://") || value.startsWith("data:image/"));
}

/** 파일은 서버에서 준비한 파생본을 미리 본 뒤, 기존 표지 명령이 성공해야 정본에 저장된다. */
export function ProductionProjectCoverSettings({
  aggregate,
  execute,
  canEdit,
  isDemo = false,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute?: ProductionCommandExecutor;
  readonly canEdit: boolean;
  readonly isDemo?: boolean;
}) {
  const bt = useBilingual("ProductionProjectCoverSettings");
  const fileInputId = useId();
  const fileDescriptionId = useId();
  const current = aggregate.coverImageUrl ?? null;
  const [draft, setDraft] = useState(current ?? "");
  const [draftRevision, setDraftRevision] = useState(aggregate.revision);
  const [prepared, setPrepared] = useState<(PreparedProductionProjectCover & { readonly name: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const epoch = useRef(0);
  const savingNow = useRef(false);
  useEffect(() => {
    epoch.current += 1;
    request.current?.abort();
    request.current = null;
    savingNow.current = false;
    setDraft(current ?? "");
    setPrepared(null);
    setError(null);
    setUploading(false);
    setSaving(false);
    return () => {
      epoch.current += 1;
      request.current?.abort();
    };
  }, [aggregate.projectId, current, canEdit, isDemo]);

  const editable = Boolean(canEdit && execute);
  const trimmed = draft.trim();
  const dirty = trimmed !== (current ?? "");
  const preview = prepared?.coverImageUrl ?? current;

  const save = async (value: string | null, expectedRevision: number) => {
    if (!editable || !execute || savingNow.current || request.current) return;
    const operation = ++epoch.current;
    savingNow.current = true;
    setSaving(true);
    setError(null);
    try {
      await execute(
        { type: "set-project-cover", coverImageUrl: value },
        value
          ? bt("프로젝트 표지를 저장했어요.", "Project cover saved.")
          : bt("프로젝트 표지를 지웠어요.", "Project cover removed."),
        { expectedRevision },
      );
    } catch {
      if (operation === epoch.current) {
        setError(bt("표지를 저장하지 못했어요. 프로젝트의 최신 상태를 확인하고 다시 시도해 주세요.", "Could not save the cover. Check the latest project state and try again."));
      }
    } finally {
      if (operation === epoch.current) {
        savingNow.current = false;
        setSaving(false);
      }
    }
  };

  const onSave = () => {
    if (trimmed.length > PRODUCTION_PROJECT_COVER_MAX_DATA_URL_CHARS) {
      setError(bt("표지 이미지가 저장 크기를 넘었어요. 입력한 원본은 그대로 두었어요.", "The cover exceeds the storage limit. Your original input is unchanged."));
      return;
    }
    if (trimmed && !isCoverImageUrl(trimmed)) {
      setError(bt("표지는 https:// 주소나 data:image/ 데이터여야 하며 2,000,000자 이하여야 해요.", "The cover must be an https:// URL or a data:image/ value of at most 2,000,000 characters."));
      return;
    }
    void save(trimmed ? trimmed : null, draftRevision);
  };

  const prepareFile = async (file: File) => {
    if (!editable || isDemo || savingNow.current) return;
    const invalid = productionProjectCoverFileError(file);
    if (invalid) {
      setError(invalid === "size"
        ? bt("비어 있지 않은 5MiB 이하 파일을 선택해 주세요.", "Choose a non-empty file no larger than 5 MiB.")
        : bt("PNG 또는 JPEG 파일을 선택해 주세요. GIF와 WebP는 지원하지 않아요.", "Choose a PNG or JPEG file. GIF and WebP are not supported."));
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const operation = ++epoch.current;
    const expectedRevision = aggregate.revision;
    setUploading(true);
    setError(null);
    try {
      const next = await prepareProductionProjectCoverUpload(aggregate.projectId, file, controller.signal);
      if (controller.signal.aborted || operation !== epoch.current) return;
      setPrepared({ ...next, name: file.name });
      setDraft(next.coverImageUrl);
      setDraftRevision(expectedRevision);
    } catch {
      if (!controller.signal.aborted && operation === epoch.current) {
        setError(bt("표지 파일을 준비하지 못했어요. PNG/JPEG 형식과 이미지 크기를 확인한 뒤 다시 시도해 주세요.", "Could not prepare the cover file. Check the PNG/JPEG format and image dimensions, then try again."));
      }
    } finally {
      if (operation === epoch.current) {
        request.current = null;
        setUploading(false);
      }
    }
  };

  const cancelUpload = () => {
    epoch.current += 1;
    request.current?.abort();
    request.current = null;
    setUploading(false);
  };

  return (
    <ProductionSectionCard
      title={bt("프로젝트 표지", "Project cover")}
      description={bt(
        "모든 제작 화면 상단에 표시되는 대표 이미지예요. 연결된 작품의 표지가 기본값이며, 여기서 지정한 값이 우선해요.",
        "The representative image shown at the top of every production surface. The linked work's cover is the default; a value set here takes precedence.",
      )}
    >
      <div className="flex flex-wrap items-start gap-4" aria-busy={saving || uploading}>
        {preview ? (
          <img src={preview} alt={prepared ? bt("저장 전 표지 미리보기", "Cover preview before saving") : ""} className="h-28 w-[5.25rem] shrink-0 rounded-xl border border-line object-cover" loading="lazy" />
        ) : (
          <span aria-hidden="true" className="flex h-28 w-[5.25rem] shrink-0 items-center justify-center rounded-xl border border-dashed border-line bg-panel text-2xl font-bold text-fg-3">
            {aggregate.title.trim().charAt(0) || "?"}
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          {prepared ? (
            <p className="text-xs text-fg-2" role="status">{bt(
              `${prepared.name} · ${prepared.width}×${prepared.height}px 미리보기예요. 표지 저장을 눌러 적용하세요.`,
              `${prepared.name} · ${prepared.width}×${prepared.height}px preview. Select Save cover to apply it.`,
            )}</p>
          ) : current ? (
            <p className="truncate text-xs text-fg-3">{current.startsWith("data:image/") ? bt("저장된 표지 이미지", "Saved cover image") : current}</p>
          ) : (
            <p className="text-xs text-fg-3">{bt("아직 지정한 표지가 없어요. 헤더에는 제목 이니셜 타일로 표시돼요.", "No cover set yet. The header shows a title-initial tile instead.")}</p>
          )}
          {editable ? (
            <>
              {!isDemo ? (
                <div className="space-y-1">
                  <label htmlFor={fileInputId} className="block text-xs font-semibold text-fg-2">{bt("표지 이미지 파일", "Cover image file")}</label>
                  <input id={fileInputId} aria-describedby={fileDescriptionId} type="file" accept={PRODUCTION_PROJECT_COVER_FILE_ACCEPT} disabled={saving || uploading}
                    className="block min-h-11 w-full max-w-full rounded-xl border border-line bg-card p-2 text-sm"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void prepareFile(file);
                    }} />
                  <p id={fileDescriptionId} className="block text-xs leading-5 text-fg-3">{bt(
                    "PNG/JPEG · 최대 5MiB, 1,600만 픽셀. GIF/WebP는 지원하지 않아요. 투명도를 유지한 최대 512px 표지용 이미지를 저장하며 원본 파일은 보관하지 않아요.",
                    "PNG/JPEG · up to 5 MiB and 16 million pixels. GIF/WebP are not supported. Saves a cover image up to 512px with transparency preserved; the original file is not retained.",
                  )}</p>
                </div>
              ) : <p className="text-xs text-fg-3">{bt("샘플 프로젝트에서는 파일을 서버에 올리지 않아요.", "Files are not uploaded to the server in a sample project.")}</p>}
              {uploading ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-fg-2" role="status">{bt("표지 파일을 확인하는 중이에요.", "Checking the cover file.")}</p>
                  <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} onClick={cancelUpload}>{bt("파일 준비 취소", "Cancel file preparation")}</button>
                </div>
              ) : null}
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-fg-2">{bt("표지 이미지 주소", "Cover image URL")}</span>
                <input
                  className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  value={prepared ? "" : draft} disabled={saving || uploading}
                  onChange={(event) => { setPrepared(null); setDraft(event.target.value); setDraftRevision(aggregate.revision); setError(null); }}
                  placeholder={prepared ? bt("파일 대신 주소를 사용하려면 입력하세요.", "Enter a URL to use instead of the file.") : "https://…"}
                  inputMode="url"
                />
              </label>
              {error ? <p className="text-xs font-semibold text-bad" role="alert">{error}</p> : null}
              <div className="flex flex-wrap gap-2">
                <a href={`/studio/work/${encodeURIComponent(aggregate.workId)}/compose/new#cover`} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                  {bt("AI 표지 만들기", "Create AI cover")}
                </a>
                <button type="button" className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11" })}
                  disabled={!dirty || saving || uploading} onClick={onSave}>
                  {bt("표지 저장", "Save cover")}
                </button>
                {current ? <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                  disabled={saving || uploading} onClick={() => void save(null, aggregate.revision)}>
                  {bt("표지 지우기", "Remove cover")}
                </button> : null}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </ProductionSectionCard>
  );
}
