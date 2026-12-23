import { MessageCircle } from "lucide-react";
import type { ReactNode } from "react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";

export interface CommentFoldProps {
  readonly id: string;
  readonly title: string;
  readonly count: number;
  /** 댓글 하나를 가리키는 주소나 댓글 찾기로 들어오면 펴 둔다. */
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}

/** 접힌 댓글 한 줄. 누르면 대화와 쓰는 칸이 함께 펴진다. */
export function CommentFold({ id, title, count, defaultOpen = false, children }: CommentFoldProps) {
  return (
    <SiteDisclosure
      id={id}
      title={title}
      icon={MessageCircle}
      badge={<span className="text-sm font-bold tabular-nums text-fg-2">{count}</span>}
      defaultOpen={defaultOpen || (typeof window !== "undefined" && window.location.hash.startsWith("#comment-"))}
    >
      {children}
    </SiteDisclosure>
  );
}
