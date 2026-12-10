import { Link } from "react-router-dom";
import { useLayoutEffect, useRef, useState } from "react";
import {
  CommunityAttachmentFileNameSchema,
  COMMUNITY_ATTACHMENT_TEXT_MAX_BYTES,
  type CommunityUploadedAttachment,
} from "@toonstudio/contracts/community-attachments";

import { getUserAiSnapshot, useUserAi } from "@/shared/ai/user-ai-store";
import { USER_AI_SETTINGS_HREF, userAiConnectionApiKeys } from "@/shared/ai/user-ai-types";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { getCommunityActorKey, useCommunityActorKey } from "../components/community-draft-scope";
import { buildCaptionDraft, isCaptionWave, prepareCaptionWave } from "./community-caption-draft";
import { parseCommunityCaptions } from "./community-video-captions";

interface Props {
  readonly video: CommunityUploadedAttachment;
  readonly disabled: boolean;
  readonly onAttach: (file: File) => boolean;
  readonly onEditing: (editing: boolean) => void;
}

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg disabled:opacity-50";
const groqBase = "https://api.groq.com/openai/v1";

export function CommunityCaptionDraft(props: Props) {
  const actor = useCommunityActorKey();
  const { revision } = useUserAi();
  if (!props.video.contentType.startsWith("video/")) return null;
  return <CaptionEditor key={JSON.stringify([actor, revision, props.video.id, props.video.fileName])}
    {...props} actor={actor} revision={revision} />;
}

