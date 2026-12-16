import "reflect-metadata";
import { crc32 } from "node:zlib";
import { ForbiddenException, Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Image, encodePng } from "image-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createProductionProjectAggregate } from "@toonstudio/contracts/production";

import { ProductionCollaborationService } from "./production-collaboration.service";
import { ProductionProjectCoverController } from "./production-project-cover.controller";
import { PRODUCTION_PROJECT_COVER_MAX_BYTES } from "./production-project-cover-image";

function setup(edit = true) {
  const aggregate = createProductionProjectAggregate({
    projectId: "project-1", workId: "work-1", title: "표지 시험", collaborationModel: "co-creator",
    ownerPartyId: "party-owner", ownerUserId: "owner-1", ownerDisplayName: "제작자",
    at: "2026-12-09T00:00:00.000Z",
  });
  const getProject = vi.fn<ProductionCollaborationService["getProject"]>().mockResolvedValue({
    aggregate, access: { view: true, comment: true, edit, manage: false, owner: false, role: edit ? "editor" : "viewer" },
  });
  return { aggregate, getProject, controller: new ProductionProjectCoverController({ getProject }) };
}
function file() {
  const buffer = Buffer.from(encodePng(new Image(2, 2, { colorModel: "RGBA" })));
  return { buffer, size: buffer.byteLength, mimetype: "image/png" };
}
describe("제작 표지 준비 경로 권한", () => {
  it("인증되지 않은 호출은 프로젝트 조회나 이미지 준비 없이 거부한다", async () => {
    const { controller, getProject } = setup();
    await expect(controller.prepare({ projectId: "project-1" }, file())).rejects.toThrow(ForbiddenException);
    expect(getProject).not.toHaveBeenCalled();
  });
  it("보기 권한만 있으면 준비를 거부한다", async () => {
    const { controller } = setup(false);
    await expect(controller.prepare({ projectId: "project-1" }, file(), "viewer-1")).rejects.toThrow(ForbiddenException);
  });
  it("프로젝트 편집자의 파일은 준비하되 정본 표지·리비전을 바꾸지 않는다", async () => {
    const { controller, getProject, aggregate } = setup();
    const before = JSON.stringify(aggregate);
    const result = await controller.prepare({ projectId: "project-1" }, file(), "editor-1");
    expect(getProject).toHaveBeenCalledWith("editor-1", "project-1");
    expect(result).toMatchObject({ width: 2, height: 2, mimeType: "image/png" });
    expect(JSON.stringify(aggregate)).toBe(before);
  });
  it("실제 프로젝트 권한 조회 오류를 성공으로 삼키지 않는다", async () => {
    const { controller, getProject } = setup();
    getProject.mockRejectedValue(new ForbiddenException("권한이 철회됐어요."));
    await expect(controller.prepare({ projectId: "project-1" }, file(), "editor-1")).rejects.toThrow("권한이 철회");
  });
});

describe("실제 multipart 표지 준비 HTTP 경계", () => {
  let app: INestApplication | undefined;
  let baseUrl = "";
  beforeAll(async () => {
    const { getProject } = setup();
    class FixtureModule {}
    Module({
      controllers: [ProductionProjectCoverController],
      providers: [{ provide: ProductionCollaborationService, useValue: { getProject } }],
    })(FixtureModule);
    app = await NestFactory.create(FixtureModule, { logger: false });
    await app.listen(0, "127.0.0.1");
    baseUrl = await app.getUrl();
  });
  afterAll(async () => { await app?.close(); });

  function request(bytes: Buffer, mimeType = "image/png", authenticated = true) {
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), "cover.png");
    return fetch(`${baseUrl}/production/projects/project-1/cover/prepare`, {
      method: "POST", body: form, headers: authenticated ? { "x-user-id": "editor-1" } : {},
    });
  }

  it("실제 FileInterceptor를 통과한 단일 PNG는 200과 준비 이미지를 반환한다", async () => {
    const response = await request(file().buffer);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ width: 2, height: 2, mimeType: "image/png" });
  });
  it("5MiB 경계 파일은 허용하고 1바이트 초과 파일은 413으로 거부한다", async () => {
    const png = file().buffer;
    const payload = Buffer.alloc(PRODUCTION_PROJECT_COVER_MAX_BYTES - png.length - 12, 65);
    payload[0] = 110; payload[1] = 0;
    const chunk = Buffer.alloc(payload.length + 12);
    chunk.writeUInt32BE(payload.length, 0); chunk.write("tEXt", 4, "ascii");
    payload.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    const exact = Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]);
    expect(exact.byteLength).toBe(PRODUCTION_PROJECT_COVER_MAX_BYTES);
    expect((await request(exact)).status).toBe(200);
    expect((await request(Buffer.alloc(PRODUCTION_PROJECT_COVER_MAX_BYTES + 1))).status).toBe(413);
  });
  it("인증 없음과 미지원 MIME는 HTTP 경계에서도 실패한다", async () => {
    expect((await request(file().buffer, "image/png", false)).status).toBe(403);
    expect((await request(file().buffer, "image/webp")).status).toBe(415);
  });
});
