import type { StudioCommentActor } from "./comments";

export function StudioCommentMentionChips({
  mentions,
}: {
  mentions: readonly StudioCommentActor[];
}) {
  if (mentions.length === 0) return null;
  return (
    <ul
      aria-label={`멘션된 협업자 ${mentions.length.toLocaleString("ko-KR")}명`}
      className="mt-2 flex flex-wrap items-center gap-1"
    >
      {mentions.map((mention, index) => (
        <li
          key={`${mention.id ?? mention.displayName}-${index}`}
          className="inline-flex items-center rounded-md border border-cool/30 bg-cool/10 px-1.5 py-0.5 text-xs font-semibold text-cool"
        >
          @{mention.displayName}
        </li>
      ))}
    </ul>
  );
}
