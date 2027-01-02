import { createHash } from "node:crypto";

import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  PayloadTooLargeException,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import {
  STUDIO_STORY_CONTI_IMAGE_MAX_BYTES,
  STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_BYTES,
  STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_COUNT,
  type StudioStoryContiImageRef,
} from "@toonstudio/contracts/studio-story-conti-persistence";

import {
  PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION,
  PRIVATE_OBJECT_STORAGE_LEGACY_CONTRACT_VERSION,
  isLocatedPrivateObjectReference,
  type PrivateObjectReference,
} from "../../platform/adapters/private-object-storage/private-object-storage.contract";
import {
  PRIVATE_OBJECT_STORAGE_PORT,
  type PrivateObjectStoragePort,
} from "../../platform/adapters/private-object-storage/private-object-storage.port";
import {
  STUDIO_PROJECT_PERSISTENCE_REPOSITORY,
  type StudioProjectPersistenceRepository,
} from "./studio-project-persistence.repository";
import {
  resolveStudioProjectActorAccess,
  studioProjectActorId,
  studioProjectIdFromParams,
  studioProjectUserIdFromParams,
} from "./studio-project-persistence.service";
import {
  STUDIO_STORY_CONTI_IMAGE_REPOSITORY,
  type StudioStoryContiImageRepository,
  type StudioStoryContiImageRow,
  type StudioStoryContiImageSweepCandidate,
} from "./studio-story-conti-image.repository";

/**
 * 콘티 이미지 바이트의 저장 목적은 derived다. 기기 문서가 dataUrl
 * 원본을 유지하고 서버 객체는 동기화 사본이라, 참조가 끊긴 뒤
 * 유예 기간이 지나면 지울 수 있어야 한다. source 목적은 포트에서
 * 삭제가 금지돼 있어(SOURCE_DELETE_FORBIDDEN) 정리 경로와 양립하지
 * 않는다.
 */
export const STUDIO_STORY_CONTI_IMAGE_PURPOSE = "derived" as const;
/** 참조가 끊긴 이미지 행과 객체를 지우기 전 유예 기간. */
export const STUDIO_STORY_CONTI_IMAGE_SWEEP_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const SWEEP_LIMIT = 200;
const SIGNED_READ_EXPIRES_SECONDS = 3_600;

export interface StudioStoryContiImageUploadFile {
  readonly buffer: Buffer;
  readonly mimetype?: string;
  readonly size?: number;
}

type ContiImageContentType = StudioStoryContiImageRef["contentType"];

