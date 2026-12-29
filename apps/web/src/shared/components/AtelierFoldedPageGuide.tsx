import { BookOpen, ChevronDown, Film, Headphones } from "lucide-react";
import { useState, type ReactNode } from "react";

import { RequestedMedia } from "./RequestedMedia";
import { PageExtra } from "./scene/PageExtras";

export interface AtelierFoldedPageGuideProps {
  /** 접힌 줄에 보이는 이름. 무엇을 알려 주는 안내인지 쉬운 말로 적는다. */
  readonly label: string;
  readonly imageSrc: string;
  readonly imageAlt: string;
  readonly title: string;
  readonly description: string;
  readonly audio?: { readonly label: string; readonly src: string; readonly captionsSrc: string };
  readonly video?: { readonly label: string; readonly src: string; readonly posterSrc: string; readonly captionsSrc: string };
  readonly preview?: ReactNode;
  readonly testId?: string;
}

const MEDIA_BUTTON_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * 한 줄로 접어 두는 안내. 머리에 ⓘ 단추가 있는 화면에서는 그 안으로 들어가고, 없으면 본문에 놓인다.
 * 처음에는 이름만 보이고, 열었을 때만 그림과 소리·영상 단추를 그린다.
 */
export function AtelierFoldedPageGuide({
  label,
  imageSrc,
  imageAlt,
  title,
  description,
  audio,
  video,
  preview,
  testId = "atelier-folded-page-guide",
}: AtelierFoldedPageGuideProps) {
  const [open, setOpen] = useState(false);
  const [media, setMedia] = useState<"audio" | "video" | null>(null);
  const toggleMedia = (next: "audio" | "video") => setMedia((current) => (current === next ? null : next));
  const buttonClass = (active: boolean) =>
    `${MEDIA_BUTTON_CLASS} ${active ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`;

  return (
    <PageExtra><details
      data-testid={testId}
      className="group rounded-2xl border border-line bg-panel/60 [word-break:keep-all]"
      onPlayCapture={(event) => {
        for (const other of event.currentTarget.querySelectorAll<HTMLMediaElement>("audio, video")) {
          if (other !== event.target && !other.paused) other.pause();
        }
      }}
      onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) setMedia(null);
      }}
    >
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-card text-accent">
          <BookOpen size={17} aria-hidden="true" />
        </span>
        <strong className="min-w-0 flex-1 text-sm font-bold text-fg sm:text-base">{label}</strong>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className="shrink-0 text-accent transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      {open ? (
        <div className={`grid gap-4 border-t border-line p-4 sm:items-center sm:p-5 ${preview ? "md:grid-cols-2" : "sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]"}`}>
          {preview ?? <img
            src={imageSrc}
            alt={imageAlt}
            width={960}
            height={540}
            decoding="async"
            className="aspect-video w-full rounded-xl bg-panel object-cover"
          />}
          <div className="grid min-w-0 gap-3">
            <div className="grid gap-1">
              <h2 className="m-0 text-lg font-bold text-fg">{title}</h2>
              <p className="m-0 text-sm leading-relaxed text-fg-2">{description}</p>
            </div>
            {audio || video ? (
              <div className="flex flex-wrap gap-2">
                {audio ? (
                  <button type="button" aria-pressed={media === "audio"} onClick={() => toggleMedia("audio")} className={buttonClass(media === "audio")}>
                    <Headphones size={16} aria-hidden="true" className="shrink-0" />
                    <span>{audio.label}</span>
                  </button>
                ) : null}
                {video ? (
                  <button type="button" aria-pressed={media === "video"} onClick={() => toggleMedia("video")} className={buttonClass(media === "video")}>
                    <Film size={16} aria-hidden="true" className="shrink-0" />
                    <span>{video.label}</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          {media === "audio" && audio ? (
            <RequestedMedia kind="audio" src={audio.src} label={audio.label} captionsKo={audio.captionsSrc} className="col-span-full w-full" />
          ) : null}
          {media === "video" && video ? (
            <RequestedMedia
              kind="video"
              poster={video.posterSrc}
              src={video.src}
              label={video.label}
              captionsKo={video.captionsSrc}
              className="col-span-full aspect-video w-full rounded-lg bg-panel object-cover"
            />
          ) : null}
        </div>
      ) : null}
    </details></PageExtra>
  );
}
