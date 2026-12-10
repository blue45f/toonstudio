import "reflect-metadata";
import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { validateRuntimeDatabaseRole } from "../../../../../scripts/validate-production-database-url.mjs";
import { CommunityAttachmentObjectSchema, type CommunityAttachmentObject, type CommunityAttachmentStoragePort } from "../../platform/adapters/private-object-storage/community-attachments/community-attachment-storage.port";
import type { CommunityAttachmentContentType } from "@toonstudio/contracts/community-attachments";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.CI && !databaseUrl) throw new Error("Community attachments require the disposable PostgreSQL suite.");

class PrivateFixtureStorage implements CommunityAttachmentStoragePort {
  readonly objects = new Map<string, Buffer>();
  beforeRead: (() => Promise<void>) | null = null;
  beforeUpload: (() => Promise<void>) | null = null;
  reference(id: string, digest: string, byteLength: number, contentType: CommunityAttachmentContentType): CommunityAttachmentObject {
    return CommunityAttachmentObjectSchema.parse({ id, digest, byteLength, contentType, providerId: "cloudflare-r2",
      purpose: "community-attachment", bucket: "test-community-export", objectPath: `community-attachments/${id}/${digest}` });
  }
  async upload(object: CommunityAttachmentObject, bytes: Uint8Array): Promise<void> {
    CommunityAttachmentObjectSchema.parse(object); await this.beforeUpload?.(); this.objects.set(object.objectPath, Buffer.from(bytes));
  }
  async read(object: CommunityAttachmentObject): Promise<Buffer> {
    CommunityAttachmentObjectSchema.parse(object); const value = this.objects.get(object.objectPath);
    if (!value) throw new Error("fixture_missing"); await this.beforeRead?.(); return Buffer.from(value);
  }
  async delete(object: CommunityAttachmentObject): Promise<void> {
    CommunityAttachmentObjectSchema.parse(object); this.objects.delete(object.objectPath);
  }
}

