import { useId, type SetStateAction } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";
import { videoDescription } from "./community-video-description";

export function VideoDescriptionField({ fileName, files, text, onChange, disabled }: {
  readonly fileName: string;
  readonly files: readonly { readonly fileName: string }[];
  readonly text: string;
  readonly onChange: (value: SetStateAction<string>) => void;
  readonly disabled: boolean;
}) {
  const bi = useBilingual("CommunityAttachments");
  const hint = useId();
  const korean = useI18n((state) => state.lang === "ko");
  const description = videoDescription(fileName, files, text, korean);
  return <details className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all] [overflow-wrap:anywhere]">
    <summary className="min-h-11 cursor-pointer py-3 font-medium">{bi("영상 설명 작성", "Describe the video")}</summary>
    {!description ? <p>{bi("같은 이름의 영상이나 설명이 여러 개예요. 본문에 직접 적어 주세요.",
      "More than one video or description has this name. Describe the scene directly in the post.")}</p> :
      description.maxLength === 0 ? <p>{bi("본문을 조금 줄이면 설명을 넣을 수 있어요.", "Shorten the post to make room for a description.")}</p> : <>
        <p id={hint}>{bi("주요 동작과 화면 속 글자를 한 줄로 적으세요. 설명은 본문에 함께 게시되며 영상을 제거해도 본문에 남아요.",
          "Describe the action and on-screen text in one line. The description is part of the post and remains if you remove the video.")}</p>
        <input type="text" value={description.value} maxLength={description.maxLength} disabled={disabled}
          aria-label={fileName + " " + bi("영상 설명", "video description")} aria-describedby={hint}
          className="mt-2 min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-2 text-sm text-fg"
          onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((previous) => videoDescription(fileName, files, previous, korean)?.withValue(value) ?? previous);
          }} />
        <p className="mt-1 tabular-nums">{description.value.length} / {description.maxLength}</p>
      </>}
  </details>;
}