/** 매직 바이트로 실제 이미지 형식을 판정한다. 선언 형식은 믿지 않는다. */
export function sniffStudioStoryContiImageContentType(
  bytes: Uint8Array,
): ContiImageContentType | null {
  if (
    bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e
    && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a
    && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46
    && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45
    && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function objectReference(row: {
  readonly digest: string;
  readonly contentType: string;
  readonly byteLength: number;
  readonly providerId: string | null;
}): PrivateObjectReference {
  const hex = row.digest.slice("sha256:".length);
  const base = {
    purpose: STUDIO_STORY_CONTI_IMAGE_PURPOSE,
    digest: row.digest,
    objectPath: `sha256/${hex.slice(0, 2)}/${hex}`,
    byteLength: row.byteLength,
    contentType: row.contentType,
  };
  if (
    row.providerId === "supabase"
    || row.providerId === "cloudflare-r2"
    || row.providerId === "backblaze-b2"
  ) {
    return {
      contractVersion: PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION,
      providerId: row.providerId,
      ...base,
    };
  }
  return {
    contractVersion: PRIVATE_OBJECT_STORAGE_LEGACY_CONTRACT_VERSION,
    ...base,
  };
}

function imageRef(row: StudioStoryContiImageRow): StudioStoryContiImageRef {
  return {
    kind: "toonstudio.conti-image-ref",
    digest: row.digest,
    contentType: row.contentType as ContiImageContentType,
    byteLength: row.byteLength,
  };
}

function forbidden(message: string): ForbiddenException {
  return new ForbiddenException({
    code: "project_document_forbidden",
    message,
  });
}

/**
 * 기획 콘티 이미지의 업로드·조회·정리 경계.
 *
 * 문서는 참조 객체만 들고, 바이트는 내용 주소 오브젝트 스토리지에
 * 둔다. 업로드와 존재 확인은 문서 쓰기 권한, 서명 읽기는 읽기 권한과
 * 해당 이름공간 행 존재를 함께 요구한다. 다른 프로젝트의 digest는
 * 행이 없어 404로 답해 존재 여부를 드러내지 않는다.
 */
@Injectable()
export class StudioStoryContiImageService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(StudioStoryContiImageService.name);
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private sweeping = false;

  constructor(
    @Inject(STUDIO_PROJECT_PERSISTENCE_REPOSITORY)
    private readonly projects: StudioProjectPersistenceRepository,
    @Inject(STUDIO_STORY_CONTI_IMAGE_REPOSITORY)
    private readonly images: StudioStoryContiImageRepository,
    @Optional()
    @Inject(PRIVATE_OBJECT_STORAGE_PORT)
    private readonly storage: PrivateObjectStoragePort | null = null,
  ) {}

  onModuleInit(): void {
    if (!this.storage) return;
    this.sweepTimer = setInterval(() => {
      void this.sweep().catch(() =>
        this.logger.warn("story_conti_image_sweep_unavailable"),
      );
    }, SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = null;
  }

  private requireStorage(): PrivateObjectStoragePort {
    if (!this.storage) {
      throw new ServiceUnavailableException({
        code: "story_conti_image_storage_unavailable",
        message: "콘티 이미지 저장소를 사용할 수 없어요.",
      });
    }
    return this.storage;
  }

  private async access(
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId: string | undefined,
    permission: "read" | "writeDocuments",
  ): Promise<{ ownerId: string; projectId: string }> {
    const actorId = studioProjectActorId(userId);
    const projectId = studioProjectIdFromParams(rawProjectId);
    const ownerId = rawOwnerId
      ? studioProjectUserIdFromParams(rawOwnerId, "소유자")
      : actorId;
    const access = await resolveStudioProjectActorAccess(
      this.projects,
      actorId,
      ownerId,
      projectId,
    );
    if (!access.permissions[permission]) {
      throw forbidden(
        permission === "read"
          ? "이 프로젝트 콘티 이미지를 읽을 권한이 없어요."
          : "이 프로젝트 콘티 이미지를 올릴 권한이 없어요.",
      );
    }
    return { ownerId, projectId };
  }

  /** 아직 없는 digest만 돌려준다. 클라이언트는 그만큼만 업로드한다. */
  async checkImages(
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId: string | undefined,
    digests: readonly string[],
  ): Promise<{ readonly missingDigests: readonly string[] }> {
    const { ownerId, projectId } = await this.access(
      userId,
      rawProjectId,
      rawOwnerId,
      "writeDocuments",
    );
    const unique = [...new Set(digests)];
    const found = new Set(
      (await this.images.findImages(ownerId, projectId, unique)).map(
        (row) => row.digest,
      ),
    );
    return { missingDigests: unique.filter((digest) => !found.has(digest)) };
  }

  async uploadImage(
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId: string | undefined,
    file: StudioStoryContiImageUploadFile | undefined,
  ): Promise<{ readonly image: StudioStoryContiImageRef; readonly created: boolean }> {
    const { ownerId, projectId } = await this.access(
      userId,
      rawProjectId,
      rawOwnerId,
      "writeDocuments",
    );
    if (!file || file.buffer.byteLength === 0) {
      throw new BadRequestException({
        code: "story_conti_image_missing",
        message: "업로드할 콘티 이미지를 확인해 주세요.",
      });
    }
    const bytes = file.buffer;
    if (bytes.byteLength > STUDIO_STORY_CONTI_IMAGE_MAX_BYTES) {
      throw new PayloadTooLargeException({
        code: "story_conti_image_too_large",
        message: "콘티 이미지는 한 장에 16 MiB까지 올릴 수 있어요.",
      });
    }
    const contentType = sniffStudioStoryContiImageContentType(bytes);
    const declared = file.mimetype?.split(";")[0]?.trim().toLowerCase();
    if (
      !contentType
      || (declared
        && declared !== "application/octet-stream"
        && declared !== contentType)
    ) {
      throw new BadRequestException({
        code: "story_conti_image_format",
        message: "PNG·JPEG·WebP 이미지만 올릴 수 있어요. 파일 형식을 확인해 주세요.",
      });
    }
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    const existing = await this.images.getImage(ownerId, projectId, digest);
    if (existing) {
      const recorded = await this.images.recordImage({
        ownerId,
        projectId,
        digest,
        contentType,
        byteLength: bytes.byteLength,
        providerId: existing.providerId,
      });
      if (recorded.status === "recorded") {
        return { image: imageRef(recorded.row), created: false };
      }
    }
    const usage = await this.images.usage(ownerId, projectId);
    if (
      usage.count + 1 > STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_COUNT
      || usage.totalBytes + bytes.byteLength
        > STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_BYTES
    ) {
      throw new PayloadTooLargeException({
        code: "story_conti_image_quota_exceeded",
        message: "이 프로젝트의 콘티 이미지 보관 한도를 넘었어요. 쓰지 않는 이미지를 줄여 주세요.",
      });
    }
    const storage = this.requireStorage();
    const namespace = createHash("sha256")
      .update(`${ownerId}:${projectId}`)
      .digest("hex")
      .slice(0, 32);
    const uploaded = await storage.uploadImmutable({
      purpose: STUDIO_STORY_CONTI_IMAGE_PURPOSE,
      contentType,
      bytes: Uint8Array.from(bytes),
      controlMetadata: {
        documentId: `conti-${namespace}`,
        operationId: `conti-image-${digest.slice("sha256:".length, "sha256:".length + 32)}`,
        labels: { kind: "story-conti-image" },
      },
    });
    if (
      uploaded.digest !== digest
      || uploaded.byteLength !== bytes.byteLength
      || uploaded.contentType !== contentType
    ) {
      throw new ServiceUnavailableException({
        code: "story_conti_image_storage_mismatch",
        message: "콘티 이미지 저장 결과를 확인하지 못했어요.",
      });
    }
    const recorded = await this.images.recordImage({
      ownerId,
      projectId,
      digest,
      contentType,
      byteLength: bytes.byteLength,
      providerId: isLocatedPrivateObjectReference(uploaded)
        ? uploaded.providerId
        : null,
    });
    if (recorded.status === "quota-exceeded") {
      // 동시 업로드 경합으로 쿼터를 넘긴 경우다. 객체는 내용 주소라
      // 다른 이름공간 참조와 공유될 수 있어 여기서 지우지 않는다.
      throw new PayloadTooLargeException({
        code: "story_conti_image_quota_exceeded",
        message: "이 프로젝트의 콘티 이미지 보관 한도를 넘었어요. 쓰지 않는 이미지를 줄여 주세요.",
      });
    }
    return { image: imageRef(recorded.row), created: recorded.created };
  }

  /** 읽기 권한과 이름공간 행이 모두 있을 때만 서명 읽기 주소를 만든다. */
  async signedReadUrl(
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId: string | undefined,
    digest: string,
  ): Promise<string> {
    const { ownerId, projectId } = await this.access(
      userId,
      rawProjectId,
      rawOwnerId,
      "read",
    );
    const row = await this.images.getImage(ownerId, projectId, digest);
    if (!row) {
      throw new NotFoundException({
        code: "story_conti_image_not_found",
        message: "콘티 이미지를 찾지 못했어요.",
      });
    }
    const signed = await this.requireStorage().createSignedReadUrl({
      object: objectReference(row),
      expiresInSeconds: SIGNED_READ_EXPIRES_SECONDS,
    });
    return signed.url;
  }

  /**
   * 참조가 끊기고 유예가 지난 행을 정리한다. 같은 digest를 다른
   * 이름공간이 아직 쓰면 행만 지우고 객체는 보존한다. 행 삭제는
   * 삭제 시점에 참조를 다시 확인하므로 동시 저장과 경합해도 살아
   * 있는 참조를 끊지 않는다.
   */
  async sweep(now: Date = new Date()): Promise<{
    readonly deletedRows: number;
    readonly deletedObjects: number;
  }> {
    if (this.sweeping || !this.storage) {
      return { deletedRows: 0, deletedObjects: 0 };
    }
    this.sweeping = true;
    try {
      const cutoff = new Date(
        now.getTime() - STUDIO_STORY_CONTI_IMAGE_SWEEP_GRACE_MS,
      );
      const candidates = await this.images.listSweepCandidates(
        cutoff,
        SWEEP_LIMIT,
      );
      let deletedRows = 0;
      let deletedObjects = 0;
      const rowOnly = candidates.filter((row) => row.sharedWithLive);
      if (rowOnly.length > 0) {
        deletedRows += await this.images.deleteImageRows(rowOnly, cutoff);
      }
      const byDigest = new Map<string, StudioStoryContiImageSweepCandidate[]>();
      for (const row of candidates) {
        if (row.sharedWithLive) continue;
        const group = byDigest.get(row.digest) ?? [];
        group.push(row);
        byDigest.set(row.digest, group);
      }
      for (const group of byDigest.values()) {
        const first = group[0] as StudioStoryContiImageSweepCandidate;
        // 행을 먼저 조건부로 지운다. 후보 조회 뒤 저장이 참조를
        // 되살렸으면 행이 남아 객체를 지우지 않는다. 객체 삭제에
        // 실패하면 고아 객체가 남지만 문서 참조가 깨지지는 않는다.
        const removed = await this.images.deleteImageRows(group, cutoff);
        deletedRows += removed;
        if (removed !== group.length) continue;
        try {
          await this.storage.deleteGeneratedObject({
            object: objectReference(first),
          });
          deletedObjects += 1;
        } catch {
          this.logger.warn("story_conti_image_sweep_delete_failed");
        }
      }
      return { deletedRows, deletedObjects };
    } finally {
      this.sweeping = false;
    }
  }
}
