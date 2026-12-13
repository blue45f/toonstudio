import { useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { CommunityUploadedAttachmentsSchema, type CommunityUploadedAttachment } from "@toonstudio/contracts/community-attachments";
import { canApplyIncomingFanCafeDraft, isValidIncomingFanCafeDraft, type IncomingFanCafeDraft } from "./fan-cafe-incoming-draft-model";

import { fanCafeDraftStorageKey, isComposerDraftKind, type FanCafeComposerDraft } from "./fan-cafe-composer-draft";
import { FAN_CAFE_POST_TAGS_MAX_LENGTH, FAN_CAFE_POST_TEXT_MAX_LENGTH, FAN_CAFE_POST_TITLE_MAX_LENGTH } from "./fan-cafe-constants";

import type { FanCafePostKind, FanCafeScopeFilter } from "@/shared/lib/types";

export interface FanCafeSubmissionDraft {
  readonly incomingDraftId?: string | null;
  readonly title: string;
  readonly text: string;
  readonly tags: string;
  readonly images: string[];
  readonly composeKind: FanCafePostKind;
  readonly attachments?: CommunityUploadedAttachment[];
}
interface ComposerState extends FanCafeSubmissionDraft {
  readonly previewing: boolean;
  readonly pendingDraft: FanCafeComposerDraft | null;
  readonly storageReady: boolean;
  readonly incomingDraftId: string | null;
  readonly attachments: CommunityUploadedAttachment[];
}

function readDraft(key: string | null): FanCafeComposerDraft | null {
  if (!key) return null;
  try {
    const raw = globalThis.localStorage.getItem(key);
    const parsed: Partial<FanCafeComposerDraft> | null = raw ? JSON.parse(raw) : null;
    if (!parsed) return null;
    const attachments = CommunityUploadedAttachmentsSchema.safeParse(parsed.attachments ?? []);
    const ready = attachments.success ? attachments.data : [];
    if (!parsed.title && !parsed.text && !parsed.tags && !ready.length) return null;
    return { title: String(parsed.title ?? ""), text: String(parsed.text ?? ""), tags: String(parsed.tags ?? ""),
      composeKind: isComposerDraftKind(parsed.composeKind) ? parsed.composeKind : "talk", savedAt: String(parsed.savedAt ?? ""), attachments: ready };
  } catch { return null; }
}

/** 호출 측은 네이티브 계정·인증 세대·게시판을 컴포넌트 키로 지정한다. */
export function useFanCafeComposerDraft(userId: string | null, scope: FanCafeScopeFilter, targetId: string | undefined,
  initialKind: FanCafePostKind) {
  const storageKey = userId && scope !== "all" && targetId ? fanCafeDraftStorageKey(userId, scope, targetId) : null;
  const [state, setState] = useState<ComposerState>(() => ({
    title: "", text: "", tags: "", images: [], attachments: [], composeKind: initialKind, previewing: false, pendingDraft: null, storageReady: false, incomingDraftId: null,
  }));
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const { title, text, tags, composeKind, pendingDraft, storageReady, attachments } = state;

  // 제목과 본문을 연달아 수정할 때는 중간 상태를 저장하지 않는다. 작성기를 떠날 때만 대기 중인 초안을 확정한다.
  const pendingSave = useRef<(() => string | null) | null>(null);
  useLayoutEffect(() => () => {
    pendingSave.current?.();
    pendingSave.current = null;
  }, [storageKey]);

  // 제출 성공으로 화면이 비는 시점과 초안 제거를 맞춘다. 제출 중 수정했다면 새 입력이 다시 저장된다.
  useLayoutEffect(() => {
    pendingSave.current = null;
    if (!storageKey) return;
    if (!storageReady) {
      // 이전 작성기의 종료 저장 뒤 읽는다. 같은 계정의 새 인증 세대도 최신 원고를 복원할 수 있다.
      const restored = readDraft(storageKey);
      setState((current) => current.storageReady ? current : {
        ...current, storageReady: true, pendingDraft: current.title || current.text || current.tags || current.attachments.length ? null : restored,
      });
      return;
    }
    if (pendingDraft) return;
    if (!title.trim() && !text.trim() && !tags.trim() && !attachments.length) {
      try { globalThis.localStorage.removeItem(storageKey); } catch { /* 저장소를 사용할 수 없어도 작성은 계속할 수 있다. */ }
      setDraftSavedAt(null);
      return;
    }
    const persist = () => {
      const savedAt = new Date().toISOString();
      try {
        globalThis.localStorage.setItem(storageKey, JSON.stringify({ title, text, tags, composeKind, savedAt, attachments } satisfies FanCafeComposerDraft));
        pendingSave.current = null;
        return savedAt;
      } catch { return null; }
    };
    pendingSave.current = persist;
    const timer = globalThis.setTimeout(() => { setDraftSavedAt(persist()); }, 800);
    return () => globalThis.clearTimeout(timer);
  }, [storageKey, storageReady, pendingDraft, title, text, tags, composeKind, attachments]);

  function setField<K extends keyof FanCafeSubmissionDraft | "previewing">(field: K, action: SetStateAction<ComposerState[K]>): void {
    setState((current) => {
      const value = typeof action === "function" ? action(current[field]) : action;
      const startsNewDraft = (field === "title" || field === "text" || field === "tags" || field === "attachments") && Boolean(value);
      const next = { ...current, [field]: value, pendingDraft: startsNewDraft ? null : current.pendingDraft };
      return next.title.length === 0 && next.text.length === 0 && next.tags.length === 0 && next.images.length === 0 && next.attachments.length === 0
        ? { ...next, incomingDraftId: null } : next;
    });
  }

  function applyIncomingDraft(incoming: IncomingFanCafeDraft): void {
    if (!isValidIncomingFanCafeDraft(incoming)) return;
    // 상태 업데이트를 기다리는 동안 입력된 글도 최신 상태에서 다시 확인해 보존한다.
    setState((current) => canApplyIncomingFanCafeDraft(current) ? {
      ...current, title: incoming.title, text: incoming.text, tags: "", images: [...incoming.images],
      composeKind: incoming.composeKind, previewing: true, incomingDraftId: incoming.id,
    } : current);
  }

  function clearSubmittedDraft(submitted: FanCafeSubmissionDraft): void {
    setState((current) => current.title === submitted.title && current.text === submitted.text && current.tags === submitted.tags
      && current.composeKind === submitted.composeKind && current.images.length === submitted.images.length
      && current.images.every((image, index) => image === submitted.images[index])
      && current.attachments.length === (submitted.attachments?.length ?? 0)
      && current.attachments.every((file, index) => file.id === submitted.attachments?.[index]?.id)
      ? { ...current, title: "", text: "", tags: "", images: [], attachments: [], pendingDraft: null, previewing: false, incomingDraftId: null }
      // 제출 중 수정한 원고는 보존하되 이미 글에 연결된 파일을 다음 글에서 재사용하지 않는다.
      : { ...current, attachments: current.attachments.filter((file) => !submitted.attachments?.some((used) => used.id === file.id)) });
  }

  function applyPendingDraft(): void {
    if (!pendingDraft) return;
    setState((current) => ({ ...current, title: pendingDraft.title.slice(0, FAN_CAFE_POST_TITLE_MAX_LENGTH),
      text: pendingDraft.text.slice(0, FAN_CAFE_POST_TEXT_MAX_LENGTH), tags: pendingDraft.tags.slice(0, FAN_CAFE_POST_TAGS_MAX_LENGTH),
      composeKind: pendingDraft.composeKind, attachments: scope === "cafe" ? pendingDraft.attachments ?? [] : [], pendingDraft: null }));
    setDraftSavedAt(pendingDraft.savedAt || null);
  }

  function discardPendingDraft(): void {
    if (storageKey) {
      try { globalThis.localStorage.removeItem(storageKey); } catch { /* 저장소 오류가 나도 현재 입력을 유지한다. */ }
    }
    setState((current) => ({ ...current, pendingDraft: null }));
    setDraftSavedAt(null);
  }

  return { ...state, draftSavedAt, clearSubmittedDraft, applyPendingDraft, discardPendingDraft, applyIncomingDraft,
    setTitle: (action: SetStateAction<string>) => setField("title", action),
    setText: (action: SetStateAction<string>) => setField("text", action),
    setTags: (action: SetStateAction<string>) => setField("tags", action),
    setImages: (action: SetStateAction<string[]>) => setField("images", action),
    setAttachments: (action: SetStateAction<CommunityUploadedAttachment[]>) => setField("attachments", action),
    setComposeKind: (action: SetStateAction<FanCafePostKind>) => setField("composeKind", action),
    setPreviewing: (action: SetStateAction<boolean>) => setField("previewing", action),
  };
}
