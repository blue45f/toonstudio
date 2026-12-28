/**
 * 메시지함 — 대화 목록 행과 빈 상태(표시 컴포넌트).
 *
 * `MessagesPage.tsx`에서 분리했다. 상태·데이터 패칭은 페이지가 소유하고,
 * 이 파일은 스레드 요약 한 건의 표시와 탭별 빈 상태만 책임진다.
 */

import { Archive, ChevronRight, CircleSlash2, Inbox, Mail } from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import type { MessagingThreadSummary } from "@/platform/messaging-client";

import { formatMessageTime } from "./message-time";
import { UserAvatar } from "./MessagingUserAvatar";

export type InboxTab = "active" | "requests" | "archived";

const THREAD_AVATAR_FRAME_CLASS =
  "inline-flex shrink-0 overflow-hidden rounded-full outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText] [&>*]:border-0";

export function ThreadListItem({
  thread,
  selected,
  tab,
}: {
  thread: MessagingThreadSummary;
  selected: boolean;
  tab: InboxTab;
}) {
  const bt = useBilingual("domains.messages.MessagesThreadList");
  const preview = thread.lastMessage?.deletedAt
    ? bt("삭제된 메시지예요.", "Message deleted.")
    : thread.lastMessage?.body || bt("대화를 시작해 보세요.", "Start the conversation.");
  return (
    <Link
      href={{
        pathname: `/messages/${encodeURIComponent(thread.id)}`,
        query: tab === "active" ? {} : { tab },
      }}
      className={cn(
        "group flex min-h-11 items-center gap-3 border-b border-line px-4 py-4 transition-colors duration-150 last:border-b-0 hover:bg-raised/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]",
        selected && "bg-accent-soft/70",
      )}
      aria-current={selected ? "page" : undefined}
    >
      <span data-slot="thread-avatar-frame" className={THREAD_AVATAR_FRAME_CLASS}>
        <UserAvatar user={thread.otherUser} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <strong className="truncate text-sm text-fg">{thread.otherUser.name}</strong>
          {thread.state === "pending" && (
            <span className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warn [word-break:keep-all]">
              {thread.incomingRequest ? bt("요청", "Request") : bt("수락 대기", "Pending")}
            </span>
          )}
          {thread.blocked && <CircleSlash2 size={13} className="shrink-0 text-danger" aria-label={bt("차단됨", "Blocked")} />}
          <time className="ml-auto shrink-0 text-xs tabular-nums text-fg-3" dateTime={thread.lastMessageAt}>
            {formatMessageTime(thread.lastMessageAt)}
          </time>
        </span>
        <span className="mt-1 flex items-center gap-2">
          <span className={cn("truncate text-xs", thread.unreadCount > 0 ? "font-semibold text-fg" : "text-fg-2")}>
            {preview}
          </span>
          {thread.unreadCount > 0 && (
            <span className="ml-auto grid min-w-5 shrink-0 place-items-center rounded-full bg-accent px-1.5 py-0.5 text-xs font-bold tabular-nums text-on-accent">
              {thread.unreadCount > 99 ? "99+" : thread.unreadCount}
            </span>
          )}
        </span>
      </span>
      <ChevronRight
        size={15}
        aria-hidden="true"
        className="shrink-0 text-fg-3 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
      />
    </Link>
  );
}

export function EmptyInbox({ tab }: { tab: InboxTab }) {
  const bt = useBilingual("domains.messages.MessagesThreadList");
  const copy =
    tab === "requests"
      ? {
          title: bt("새 메시지 요청이 없어요.", "No new message requests."),
          description: bt(
            "처음 연락하는 회원의 메시지는 이곳에서 먼저 확인할 수 있어요.",
            "Messages from new contacts appear here for review first.",
          ),
          icon: Inbox,
          primary: { href: "/creators", label: bt("창작자 찾아보기", "Browse creators") },
        }
      : tab === "archived"
        ? {
            title: bt("보관한 대화가 없어요.", "No archived conversations."),
            description: bt(
              "정리한 대화는 언제든 다시 복원할 수 있어요.",
              "You can restore archived conversations anytime.",
            ),
            icon: Archive,
            primary: { href: "/creators", label: bt("새 대화 시작하기", "Start a conversation") },
          }
        : {
            title: bt("아직 대화가 없어요.", "No conversations yet."),
            description: bt(
              "회원 프로필에서 작품 피드백이나 협업 메시지를 보내 보세요.",
              "Send feedback or collaboration messages from a creator profile.",
            ),
            icon: Mail,
            primary: { href: "/creators", label: bt("새 대화 시작하기", "Start a conversation") },
          };
  return (
    <ActionableEmptyState
      density="compact"
      art="generic"
      icon={copy.icon}
      title={copy.title}
      description={copy.description}
      primary={copy.primary}
      className="mt-2 [word-break:keep-all]"
    />
  );
}

