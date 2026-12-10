import { useRef, type SetStateAction } from "react";
import { FileUp, Film, FileText, X } from "lucide-react";
import { COMMUNITY_ATTACHMENT_MAX_COUNT, type CommunityUploadedAttachment } from "@toonstudio/contracts/community-attachments";

import type { useCommunityUploads } from "./use-community-uploads";
import { communityAttachmentSize } from "./community-attachment-format";
import { CommunityCaptionDraft } from "./CommunityCaptionDraft";
import { VideoDescriptionField } from "./VideoDescriptionField";
import { videoCaptionFile } from "./community-video-captions";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("CommunityAttachments", ko, en);
export function CommunityAttachmentComposer({ files, uploads, disabled, text, onTextChange }: {
  readonly text: string;
  readonly onTextChange: (action: SetStateAction<string>) => void;
  readonly files: readonly CommunityUploadedAttachment[];
  readonly uploads: ReturnType<typeof useCommunityUploads>;
  readonly disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const canAddDraft = uploads.available === true && uploads.expiry.checked
    && files.length + uploads.jobs.length < COMMUNITY_ATTACHMENT_MAX_COUNT;
  const hasCaptions = files.some((file) => Boolean(videoCaptionFile(file, files)));
  return <section className="space-y-2 rounded-xl border border-line bg-raised/35 p-3" aria-label={bi("영상·문서 첨부", "Video and document attachments")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-semibold text-fg">{bi("영상·문서", "Videos and documents")}</span>
      <input ref={input} type="file" multiple hidden accept=".pdf,.txt,.md,.markdown,.vtt,.mp4,.webm"
        aria-label={bi("영상·문서 선택", "Choose videos and documents")}
        onChange={(event) => { if (!disabled && !uploads.editingCaption) uploads.select(event.currentTarget.files); event.currentTarget.value = ""; }} />
      <button type="button" onClick={() => input.current?.click()}
        disabled={disabled || uploads.editingCaption || uploads.available !== true || files.length + uploads.jobs.length >= COMMUNITY_ATTACHMENT_MAX_COUNT}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-xs text-fg-2 disabled:opacity-45">
        <FileUp size={15} aria-hidden="true" />{bi("파일 선택", "Choose files")}
      </button>
    </div>
    <p className="text-xs leading-relaxed text-fg-3">{bi("ToonStudio 정책 · 최대 3개. 영상 MP4·WebM 16 MiB, PDF 4 MiB, UTF-8 TXT·MD 1 MiB/개. 미게시 파일은 24시간 보관해요.",
      "ToonStudio policy: up to 3 files. MP4/WebM: 16 MiB, PDF: 4 MiB, UTF-8 TXT/MD: 1 MiB each. Unposted files expire after 24 hours.")}</p>
    {uploads.available && <details className="text-xs leading-relaxed text-fg-2 [word-break:keep-all] [overflow-wrap:anywhere]">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">{bi("영상에 자막 넣기", "Add video captions")}</summary>
      <p>{bi("영상과 이름이 같은 UTF-8 WebVTT 자막을 선택하세요. 수업.webm의 자막 수업.vtt는 수업.vtt.txt로 저장돼요. 자막도 파일 한 개로 계산해요.",
        "Choose UTF-8 WebVTT with the same name as the video. For class.webm, class.vtt is saved as class.vtt.txt. Captions count as one attachment.")}</p>
      <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-canvas p-2 text-fg">{bi("WEBVTT\n\n00:00.000 --> 00:03.000\n[종이 울린다] 수업을 시작해요.",
        "WEBVTT\n\n00:00.000 --> 00:03.000\n[Bell rings] Let's start the lesson.")}</pre>
    </details>}
    {uploads.editingCaption && <p role="status" className="text-xs text-fg-2">{bi(
      "자막을 첨부하거나 초기화하면 다른 파일을 추가하고 글을 올릴 수 있어요. 검토 중인 자막은 이 화면에서만 유지돼요.",
      "Attach or reset the captions to add files or publish. Captions under review are only kept on this screen.")}</p>}
    {hasCaptions && <p role="status" className="text-xs text-fg-2">{bi("영상과 자막 이름이 일치해요. 게시 후 미리보기에서 자막을 확인해 주세요.",
      "The video and caption names match. Check the captions in the preview after posting.")}</p>}
    {!hasCaptions && files.some((file) => /\.vtt\.txt$/iu.test(file.fileName)) && <p role="status" className="text-xs text-fg-2">
      {bi("같은 이름의 영상과 자막을 하나씩 첨부하면 자막을 표시할 수 있어요.", "For captions, attach one video and one caption file with matching names.")}
    </p>}
    {uploads.available === null && <p role="status" className="text-xs text-fg-3">{bi("첨부 기능을 확인하고 있어요…", "Checking attachment availability…")}</p>}
    {uploads.available === false && <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="text-xs text-fg-3">{bi("지금은 파일을 첨부할 수 없어요.", "File uploads are currently unavailable.")}</p>
      <button type="button" disabled={disabled} onClick={uploads.checkAvailability}
        className="min-h-11 rounded-lg px-3 text-xs text-accent">{bi("다시 확인", "Check again")}</button>
    </div>}
    {(files.length > 0 || uploads.jobs.length > 0) && <ul className="space-y-2">
      {files.map((file) => {
        const expired = uploads.expiry.expiredIds.includes(file.id);
        const Icon = file.contentType.startsWith("video/") ? Film : FileText;
        return <li key={file.id} className="flex items-start gap-2 rounded-lg bg-canvas/50 p-2">
          <Icon size={16} className="mt-2 shrink-0 text-fg-3" aria-hidden="true" />
          <div className="min-w-0 flex-1 py-1"><p className="break-all text-xs font-medium text-fg">{file.fileName}</p>
            <p role="status" className={`mt-1 text-xs ${expired ? "text-bad" : "text-fg-3"}`}>
              {communityAttachmentSize(file.byteLength)} · {!uploads.expiry.checked
                ? bi("보관 기간을 확인하고 있어요…", "Checking the attachment expiry…") : expired
                ? bi("보관 기간이 끝났어요. 제거한 뒤 다시 선택해 주세요.", "Expired. Remove this entry and select the file again.")
                : bi("업로드 완료 · 글 올리기 전까지 그룹에 공개되지 않아요", "Uploaded · shared with the group when you publish")}</p>
            {canAddDraft && !expired && file.contentType.startsWith("video/")
              && files.filter((item) => item.contentType.startsWith("video/")).length === 1
              && !videoCaptionFile(file, files)
              && <CommunityCaptionDraft key={file.id} video={file}
                disabled={disabled || uploads.removing.includes(file.id) || uploads.jobs.length > 0}
                onEditing={uploads.setEditingCaption} onAttach={(caption) => uploads.select([caption])} />}
            {file.contentType.startsWith("video/") && <VideoDescriptionField
              fileName={file.fileName} files={files} text={text} onChange={onTextChange}
              disabled={disabled || uploads.removing.includes(file.id)} />}
          </div>
          <button type="button" disabled={disabled || uploads.editingCaption || uploads.removing.includes(file.id)} onClick={() => void uploads.remove(file.id)}
            aria-label={`${file.fileName} ${bi("첨부 제거", "remove attachment")}`}
            className="grid min-h-11 min-w-11 place-items-center rounded-lg text-fg-3 disabled:opacity-45"><X size={15} aria-hidden="true" /></button>
        </li>;
      })}
      {uploads.jobs.map((job) => <li key={job.key} className="rounded-lg bg-canvas/50 p-2">
        <p className="break-all text-xs font-medium text-fg">{job.file.name}</p>
        <p role={job.state === "failed" ? "alert" : "status"} className="mt-1 text-xs text-fg-3">
          {job.state === "failed" ? job.message : job.state === "cancelling" ? bi("취소 중…", "Cancelling…") : bi("업로드 중…", "Uploading…")}
        </p>
        <div className="flex flex-wrap gap-2">
          {job.state === "failed" && <button type="button" disabled={disabled || uploads.available !== true} onClick={() => uploads.retry(job.key)}
            className="min-h-11 rounded-lg px-3 text-xs text-accent">{bi("다시 올리기", "Retry upload")}</button>}
          <button type="button" disabled={disabled || job.state === "cancelling"} onClick={() => void uploads.cancelJob(job.key)}
            className="min-h-11 rounded-lg px-3 text-xs text-fg-2">{bi("첨부 취소", "Cancel attachment")}</button>
        </div>
      </li>)}
    </ul>}
    {uploads.error && <p role="alert" className="text-xs text-bad">{uploads.error}</p>}
  </section>;
}
