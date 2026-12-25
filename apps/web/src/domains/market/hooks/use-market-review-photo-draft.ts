import { useEffect, useMemo, useSyncExternalStore } from "react";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-store";
import { apiPath, isAppApiError } from "@/platform/api";
import {
  createMarketplaceReviewPhotoIntent,
  deleteMarketplaceReviewPhotoDraft,
  uploadMarketplaceReviewPhoto,
} from "@/platform/creator-marketplace-review-photo-client";
import type { CreatorMarketplaceReviewAttachment } from "@/shared/lib/creator-marketplace-review-photo-contract";
import {
  marketReviewPhotoContentPath,
  normalizeReviewPhotoForUpload,
  reviewPhotoSelectionIssue,
  type MarketReviewPhotoIssue,
} from "../models/market-review-photo";

export interface MarketReviewDraftPhoto {
  readonly key: string;
  readonly attachment: CreatorMarketplaceReviewAttachment | null;
  readonly previewUrl: string | null;
  readonly status: "queued" | "uploading" | "ready" | "error" | "removing";
  readonly error: string | null;
}

interface PhotoDraftSnapshot {
  readonly photos: readonly MarketReviewDraftPhoto[];
  readonly issue: MarketReviewPhotoIssue | null;
  readonly changed: boolean;
}

interface PendingPhoto {
  readonly key: string;
  readonly file: File;
  readonly previewUrl: string;
  operationId: string;
  attachmentId: string | null;
  freshIntent: boolean;
  controller: AbortController | null;
}