function CaptionEditor({ video, disabled, onAttach, onEditing, actor, revision }: Props & {
  readonly actor: string;
  readonly revision: number;
}) {
  const t = useBilingual("CommunityAttachments");
  const [file, setFile] = useState<File | null>(null);
  const [approved, setApproved] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const request = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const name = video.fileName.slice(0, video.fileName.lastIndexOf(".")) + ".vtt";
  const validName = CommunityAttachmentFileNameSchema.safeParse(name + ".txt").success;
  const { configuration } = useUserAi();
  const ready = configuration.connections.some((item) => item.baseUrl === groqBase && item.enabled !== false
    && userAiConnectionApiKeys(item).some((key) => key.apiKey.trim()));

  useLayoutEffect(() => () => { request.current?.abort(); }, [disabled]);

  const editing = running || draft !== null;
  useLayoutEffect(() => {
    if (!editing) return;
    onEditing(true);
    return () => onEditing(false);
  }, [editing, onEditing]);

  function current() {
    return getCommunityActorKey() === actor && getUserAiSnapshot().revision === revision
      && Date.parse(video.expiresAt) > Date.now();
  }

  function reset() {
    request.current?.abort();
    request.current = null;
    setRunning(false);
    setDraft(null);
    setError("");
    setFile(null);
    setApproved(false);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function transcribe() {
    if (request.current || disabled || !file || !approved || !ready || !validName || !current()) return;
    const controller = new AbortController();
    request.current = controller;
    setApproved(false);
    setRunning(true);
    setError("");
    try {
      const [audio, engine] = await Promise.all([
        prepareCaptionWave(file),
        import("@/domains/creator/public/transcription"),
      ]);
      if (controller.signal.aborted || !current()) return;
      const route = engine.resolveGroqTranscriptionRoute(getUserAiSnapshot().configuration);
      if (route?.baseUrl !== groqBase) throw new Error("unavailable");
      const result = await engine.transcribeAudioFileWithGroq(audio, { signal: controller.signal });
      if (!controller.signal.aborted && current()) {
        setDraft(buildCaptionDraft(result.segments, route.apiKey));
        setFile(null);
      }
    } catch {
      if (!controller.signal.aborted && current()) {
        setError(t("전사할 수 없어요. WAV 형식·음성·Groq 연결과 사용 한도를 확인하세요. 자동으로 다시 보내지 않아요.",
          "Check the WAV format, speech, Groq connection and usage limits. Your file will not be resent automatically."));
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setRunning(false);
      }
    }
  }

  function attach() {
    if (disabled || running || draft === null || !validName || !current()) return;
    const caption = new File([draft], name, { type: "text/vtt" });
    if (caption.size > COMMUNITY_ATTACHMENT_TEXT_MAX_BYTES || !parseCommunityCaptions(draft)) {
      setError(t("시간과 문구가 있는 1 MiB 이하의 WebVTT 자막을 확인하세요.", "Check your WebVTT times, captions and 1 MiB limit."));
      return;
    }
    if (onAttach(caption)) reset();
    else setError(t("첨부를 시작하지 못했어요. 자막은 이 화면에 남아 있어요.",
      "Could not start uploading. Your captions are still here."));
  }

  return <details className="min-w-0 text-xs leading-relaxed text-fg [word-break:keep-all] [overflow-wrap:anywhere]"
    onToggle={(event) => { if (!event.currentTarget.open && request.current) reset(); }}>
    <summary className="min-h-11 cursor-pointer py-3 font-medium">{t("음성으로 자막 초안 만들기", "Draft captions from audio")} · {video.fileName}</summary>
    {!validName ? <p>{t("영상 이름을 더 짧게 바꿔 다시 첨부하세요.", "Shorten the video filename and attach it again.")}</p>
      : !ready ? <Link className="inline-flex min-h-11 items-center underline" to={USER_AI_SETTINGS_HREF}>
        {t("AI 설정에서 내 Groq 키 등록하기", "Set up my Groq key in AI settings")}</Link>
      : <div className="min-w-0 space-y-2">
        {draft !== null ? <>
          <label className="block">{t("WebVTT 자막 검토 · 시간과 내용을 고칠 수 있어요.", "Review WebVTT times and edit the captions.")}
            <textarea className="mt-1 min-h-40 w-full rounded-lg border border-line bg-canvas p-2 font-mono text-fg"
              disabled={disabled} spellCheck={false} value={draft} maxLength={COMMUNITY_ATTACHMENT_TEXT_MAX_BYTES}
              onChange={(event) => { setError(""); setDraft(event.currentTarget.value); }} />
          </label>
          <button className={button} type="button" disabled={disabled} onClick={attach}>{t("검토한 자막 첨부", "Attach reviewed captions")}</button>
        </> : <>
          <p>{t("영상과 시작 시간이 같은 음성 파일을 고르세요. 영상은 보내지 않아요.", "Choose audio aligned to the start of the video. The video stays private.")}</p>
          <label className="block">{t("음성 파일 · 16비트 PCM WAV, 최대 25 MiB", "Audio · 16-bit PCM WAV, up to 25 MiB")}
            <input ref={fileInput} className="block min-h-11 w-full min-w-0 py-2" type="file" accept=".wav"
              disabled={disabled || running} onChange={(event) => {
                const selected = event.currentTarget.files?.[0];
                reset();
                if (selected && isCaptionWave(selected)) setFile(selected);
                else if (selected) setError(t("25 MiB 이하 WAV를 선택하세요.", "Choose a WAV file up to 25 MiB."));
              }} />
          </label>
          {file && <p>{file.name}</p>}
          <p>{t("선택한 녹음 전체에서 파일명과 부가 정보를 제거해 Groq Whisper로 보냅니다. 내 첫 활성 Groq 연결의 기본 키를 사용하며 요금이 발생할 수 있어요.",
            "The full recording goes to Groq Whisper without the original filename or metadata. The first active Groq connection’s default key is used. Charges may apply.")}</p>
          <label className="flex min-h-11 items-center gap-2">
            <input className="size-11 shrink-0" type="checkbox" disabled={disabled || !file || running} checked={approved}
              onChange={(event) => setApproved(event.currentTarget.checked)} />
            {t("음성 사용 권한이 있고 개인정보·민감정보가 없음을 확인했어요. 이번 전송과 비용에 동의해요.",
              "I have permission to use this recording and it contains no personal or sensitive information. I accept this transfer and any charges.")}
          </label>
          <button className={button} type="button" disabled={disabled || !approved || !file || running}
            onClick={() => { void transcribe(); }}>{t("Groq에 음성 보내기", "Send audio to Groq")}</button>
          {running && <p role="status">{t("전사 중이에요. 중단해도 이미 보낸 요청에는 비용이 발생할 수 있어요.", "Transcribing. A sent request may still incur charges after cancellation.")}</p>}
        </>}
        {(file || draft !== null || running) && <button className={button} type="button" onClick={reset}>
          {running ? t("전사 중단", "Stop transcription") : t("초기화", "Reset")}
        </button>}
        {error && <p role="alert">{error}</p>}
      </div>}
  </details>;
}
