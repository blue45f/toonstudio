import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { COMMUNITY_ATTACHMENT_MAX_COUNT, type CommunityUploadedAttachment } from "@toonstudio/contracts/community-attachments";

import { getCommunityActorKey } from "../components/community-draft-scope";
import { cancelCommunityAttachment, communityAttachmentPolicy, communityFileMetadata,
  createCommunityAttachmentIntent, uploadCommunityAttachment, type CommunityAttachmentHeaders } from "./community-attachment-api";
import { useCommunityAttachmentExpiry } from "./use-community-attachment-expiry";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("CommunityAttachments", ko, en);
export interface CommunityUploadJob {
  readonly key: string;
  readonly file: File;
  readonly state: "uploading" | "failed" | "cancelling";
  readonly message?: string;
  readonly attachmentId?: string;
}
interface UploadOptions {
  readonly actorKey: string;
  readonly slug: string | undefined;
  readonly enabled: boolean;
  readonly headers: CommunityAttachmentHeaders;
  readonly attachments: readonly CommunityUploadedAttachment[];
  readonly onChange: (action: SetStateAction<CommunityUploadedAttachment[]>) => void;
}

/** 호출 측 계정·인증 세대·그룹 키가 바뀌면 미완료 업로드를 중단하고 원래 작성기의 글을 보존한다. */
export function useCommunityUploads(options: UploadOptions) {
  const [jobs, setJobs] = useState<CommunityUploadJob[]>([]);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [policyRevision, setPolicyRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<readonly string[]>([]);
  const [editingCaption, setEditingCaption] = useState(false);
  const expiry = useCommunityAttachmentExpiry(options.attachments);
  const active = useRef(true);
  const latest = useRef(options);
  latest.current = options;
  const pending = useRef(new Map<string, CommunityUploadJob>());
  const controllers = useRef(new Map<string, AbortController>());
  const removingIds = useRef(new Set<string>());
  const { actorKey, slug, enabled, headers } = options;
  const current = useCallback(() => active.current && getCommunityActorKey() === actorKey, [actorKey]);

  useEffect(() => {
    active.current = true;
    const requests = controllers.current;
    const unfinished = pending.current;
    return () => {
      active.current = false;
      for (const controller of requests.values()) controller.abort();
      for (const job of unfinished.values()) {
        if (slug && job.attachmentId) void cancelCommunityAttachment(slug, job.attachmentId, headers).catch(() => undefined);
      }
    };
  }, [actorKey, slug, headers]);

  useEffect(() => {
    if (!enabled || !slug) return;
    let disposed = false;
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 30_000);
    setAvailable(null);
    void communityAttachmentPolicy(slug, headers, controller.signal).then((value) => {
      if (!disposed && current() && !controller.signal.aborted) { setAvailable(value); setError(null); }
    }).catch(() => {
      if (!disposed && current()) { setAvailable(false); setError(bi("파일 첨부를 사용할 수 없어요. 글은 계속 작성할 수 있어요.", "File attachments are unavailable. You can keep writing.")); }
    }).finally(() => globalThis.clearTimeout(timer));
    return () => { disposed = true; controller.abort(); globalThis.clearTimeout(timer); };
  }, [current, slug, enabled, headers, policyRevision]);

  function update(job: CommunityUploadJob): void {
    pending.current.set(job.key, job);
    if (current()) setJobs([...pending.current.values()]);
  }
  function forget(key: string): void {
    pending.current.delete(key);
    if (current()) setJobs([...pending.current.values()]);
  }

  async function upload(job: CommunityUploadJob): Promise<void> {
    if (!slug || !current() || pending.current.get(job.key)?.state !== "uploading") return;
    const controller = new AbortController();
    controllers.current.set(job.key, controller);
    const timer = globalThis.setTimeout(() => controller.abort(), 90_000);
    let attachmentId: string | undefined;
    const live = () => current() && pending.current.get(job.key)?.state === "uploading" && !controller.signal.aborted;
    try {
      const intent = await createCommunityAttachmentIntent(slug, job.file, job.key, headers, controller.signal);
      attachmentId = intent.attachmentId;
      if (!live()) { void cancelCommunityAttachment(slug, attachmentId, headers).catch(() => undefined); return; }
      update({ ...job, attachmentId });
      const uploaded = await uploadCommunityAttachment(slug, attachmentId, job.file, headers, controller.signal);
      if (!live()) { void cancelCommunityAttachment(slug, attachmentId, headers).catch(() => undefined); return; }
      forget(job.key);
      options.onChange((values) => [...values.filter((value) => value.id !== uploaded.id), uploaded]);
    } catch (caught) {
      if (attachmentId) void cancelCommunityAttachment(slug, attachmentId, headers).catch(() => undefined);
      if (current() && pending.current.get(job.key)?.state === "uploading") {
        update({ ...job, attachmentId, state: "failed", message: controller.signal.aborted
          ? bi("업로드가 중단됐어요. 선택한 파일로 다시 시도할 수 있어요.", "The upload stopped. You can retry the selected file.")
          : caught instanceof Error ? caught.message : bi("파일을 올리지 못했어요.", "The file could not be uploaded.") });
      }
    } finally {
      globalThis.clearTimeout(timer);
      if (controllers.current.get(job.key) === controller) controllers.current.delete(job.key);
    }
  }

  function select(files: FileList | readonly File[] | null): boolean {
    if (!files || !enabled || !slug || available !== true || !current()) return false;
    const selected = Array.from(files);
    if (selected.length === 0) return false;
    if (selected.length + latest.current.attachments.length + pending.current.size > COMMUNITY_ATTACHMENT_MAX_COUNT) {
      setError(bi("영상·문서는 합쳐서 최대 3개까지 첨부할 수 있어요.", "Attach up to three videos and documents in total.")); return false;
    }
    try { for (const file of selected) communityFileMetadata(file); }
    catch (caught) { setError(caught instanceof Error ? caught.message : bi("파일 형식을 확인해 주세요.", "Check the file type.")); return false; }
    setError(null);
    const queue = selected.map((file) => {
      const job: CommunityUploadJob = { key: crypto.randomUUID(), file, state: "uploading" };
      update(job); return job;
    });
    void (async () => { for (const job of queue) await upload(job); })();
    return true;
  }

  async function cancelJob(key: string): Promise<void> {
    const job = pending.current.get(key);
    if (!job || !slug || !current()) return;
    controllers.current.get(key)?.abort();
    update({ ...job, state: "cancelling" });
    try {
      if (job.attachmentId) await cancelCommunityAttachment(slug, job.attachmentId, headers);
      if (current()) forget(key);
    } catch (caught) {
      if (current()) update({ ...job, state: "failed", message: caught instanceof Error ? caught.message : bi("취소하지 못했어요.", "Cancellation failed.") });
    }
  }

  function retry(key: string): void {
    const job = pending.current.get(key);
    if (!job || job.state !== "failed" || !slug || available !== true || !current()) return;
    if (job.attachmentId) void cancelCommunityAttachment(slug, job.attachmentId, headers).catch(() => undefined);
    forget(key);
    const next: CommunityUploadJob = { key: crypto.randomUUID(), file: job.file, state: "uploading" };
    update(next); void upload(next);
  }

  async function remove(id: string): Promise<void> {
    if (!slug || !current() || removingIds.current.has(id)) return;
    removingIds.current.add(id); setRemoving([...removingIds.current]); setError(null);
    try {
      await cancelCommunityAttachment(slug, id, headers);
      if (current()) options.onChange((values) => values.filter((value) => value.id !== id));
    } catch (caught) {
      if (current()) setError(caught instanceof Error ? caught.message : bi("첨부를 제거하지 못했어요. 원고는 유지돼요.", "The attachment could not be removed. Your draft is preserved."));
    } finally { removingIds.current.delete(id); if (current()) setRemoving([...removingIds.current]); }
  }

  function canSubmit(): boolean {
    return !editingCaption && pending.current.size === 0 && removingIds.current.size === 0 && latest.current.attachments.every((file) => Date.parse(file.expiresAt) > Date.now());
  }
  return { jobs, available, error, removing, expiry, editingCaption, setEditingCaption, select, cancelJob, retry, remove, canSubmit,
    blocked: editingCaption || jobs.length > 0 || removing.length > 0 || expiry.expiredIds.length > 0 || (options.attachments.length > 0 && !expiry.checked),
    checkAvailability: () => setPolicyRevision((value) => value + 1) };
}
