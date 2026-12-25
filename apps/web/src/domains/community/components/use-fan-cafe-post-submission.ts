import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { getCommunityActorKey } from "./community-draft-scope";

import type { FanCafeSubmissionDraft } from "./use-fan-cafe-composer-draft";
import type { FanCafePost, FanCafeScopeFilter } from "@/shared/lib/types";

import { api, getApiErrorMessage } from "@/platform/api";
import { useCelebrate } from "@/shared/hooks/use-celebrate";

interface SubmissionOptions {
  readonly actorKey: string;
  readonly userId: string | null;
  readonly scope: FanCafeScopeFilter;
  readonly targetId?: string;
  readonly targetLabel: string;
  readonly draft: FanCafeSubmissionDraft;
  readonly headers?: Record<string, string>;
  readonly canApplyList: () => boolean;
  readonly matchesFilter: (created: FanCafePost) => boolean;
  readonly sort: "recent" | "popular";
  readonly setPosts: Dispatch<SetStateAction<FanCafePost[]>>;
  readonly setError: (error: string | null) => void;
  readonly clearSubmittedDraft: (submitted: FanCafeSubmissionDraft) => void;
  readonly onCreated?: (created: FanCafePost, submitted: FanCafeSubmissionDraft) => void;
  readonly onSaved: () => void;
  readonly canSubmitAttachments?: () => boolean;
}

export function useFanCafePostSubmission(options: SubmissionOptions) {
  const pending = useRef(false);
  const active = useRef(true);
  const [isSubmittingPost, setIsSubmittingPost] = useState(false);
  const celebrate = useCelebrate();
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  async function submit(sourceEl?: HTMLElement | null): Promise<void> {
    const { actorKey, userId, scope, targetId, targetLabel, draft, headers } = options;
    const current = () => active.current && getCommunityActorKey() === actorKey;
    if (pending.current || !current() || !userId || !draft.title.trim() || !draft.text.trim()) return;
    if (options.canSubmitAttachments && !options.canSubmitAttachments()) {
      options.setError("첨부 업로드를 완료하거나 미완료·만료된 첨부를 제거해 주세요. 원고는 유지돼요."); return;
    }
    if (scope === "all" || !targetId) {
      options.setError("팬카페 대상이 지정된 보드에서만 글을 작성할 수 있어요.");
      return;
    }
    pending.current = true;
    setIsSubmittingPost(true);
    options.setError(null);
    try {
      const created = await api.post<FanCafePost>("/community/posts", {
        scope, targetId, targetLabel, kind: draft.composeKind, title: draft.title, text: draft.text, images: draft.images,
        ...(draft.attachments?.length ? { attachmentIds: draft.attachments.map((file) => file.id) } : {}),
        tags: draft.tags.split(/[,\s#]+/).map((tag) => tag.trim().toLowerCase()).filter(Boolean),
      }, { headers, errorMessage: "팬카페 글을 저장하지 못했어요. 입력한 내용은 유지돼요." });
      if (!current()) return;
      if (!created || typeof created !== "object" || typeof created.id !== "string" || !Array.isArray(created.tags)) {
        throw new Error("팬카페 글 응답이 유효하지 않아요.");
      }
      celebrate(sourceEl, { chars: ["🎉", "🖋️", "💬"], count: 18 });
      options.onCreated?.(created, draft);
      if (options.canApplyList()) {
        if (!options.matchesFilter(created)) {
          options.setError("글을 등록했어요. 현재 필터/검색 조건과 달라 목록에는 바로 보이지 않아요.");
        } else {
          options.setPosts((posts) => {
            const next = [created, ...posts.filter((post) => post.id !== created.id)];
            return options.sort === "popular"
              ? next.sort((a, b) => b.replyCount - a.replyCount || b.createdAt.localeCompare(a.createdAt)) : next;
          });
        }
      }
      options.clearSubmittedDraft(draft);
      options.onSaved();
    } catch (caught) {
      const message = await getApiErrorMessage(caught, "팬카페 글을 저장하지 못했어요. 입력한 내용은 유지돼요.");
      if (current()) options.setError(message);
    } finally {
      pending.current = false;
      if (current()) setIsSubmittingPost(false);
    }
  }

  return { submit, isSubmittingPost };
}
