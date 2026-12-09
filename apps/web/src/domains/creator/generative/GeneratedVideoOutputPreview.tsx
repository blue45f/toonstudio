import { useEffect, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { generatedVideoCaptionsVtt, type GeneratedVideoCaption } from "./generated-video-captions";

export function GeneratedVideoOutputPreview({ output }: { readonly output: { readonly blob: Blob; readonly format: "webm" | "mp4"; readonly hasAudio: boolean; readonly captions: readonly GeneratedVideoCaption[] } }) {
  const t = useT(); const [url, setUrl] = useState(""); const [captionUrl, setCaptionUrl] = useState<string | undefined>();
  useEffect(() => {
    const next = URL.createObjectURL(output.blob);
    const vtt = output.captions.length ? URL.createObjectURL(new Blob([generatedVideoCaptionsVtt(output.captions)], { type: "text/vtt" })) : undefined;
    setUrl(next); setCaptionUrl(vtt);
    return () => { URL.revokeObjectURL(next); if (vtt) URL.revokeObjectURL(vtt); };
  }, [output]);
  return <section aria-label={t("studio.videoEdit.outputPreview", "실제 출력 영상 미리보기")} className="min-w-0 space-y-2 rounded-xl border border-line p-3">
    <h3 className="font-bold">{t("studio.videoEdit.outputPreview", "실제 출력 영상 미리보기")}</h3>
    <p className="text-sm text-fg-2">{output.format.toUpperCase()} · {output.hasAudio ? t("studio.videoEdit.withAudio", "첨부 오디오 포함") : t("studio.videoEdit.silent", "무음")}</p>
    {url && <video controls playsInline muted={!output.hasAudio} src={url} aria-label={t("studio.videoEdit.outputPlayback", "다운로드한 편집 영상 재생")} className="max-h-80 w-full rounded-xl bg-black"><track kind="captions" label={t("studio.videoEdit.timedCaptions", "전체 시간 자막")} src={captionUrl} /></video>}
  </section>;
}