describe.skipIf(!databaseUrl)("그룹 첨부 실제 PostgreSQL 소유권·결합·lease", () => {
  let owner: Pool; let runtimePool: Pool;
  let database: typeof import("../../platform/database");
  let Repository: typeof import("./community-attachment.repository").CommunityAttachmentRepository;
  let Access: typeof import("./community-attachment-access").CommunityAttachmentAccess;
  let Service: typeof import("./community-attachment.service").CommunityAttachmentService;
  let createPost: typeof import("./community-post-create").createCommunityPost;
  const users: string[] = []; const cafes: string[] = [];
  beforeAll(async () => {
    if (!databaseUrl) throw new Error("TEST_DATABASE_URL required");
    validatePostgresIntegrationUrl(databaseUrl);
    const role = validateRuntimeDatabaseRole(process.env.TEST_RUNTIME_DATABASE_ROLE ?? process.env.STUDIO_LIVE_POSTGRES_RUNTIME_ROLE);
    owner = new Pool({ connectionString: databaseUrl, max: 2 });
    const runtimeUrl = new URL(databaseUrl); runtimeUrl.searchParams.set("options", `-c role=${role}`);
    vi.stubEnv("DATABASE_URL", runtimeUrl.toString());
    const modules = await Promise.all([import("../../platform/database"), import("./community-attachment.repository"),
      import("./community-attachment-access"), import("./community-attachment.service"), import("./community-post-create")]);
    [database] = modules; Repository = modules[1].CommunityAttachmentRepository; Access = modules[2].CommunityAttachmentAccess;
    Service = modules[3].CommunityAttachmentService; createPost = modules[4].createCommunityPost;
    runtimePool = database.dbPool;
    expect((await runtimePool.query<{ current_user: string }>("select current_user")).rows[0]?.current_user).toBe(role);
    expect((await owner.query("select to_regclass('public.community_post_attachment') as relation")).rows[0]?.relation).toBeTruthy();
  }, 30_000);
  afterAll(async () => {
    await runtimePool?.end();
    if (owner) {
      if (cafes.length) await owner.query('DELETE FROM public.community_post_attachment WHERE "cafeKey" = ANY($1::text[])', [cafes]);
      if (users.length) await owner.query('DELETE FROM public."user" WHERE id = ANY($1::text[])', [users]);
      await owner.end();
    }
    vi.unstubAllEnvs();
  });

  async function fixture() {
    const author = randomUUID(); const viewer = randomUUID(); const outsider = randomUUID(); const cafeId = randomUUID();
    const slug = `attachment-fixture-${randomUUID()}`; let clock = new Date();
    for (const id of [author, viewer, outsider]) {
      await owner.query('INSERT INTO public."user" (id,name,status) VALUES ($1,$2,\'active\')', [id, "첨부 테스트"]); users.push(id);
    }
    await owner.query('INSERT INTO public.community_cafe (id,slug,name,"createdBy",visibility) VALUES ($1,$2,$3,$4,\'private\')', [cafeId, slug, "첨부 그룹", author]); cafes.push(cafeId);
    for (const [id, role] of [[author, "owner"], [viewer, "member"]]) {
      await owner.query('INSERT INTO public.community_cafe_member ("cafeId","userId",role) VALUES ($1,$2,$3)', [cafeId, id, role]);
    }
    const storage = new PrivateFixtureStorage(); const repository = new Repository(database.db, () => clock);
    const access = new Access(); const service = new Service(repository, access, storage);
    const bytes = Buffer.from("# 작성한 원고\n원문을 보존합니다.\n");
    const input = { operationId: randomUUID(), fileName: "원고.md", contentType: "text/markdown" as const, byteLength: bytes.length };
    const uploadFile = { buffer: bytes, originalname: input.fileName, mimetype: input.contentType, size: bytes.length };
    const scope = { cafeId, targetSlug: slug };
    const postInput = (ids: string[]) => ({ scope: "cafe" as const, targetId: slug, targetLabel: "첨부 그룹", kind: "talk" as const,
      title: "첨부 게시물", text: "원고와 파일을 함께 게시합니다.", tags: [], images: [], attachmentIds: ids });
    async function ready() {
      const intent = await service.intent(slug, author, { ...input, operationId: randomUUID() });
      return service.upload(slug, author, intent.attachmentId, uploadFile);
    }
    return { author, viewer, outsider, cafeId, slug, service, repository, storage, bytes, input, uploadFile, scope, postInput, ready,
      advance: (milliseconds: number) => { clock = new Date(clock.getTime() + milliseconds); } };
  }

  it("동일 operationId의 동시 intent는 같은 ID 하나만 만들고 다른 파일·계정을 거절한다", async () => {
    const f = await fixture();
    const intents = await Promise.all(Array.from({ length: 3 }, () => f.service.intent(f.slug, f.author, f.input)));
    expect(new Set(intents.map((value) => value.attachmentId)).size).toBe(1);
    const id = intents[0]!.attachmentId;
    await expect(f.service.intent(f.slug, f.author, { ...f.input, fileName: "다른.md" })).rejects.toThrow();
    await expect(f.repository.owned(f.scope, f.viewer, id)).rejects.toThrow();
    await expect(f.service.intent(f.slug, f.outsider, f.input)).rejects.toThrow();
    expect((await owner.query('SELECT count(*)::int as count FROM public.community_post_attachment WHERE "ownerId"=$1 AND "operationId"=$2', [f.author, f.input.operationId])).rows[0]?.count).toBe(1);
  });
  it("미완료·타인·다른 그룹 첨부를 게시하면 새 글을 남기지 않는다", async () => {
    const f = await fixture(); const g = await fixture();
    const unfinished = await f.service.intent(f.slug, f.author, f.input); const other = await g.ready();
    for (const id of [unfinished.attachmentId, other.id]) await expect(createPost(f.author, f.postInput([id]))).rejects.toThrow();
    const own = await f.ready(); await expect(createPost(f.viewer, f.postInput([own.id]))).rejects.toThrow();
    expect((await owner.query('SELECT count(*)::int as count FROM public.fan_post WHERE "targetId"=$1', [f.slug])).rows[0]?.count).toBe(0);
  });
  it("준비 완료 첨부의 중복 게시 요청은 하나만 결합하고 이후 취소·재사용을 거절한다", async () => {
    const f = await fixture(); const file = await f.ready();
    const attempts = await Promise.allSettled([createPost(f.author, f.postInput([file.id])), createPost(f.author, f.postInput([file.id]))]);
    expect(attempts.filter((value) => value.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((value) => value.status === "rejected")).toHaveLength(1);
    const created = attempts.find((value) => value.status === "fulfilled");
    if (!created || created.status !== "fulfilled") throw new Error("post_missing");
    const post = created.value;
    expect((await f.service.content(post.id, file.id, f.viewer)).bytes).toEqual(f.bytes);
    await expect(f.service.cancel(f.slug, f.author, file.id)).rejects.toThrow();
    await expect(f.service.content(post.id, file.id, f.outsider)).rejects.toThrow();
    await owner.query('DELETE FROM public.fan_post WHERE id=$1', [post.id]);
    await expect(f.service.content(post.id, file.id, f.viewer)).rejects.toThrow();
    await expect(createPost(f.author, f.postInput([file.id]))).rejects.toThrow();
    const retired = await owner.query('SELECT "postId","postKey" FROM public.community_post_attachment WHERE id=$1', [file.id]);
    expect(retired.rows[0]).toEqual({ postId: null, postKey: post.id });
  });
  it("다운로드 중 private 그룹의 membership 회수·공개→비공개 전환을 재확인한다", async () => {
    const f = await fixture(); const file = await f.ready(); const post = await createPost(f.author, f.postInput([file.id]));
    f.storage.beforeRead = async () => { await owner.query('DELETE FROM public.community_cafe_member WHERE "cafeId"=$1 AND "userId"=$2', [f.cafeId, f.viewer]); };
    await expect(f.service.content(post.id, file.id, f.viewer)).rejects.toThrow();
    await owner.query('UPDATE public.community_cafe SET visibility=\'public\' WHERE id=$1', [f.cafeId]);
    f.storage.beforeRead = async () => { await owner.query('UPDATE public.community_cafe SET visibility=\'private\' WHERE id=$1', [f.cafeId]); };
    await expect(f.service.content(post.id, file.id, null)).rejects.toThrow();
  });
  it("취소 후 늦은 PUT은 완료 상태로 되돌아오지 않고 lease 이후 전용 객체만 정리한다", async () => {
    const f = await fixture(); const intent = await f.service.intent(f.slug, f.author, f.input);
    let started: () => void = () => undefined; let release: () => void = () => undefined;
    const observed = new Promise<void>((resolve) => { started = resolve; }); const gate = new Promise<void>((resolve) => { release = resolve; });
    f.storage.beforeUpload = async () => { started(); await gate; };
    const uploading = f.service.upload(f.slug, f.author, intent.attachmentId, f.uploadFile);
    const rejected = expect(uploading).rejects.toThrow();
    await observed; await f.service.cancel(f.slug, f.author, intent.attachmentId); release(); await rejected;
    expect(f.storage.objects.size).toBe(1); await f.service.cleanup(); expect(f.storage.objects.size).toBe(1);
    await expect(createPost(f.author, f.postInput([intent.attachmentId]))).rejects.toThrow();
    f.advance(181_000); await f.service.cleanup(); expect(f.storage.objects.size).toBe(0);
    const row = (await owner.query('SELECT state,digest,"postKey" FROM public.community_post_attachment WHERE id=$1', [intent.attachmentId])).rows[0];
    expect(row).toEqual({ state: "deleted", digest: createHash("sha256").update(f.bytes).digest("hex"), postKey: null });
  });
});
