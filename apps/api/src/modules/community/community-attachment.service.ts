import { ConflictException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import {
  CommunityAttachmentFileSchema, CommunityAttachmentIntentSchema,
  type CreateCommunityAttachmentIntent,
} from "@toonstudio/contracts/community-attachments";
import type { FanCafePost } from "@toonstudio/contracts/types";

import { COMMUNITY_ATTACHMENT_STORAGE, type CommunityAttachmentObject, type CommunityAttachmentStoragePort } from "../../platform/adapters/private-object-storage/community-attachments/community-attachment-storage.port";
import { CommunityAttachmentAccess } from "./community-attachment-access";
import { prepareCommunityAttachmentFile, type CommunityUploadFile } from "./community-attachment-file";
import { assertTemporaryCommunityAttachment, communityAttachmentObject, uploadedCommunityAttachment } from "./community-attachment-policy";
import { CommunityAttachmentRepository } from "./community-attachment.repository";
import { CommunityGovernanceError } from "./community-governance";

@Injectable()
export class CommunityAttachmentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommunityAttachmentService.name);
  private availability: { until: number; ready: boolean } | null = null;
  private availabilityCheck: Promise<boolean> | null = null;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;
  private cleaning = false;

  constructor(
    @Inject(CommunityAttachmentRepository) private readonly repository: CommunityAttachmentRepository,
    @Inject(CommunityAttachmentAccess) private readonly access: CommunityAttachmentAccess,
    @Inject(COMMUNITY_ATTACHMENT_STORAGE) private readonly storage: CommunityAttachmentStoragePort | null,
  ) {}

  async available(): Promise<boolean> {
    if (!this.storage) return false;
    if (this.availability && this.availability.until > Date.now()) return this.availability.ready;
    this.availabilityCheck ??= this.repository.available().then((ready) => {
      this.availability = { until: Date.now() + 15_000, ready }; return ready;
    }).finally(() => { this.availabilityCheck = null; });
    return this.availabilityCheck;
  }

  async requireAvailable(): Promise<CommunityAttachmentStoragePort> {
    if (!this.storage || !await this.available()) throw new ServiceUnavailableException({ code: "community_attachments_unavailable" });
    return this.storage;
  }

  async policy(slug: string, userId: string) {
    await this.access.posting(slug, userId);
    return { available: await this.available() };
  }

  async intent(slug: string, userId: string, input: CreateCommunityAttachmentIntent) {
    await this.requireAvailable();
    const scope = await this.access.posting(slug, userId);
    const row = await this.repository.reserve(scope, userId, input);
    return CommunityAttachmentIntentSchema.parse({ attachmentId: row.id, expiresAt: row.expiresAt.toISOString() });
  }

  async authorizeUpload(slug: string, userId: string, id: string): Promise<void> {
    await this.requireAvailable();
    const row = await this.repository.owned(await this.access.posting(slug, userId), userId, id);
    assertTemporaryCommunityAttachment(row);
    if (row.expiresAt.getTime() <= Date.now() || !["reserved", "ready"].includes(row.state)) {
      throw new ConflictException({ code: "community_attachment_not_uploadable" });
    }
  }

  async upload(slug: string, userId: string, id: string, file: CommunityUploadFile | undefined) {
    const storage = await this.requireAvailable();
    const scope = await this.access.posting(slug, userId);
    const claimed = await this.repository.claimUpload(scope, userId, id);
    const token = claimed.leaseToken;
    let attempted: CommunityAttachmentObject | null = null;
    try {
      const expected = CommunityAttachmentFileSchema.parse({ fileName: claimed.fileName, contentType: claimed.contentType, byteLength: claimed.byteLength });
      const prepared = prepareCommunityAttachmentFile(expected, file);
      if (claimed.state === "ready") {
        if (claimed.digest !== prepared.digest) throw new ConflictException({ code: "community_attachment_retry_mismatch" });
        return uploadedCommunityAttachment(claimed);
      }
      if (!token || !claimed.leaseExpiresAt) throw new ConflictException({ code: "community_attachment_upload_expired" });
      const object = storage.reference(id, prepared.digest, prepared.byteLength, prepared.contentType);
      await this.repository.prepareUpload(id, token, object);
      attempted = object;
      await storage.upload(object, prepared.bytes, claimed.leaseExpiresAt.getTime());
      await this.repository.observeRetiredUpload(object);
      const current = await this.access.posting(slug, userId);
      if (current.cafeId !== scope.cafeId) throw new ConflictException({ code: "community_attachment_scope_changed" });
      return uploadedCommunityAttachment(await this.repository.finishUpload(id, token));
    } catch (error) {
      if (token) {
        try { await this.repository.failUpload(id, token); if (attempted) await this.repository.observeRetiredUpload(attempted); }
        catch { this.logger.warn("community_attachment_cleanup_lease_retained"); }
      }
      if (error instanceof HttpException || error instanceof CommunityGovernanceError) throw error;
      this.logger.warn("community_attachment_upload_unavailable");
      throw new ServiceUnavailableException({ code: "community_attachment_upload_unavailable" });
    }
  }

  async cancel(slug: string, userId: string, id: string) {
    if (!await this.repository.available()) throw new ServiceUnavailableException({ code: "community_attachments_unavailable" });
    await this.repository.cancel(userId, slug, id);
    return { deleted: true as const };
  }

  async content(postId: string, id: string, viewerId: string | null) {
    const storage = await this.requireAvailable();
    const first = await this.repository.bound(postId, id);
    await this.access.reading(first, viewerId);
    let bytes: Buffer;
    try { bytes = await storage.read(communityAttachmentObject(first)); }
    catch { throw new ServiceUnavailableException({ code: "community_attachment_content_unavailable" }); }
    // 저장소를 기다리는 동안 글 삭제·비공개 전환·차단·회원 권한 회수가 일어났는지 다시 확인한다.
    const current = await this.repository.bound(postId, id);
    await this.access.reading(current, viewerId);
    if (current.digest !== first.digest) throw new ConflictException({ code: "community_attachment_changed" });
    return { bytes, contentType: current.contentType, fileName: current.fileName };
  }

  async project(posts: readonly FanCafePost[]): Promise<FanCafePost[]> {
    const cafePosts = posts.filter((post) => post.scope === "cafe");
    if (!cafePosts.length) return [...posts];
    if (!await this.available()) return posts.map((post) => post.scope === "cafe" ? { ...post, attachmentsAvailable: false } : post);
    try {
      const values = await this.repository.forPosts(cafePosts.map((post) => post.id));
      return posts.map((post) => post.scope === "cafe" ? { ...post, attachments: values.get(post.id) ?? [], attachmentsAvailable: true } : post);
    } catch {
      this.availability = { until: Date.now() + 15_000, ready: false };
      this.logger.warn("community_attachment_projection_unavailable");
      return posts.map((post) => post.scope === "cafe" ? { ...post, attachmentsAvailable: false } : post);
    }
  }

  onModuleInit(): void {
    if (!this.storage) return;
    this.cleanupTimer = setInterval(() => { void this.cleanup().catch(() => this.logger.warn("community_attachment_cleanup_unavailable")); }, 60_000);
    this.cleanupTimer.unref();
  }
  onModuleDestroy(): void { if (this.cleanupTimer) clearInterval(this.cleanupTimer); this.cleanupTimer = null; }
  async cleanup(): Promise<void> {
    if (this.cleaning || !this.storage || !await this.available()) return;
    this.cleaning = true;
    try {
      for (const row of await this.repository.claimCleanup()) {
        let deleted = false;
        try { if (row.objectPath) await this.storage.delete(communityAttachmentObject(row)); deleted = true; }
        catch { this.logger.warn("community_attachment_cleanup_retry_scheduled"); }
        await this.repository.finishCleanup(row, deleted);
      }
    } finally { this.cleaning = false; }
  }
}