function createPhotoDraft(resourceId: string, ownerId: string | null) {
  let mounted = false;
  let cleanupRunning = false;
  let preparing = false;
  let generation = 0;
  let snapshot: PhotoDraftSnapshot = { photos: [], issue: null, changed: false };
  const listeners = new Set<() => void>();
  const pending = new Map<string, PendingPhoto>();
  const protectedIds = new Set<string>();
  const cleanupIds = new Set<string>();
  const currentOwner = () => Boolean(ownerId) && getAuthUserId() === ownerId;
  const active = () => mounted && currentOwner();
  const publish = (next: PhotoDraftSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };
  const update = (key: string, patch: Partial<MarketReviewDraftPhoto>) => {
    publish({ ...snapshot, photos: snapshot.photos.map((photo) => photo.key === key ? { ...photo, ...patch } : photo) });
  };

  async function cleanupPhoto(attachmentId: string): Promise<boolean> {
    if (!currentOwner() || protectedIds.has(attachmentId)) return false;
    try {
      await deleteMarketplaceReviewPhotoDraft(resourceId, attachmentId);
      cleanupIds.delete(attachmentId);
      return true;
    } catch {
      cleanupIds.add(attachmentId);
      return false;
    }
  }

  async function cleanupAbandoned(attachmentId: string): Promise<void> {
    const deleted = await cleanupPhoto(attachmentId);
    if (!deleted && active()) publish({ ...snapshot, issue: "cleanup-failed" });
  }

  function discard(): void {
    const cleanupGeneration = ++generation;
    const uploads = [...pending.values()];
    pending.clear();
    for (const upload of uploads) {
      upload.controller?.abort();
      URL.revokeObjectURL(upload.previewUrl);
    }
    publish({ photos: [], issue: null, changed: false });
    const ids = uploads.flatMap((upload) => upload.attachmentId && !protectedIds.has(upload.attachmentId) ? [upload.attachmentId] : []);
    void Promise.all(ids.map(cleanupPhoto)).then((results) => {
      if (active() && generation === cleanupGeneration && results.some((deleted) => !deleted)) {
        publish({ ...snapshot, issue: "cleanup-failed" });
      }
    });
  }

  async function upload(photo: PendingPhoto): Promise<void> {
    if (!active() || pending.get(photo.key) !== photo) return;
    const controller = new AbortController();
    photo.controller?.abort();
    photo.controller = controller;
    const isCurrent = () => active() && pending.get(photo.key) === photo
      && photo.controller === controller && !controller.signal.aborted;
    update(photo.key, { status: "uploading", error: null });
    try {
      if (!photo.attachmentId) {
        const intent = await createMarketplaceReviewPhotoIntent(resourceId, photo.operationId, controller.signal);
        photo.attachmentId = intent.attachmentId;
      }
      if (!isCurrent()) {
        await cleanupAbandoned(photo.attachmentId);
        return;
      }
      const attachment = await uploadMarketplaceReviewPhoto(resourceId, photo.attachmentId, photo.file, controller.signal);
      if (!isCurrent()) {
        await cleanupAbandoned(photo.attachmentId);
        return;
      }
      update(photo.key, { attachment, status: "ready", error: null });
    } catch (error) {
      if (isCurrent()) {
        photo.freshIntent = photo.attachmentId !== null
          || (isAppApiError(error) && error.status === 409 && error.code === "review_attachment_intent_expired");
        update(photo.key, { status: "error", error: error instanceof Error ? error.message : null });
      }
    } finally {
      if (photo.controller === controller) photo.controller = null;
    }
  }

  return {
    snapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    mount: () => {
      mounted = true;
      return () => { mounted = false; discard(); };
    },
    begin: (attachments: readonly CreatorMarketplaceReviewAttachment[]) => {
      if (!active()) return;
      discard();
      publish({ issue: null, changed: false, photos: attachments.map((attachment) => {
        const path = marketReviewPhotoContentPath(resourceId, attachment);
        return { key: attachment.id, attachment, previewUrl: path ? apiPath(path) : null, status: "ready", error: null };
      }) });
    },
    addFiles: async (files: readonly File[]) => {
      if (!active() || preparing || files.length === 0 || snapshot.photos.some((photo) => photo.status === "queued" || photo.status === "uploading" || photo.status === "removing")) return;
      const issue = reviewPhotoSelectionIssue(files, snapshot.photos.length);
      if (issue) { publish({ ...snapshot, issue }); return; }

      let preparedFiles: readonly File[] = files;
      if (files.some((file) => file.type === "image/webp")) {
        preparing = true;
        const prepGeneration = generation;
        const nextFiles: File[] = [];
        try {
          for (const file of files) {
            const prepared = await normalizeReviewPhotoForUpload(file);
            if (!active() || generation !== prepGeneration) return;
            if (!prepared.ok) {
              publish({ ...snapshot, issue: prepared.issue });
              return;
            }
            nextFiles.push(prepared.file);
          }
          preparedFiles = nextFiles;
        } finally {
          preparing = false;
        }
      }

      const queued: PendingPhoto[] = [];
      try {
        for (const file of preparedFiles) {
          const key = crypto.randomUUID();
          queued.push({ key, operationId: key, file, previewUrl: URL.createObjectURL(file), attachmentId: null, freshIntent: false, controller: null });
        }
      } catch {
        for (const photo of queued) URL.revokeObjectURL(photo.previewUrl);
        publish({ ...snapshot, issue: "unavailable" });
        return;
      }
      for (const photo of queued) pending.set(photo.key, photo);
      publish({ issue: null, changed: true, photos: [...snapshot.photos, ...queued.map((photo): MarketReviewDraftPhoto => ({
        key: photo.key, attachment: null, previewUrl: photo.previewUrl, status: "queued", error: null,
      }))] });
      // 파일 수에 비례한 동시 업로드를 만들지 않고 사용자 선택 순서대로 전송한다.
      for (const photo of queued) await upload(photo);
    },
    retry: async (key: string) => {
      const photo = pending.get(key);
      if (!photo || !active() || photo.controller || snapshot.photos.find((item) => item.key === key)?.status !== "error"
        || snapshot.photos.some((item) => item.status === "queued" || item.status === "uploading" || item.status === "removing")) return;
      update(key, { status: "queued", error: null });
      if (photo.freshIntent) {
        // 실패한 업로드의 원장은 닫힐 수 있다. React key는 유지하고 서버 예약만 새로 만든다.
        if (photo.attachmentId && !(await cleanupPhoto(photo.attachmentId)) && active()) {
          publish({ ...snapshot, issue: "cleanup-failed" });
        }
        if (!active() || pending.get(key) !== photo) return;
        try {
          photo.operationId = crypto.randomUUID();
        } catch {
          update(key, { status: "error" });
          publish({ ...snapshot, issue: "unavailable" });
          return;
        }
        photo.attachmentId = null;
        photo.freshIntent = false;
      }
      // ID를 받기 전 통신만 실패했다면 같은 operationId로 미확인 예약을 멱등 회수한다.
      await upload(photo);
    },
    remove: async (key: string) => {
      if (!active()) return;
      const item = snapshot.photos.find((photo) => photo.key === key);
      if (!item || item.status === "removing") return;
      const photo = pending.get(key);
      if (photo) {
        photo.controller?.abort();
        photo.controller = null;
        update(key, { status: "removing", error: null });
        // 명시적으로 뺀 임시 사진만 정리한다. 이미 등록된 사진의 DELETE는 서버가 거절한다.
        if (photo.attachmentId) protectedIds.delete(photo.attachmentId);
        if (photo.attachmentId && !(await cleanupPhoto(photo.attachmentId))) {
          if (active() && pending.get(key) === photo) {
            update(key, { status: item.attachment ? "ready" : "error", error: null });
            publish({ ...snapshot, issue: "cleanup-failed" });
          }
          return;
        }
        if (!active() || pending.get(key) !== photo) return;
        pending.delete(key);
        URL.revokeObjectURL(photo.previewUrl);
      }
      // 기존 공개 사진은 초안에서만 빼고 리뷰를 저장하기 전에는 삭제 요청을 보내지 않는다.
      publish({ ...snapshot, issue: null, changed: true, photos: snapshot.photos.filter((photo) => photo.key !== key) });
    },
    retryCleanup: async () => {
      if (!active() || cleanupRunning) return;
      cleanupRunning = true;
      const cleanupGeneration = generation;
      const results: { id: string; deleted: boolean }[] = [];
      for (const id of [...cleanupIds]) results.push({ id, deleted: await cleanupPhoto(id) });
      cleanupRunning = false;
      if (!active() || generation !== cleanupGeneration) return;
      const removedKeys = new Set<string>();
      for (const photo of pending.values()) {
        if (results.some((result) => result.deleted && result.id === photo.attachmentId)) {
          photo.controller?.abort();
          URL.revokeObjectURL(photo.previewUrl);
          removedKeys.add(photo.key);
          pending.delete(photo.key);
        }
      }
      publish({
        photos: snapshot.photos.filter((photo) => !removedKeys.has(photo.key)),
        changed: snapshot.changed || removedKeys.size > 0,
        issue: results.some((result) => !result.deleted) ? "cleanup-failed" : null,
      });
    },
    cancel: discard,
    startSave: (): readonly string[] | null => {
      if (!active() || snapshot.photos.some((photo) => photo.status !== "ready" || !photo.attachment)) return null;
      const ids = snapshot.photos.flatMap((photo) => photo.attachment ? [photo.attachment.id] : []);
      // 저장 결과가 불확실해도 정리 요청으로 실제 등록된 사진을 되돌리지 않는다.
      for (const id of ids) protectedIds.add(id);
      return ids;
    },
    markSaved: () => {
      for (const photo of pending.values()) {
        URL.revokeObjectURL(photo.previewUrl);
        if (photo.attachmentId) cleanupIds.delete(photo.attachmentId);
      }
      pending.clear();
      publish({ photos: [], issue: null, changed: false });
    },
  };
}

export function useMarketReviewPhotoDraft(resourceId: string, ownerId: string | null) {
  const store = useMemo(() => createPhotoDraft(resourceId, ownerId), [resourceId, ownerId]);
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  useEffect(() => store.mount(), [store]);
  return {
    ...snapshot,
    begin: store.begin,
    addFiles: store.addFiles,
    retry: store.retry,
    remove: store.remove,
    retryCleanup: store.retryCleanup,
    cancel: store.cancel,
    startSave: store.startSave,
    markSaved: store.markSaved,
    ready: snapshot.photos.every((photo) => photo.status === "ready"),
  };
}

export type MarketReviewPhotoDraft = ReturnType<typeof useMarketReviewPhotoDraft>;
