import { CalendarDays, LayoutGrid, List } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { CafeBoardSave } from "./CafeBoardSave";
import { FanPostCardArt } from "./fan-cafe-images";
import FanPostCard from "./fan-cafe-post-card";
import { KIND_LABEL, KIND_LABEL_EN } from "./fan-cafe-utils";
import { getMemberBlockVisibility, subscribeMemberBlockVisibility } from "../public/member-block-visibility";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isAllowedImageDataUrl } from "@/shared/lib/image-attach";
import type { FanCafePost } from "@/shared/lib/types";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const MEDIA_HAIRLINE_CLASS =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]";

const dateInSeoul = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

function dayOf(post: FanCafePost) {
  const timestamp = Date.parse(post.createdAt);
  return Number.isFinite(timestamp) ? dateInSeoul.format(timestamp) : "unknown";
}

type BoardProps = {
  posts: readonly FanCafePost[];
  slug: string;
  userId: string | null;
  busy: boolean;
  compact?: boolean;
  onReplyCreated?: (post: FanCafePost, delta: number) => void;
  onDeleted?: (id: string) => void;
  verifyMine: (signal: AbortSignal) => Promise<readonly FanCafePost[]>;
};

export function CafeBoardFeed(props: BoardProps) {
  const visibility = useSyncExternalStore(subscribeMemberBlockVisibility, getMemberBlockVisibility, getMemberBlockVisibility);
  const visible = props.posts.filter((post) => post.scope === "cafe" && post.targetId === props.slug
    && !(post.author.id && visibility.hiddenUserIds.has(post.author.id)));
  return <BoardResults key={JSON.stringify([props.slug, props.userId, visibility.authRevision, visibility.revision])}
    {...props} posts={visible} />;
}

function BoardResults({ posts, slug, userId, busy, compact, onReplyCreated, onDeleted, verifyMine }: BoardProps) {
  const t = useBilingual("domains.community.CafeBoardFeed");
  const [gallery, setGallery] = useState(false);
  const [day, setDay] = useState("");
  const days = new Map<string, number>();
  for (const post of posts) {
    const key = dayOf(post);
    days.set(key, (days.get(key) ?? 0) + 1);
  }
  const filtered = day ? posts.filter((post) => dayOf(post) === day) : posts;
  const mine = userId ? filtered.filter((post) => post.author.id === userId) : [];
  const replies = filtered.reduce((total, post) => total + post.replyCount, 0);
  const dayLabel = (key: string) => key === "unknown" ? t("날짜 미상", "Unknown date") : key;
  if (!posts.length) return <p className="text-sm text-fg [word-break:keep-all]">{t("표시할 글이 없어요.", "No visible posts.")}</p>;

  return <div className="min-w-0 space-y-3 [word-break:keep-all] [overflow-wrap:anywhere]">
    <section aria-label={t("보드 보기", "Board view")} className="space-y-2 border-b border-line pb-3 text-sm text-fg">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-panel p-0.5">
          {[false, true].map((grid) => {
            const Icon = grid ? LayoutGrid : List;
            return <button key={String(grid)} type="button" aria-pressed={gallery === grid}
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-2.5 [word-break:keep-all] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
                gallery === grid ? "bg-raised font-semibold text-fg" : "text-fg-2 hover:bg-card hover:text-fg",
              )}
              onClick={() => setGallery(grid)}>
              <Icon size={16} aria-hidden />{grid ? t("갤러리", "Gallery") : t("목록", "List")}
            </button>;
          })}
        </div>
        <label className="inline-flex min-w-0 max-w-full items-center gap-1.5">
          <CalendarDays size={16} aria-hidden />
          <span className="sr-only">{t("게시일 (한국 시간)", "Posting date (KST)")}</span>
          <select data-select-native value={day} onChange={(event) => setDay(event.target.value)}
            className="min-h-11 min-w-0 appearance-auto rounded-lg border border-line bg-panel bg-none px-2.5 text-fg tabular-nums transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none">
            <option value="">{t("전체 날짜", "All dates")}</option>
            {day && !days.has(day) && <option value={day}>{dayLabel(day)} (0)</option>}
            {Array.from(days.keys()).sort().reverse().map((key) => (
              <option value={key} key={key}>{dayLabel(key)} ({days.get(key)})</option>
            ))}
          </select>
        </label>
      </div>
      <p role="status" className="text-xs leading-5 tabular-nums text-fg-2 [word-break:keep-all]">
        {t("불러온 글 기준", "Loaded posts")} · {t("한국 시간", "KST")} · {t("글", "Posts")} {filtered.length} · {t("해당 글의 댓글", "Replies on these posts")} {replies}
      </p>
      {userId && mine.length > 0 && !busy && <CafeBoardSave key={JSON.stringify([day, mine.map((post) => post.id)])}
        posts={mine} userId={userId} slug={slug} verifyMine={verifyMine} />}
    </section>
    {!filtered.length && <button type="button" onClick={() => setDay("")} className="min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg [word-break:keep-all] transition-colors duration-150 hover:border-accent/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none">
      {t("다른 날짜의 글 보기", "Show other dates")}
    </button>}
    <div className={gallery ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-3" : "ink-cascade flex min-w-0 flex-col gap-3"} data-ink-stagger>
      {filtered.map((post) => gallery ? (
        <Link key={post.id} href={`/community/post/${encodeURIComponent(post.id)}`}
          className="block min-h-11 min-w-0 space-y-2 rounded-xl border border-line bg-card p-3 text-fg [word-break:keep-all] transition-colors duration-150 hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none">
          {post.images?.some(isAllowedImageDataUrl) ? (
            <div className={cn("overflow-hidden rounded-xl [&>figure]:mb-0 [&>figure]:border-0", MEDIA_HAIRLINE_CLASS)}>
              <FanPostCardArt title={post.title} images={post.images} />
            </div>
          ) : null}
          <p className="text-xs tabular-nums text-fg-2">{t(KIND_LABEL[post.kind], KIND_LABEL_EN[post.kind])} · {dayLabel(dayOf(post))}</p>
          <h3 className="text-base font-semibold [word-break:keep-all]">{post.title}</h3>
          <p className="line-clamp-3 whitespace-pre-wrap text-sm leading-6 text-fg-2">{post.text}</p>
          <p className="text-xs tabular-nums text-fg-2">{post.author.name} · {t("댓글", "Replies")} {post.replyCount}</p>
        </Link>
      ) : <FanPostCard key={post.id} post={post} compact={compact} onReplyCreated={onReplyCreated} onDeleted={onDeleted} />)}
    </div>
  </div>;
}
