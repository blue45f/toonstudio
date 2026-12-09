import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { generatedVideoCaptionsVtt, type GeneratedVideoCaption } from "./generated-video-captions";
import type { GeneratedVideoDisclosure } from "./generated-video-disclosure";

export function GeneratedVideoOutputPreview({ output }: { readonly output: { readonly blob: Blob; readonly format: "webm" | "mp4"; readonly hasAudio: boolean; readonly captions: readonly GeneratedVideoCaption[]; readonly disclosure?: GeneratedVideoDisclosure } }) {
  const t = useT(); const bt = useBilingual("studio.generative.disclosure");
  const [url, setUrl] = useState(""); const [captionUrl, setCaptionUrl] = useState<string | undefined>();
  const active = useRef<typeof output | null>(output);
  useLayoutEffect(() => { active.current = output; return () => { active.current = null; }; }, [output]);
  const [failure, setFailure] = useState<{ readonly output: typeof output; readonly message: string } | null>(null);
  const error = failure?.output === output ? failure.message : "";
  useEffect(() => {
    const next = URL.createObjectURL(output.blob);
    const vtt = output.captions.length ? URL.createObjectURL(new Blob([generatedVideoCaptionsVtt(output.captions)], { type: "text/vtt" })) : undefined;
    setUrl(next); setCaptionUrl(vtt);
    return () => { URL.revokeObjectURL(next); if (vtt) URL.revokeObjectURL(vtt); };
  }, [output]);
  const download = async () => {
    if (!output.disclosure) return;
    setFailure(null);
    try { const { downloadGeneratedVideoDisclosure } = await import("./generated-video-disclosure"); if (active.current === output) downloadGeneratedVideoDisclosure(output.disclosure); }
    catch (cause) { if (active.current === output) setFailure({ output, message: cause instanceof Error ? cause.message : bt("출처 JSON을 다운로드하지 못했어요.", "The disclosure JSON could not be downloaded.") }); }
  };
  return <section aria-label={t("studio.videoEdit.outputPreview", "실제 출력 영상 미리보기")} className="min-w-0 space-y-2 rounded-xl border border-line p-3 [word-break:keep-all]">
    <h3 className="font-bold">{t("studio.videoEdit.outputPreview", "실제 출력 영상 미리보기")}</h3>
    <p className="text-sm text-fg-2">{output.format.toUpperCase()} · {output.hasAudio ? t("studio.videoEdit.withAudio", "첨부 오디오 포함") : t("studio.videoEdit.silent", "무음")}</p>
    {url && <video controls playsInline muted={!output.hasAudio} src={url} aria-label={t("studio.videoEdit.outputPlayback", "다운로드한 편집 영상 재생")} className="max-h-80 w-full rounded-xl bg-black"><track kind="captions" label={t("studio.videoEdit.timedCaptions", "전체 시간 자막")} src={captionUrl} /></video>}
    {output.disclosure && <div className="min-w-0 space-y-2">
      <p className="text-sm text-fg-2">{output.disclosure.aiGeneratedContentIncluded
        ? bt("알려진 AI 영상·음성이 포함돼 해당 영상과 미리보기에 AI GENERATED 표시를 넣었습니다.", "Known AI video or audio is included. The relevant video and preview show AI GENERATED.")
        : bt("가져온 파일의 AI 생성 여부를 확인하지 못했습니다. 출처 미확인을 사람 제작 인증으로 표시하지 않습니다.", "The imported files' AI origin is unknown. Unknown origin is not a human-authorship certificate.")}</p>
      <p className="text-sm text-fg-2">{bt("JSON에는 원본·출력 해시와 편집 정보를 기록합니다. 서명된 C2PA가 아니며 SynthID나 기존 워터마크 보존 여부는 검증하지 않았습니다.", "The JSON records source and output hashes and edits. It is not signed C2PA; SynthID and existing watermark preservation have not been verified.")}</p>
      <button type="button" onClick={() => void download()} className="min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("원본·편집 출처 JSON 다운로드", "Download source and edit disclosure JSON")}</button>
    </div>}
    {error && <p role="alert" className="text-sm text-fg">{error}</p>}
  </section>;
}
