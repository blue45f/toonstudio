import { BookOpen, PenLine } from "lucide-react";

export type PublishingEmptyArtKind = "storyboard" | "publish";

/** 신규 삽화의 출처 및 이용 권리를 확인하기 전에는 내장 아이콘으로 빈 상태를 표시한다. */
export function PublishingEmptyArt({
  kind,
}: {
  readonly kind: PublishingEmptyArtKind;
  readonly className?: string;
}) {
  const FallbackIcon = kind === "storyboard" ? PenLine : BookOpen;

  return (
    <span
      aria-hidden="true"
      data-publishing-empty-art-fallback={kind}
      className="inline-grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-accent"
    >
      <FallbackIcon size={20} aria-hidden="true" />
    </span>
  );
}
