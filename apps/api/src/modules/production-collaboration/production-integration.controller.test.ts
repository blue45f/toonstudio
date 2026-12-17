// @vitest-environment node
import "reflect-metadata";
import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PRODUCTION_DOCUMENSO_ENVELOPE_UPLOAD_LIMITS,
  PRODUCTION_DOCUMENSO_METADATA_MAX_CHARS,
  ProductionIntegrationController,
} from "./production-integration.controller";
import { ProductionIntegrationService } from "./production-integration.service";

vi.mock("./production-integration.service", () => ({
  ProductionIntegrationService: class {},
}));

const createDocumensoEnvelope = vi.fn(async () => ({ envelopeId: "envelope-1" }));

const metadata = {
  mutationId: "123e4567-e89b-42d3-a456-426614174000",
  title: "계약서",
  recipients: [{ email: "signer@example.com", name: "서명자", role: "SIGNER" }],
};

describe("Documenso envelope multipart limits", () => {
  it("allows exactly one bounded PDF file and one metadata field", () => {
    expect(PRODUCTION_DOCUMENSO_ENVELOPE_UPLOAD_LIMITS).toEqual({
      fileSize: 20 * 1_024 * 1_024,
      files: 1,
      fields: 1,
      fieldSize: PRODUCTION_DOCUMENSO_METADATA_MAX_CHARS,
      fieldNameSize: 64,
      parts: 3,
    });
    expect(PRODUCTION_DOCUMENSO_METADATA_MAX_CHARS).toBe(50_000);
  });
});

describe("Documenso envelope 실제 multipart HTTP 경계", () => {
  let app: INestApplication | undefined;
  let baseUrl = "";

  beforeAll(async () => {
    class FixtureModule {}
    Module({
      controllers: [ProductionIntegrationController],
      providers: [
        {
          provide: ProductionIntegrationService,
          useValue: { createDocumensoEnvelope },
        },
      ],
    })(FixtureModule);
    app = await NestFactory.create(FixtureModule, { logger: false });
    await app.listen(0, "127.0.0.1");
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    createDocumensoEnvelope.mockClear();
  });

  function request(form: FormData) {
    return fetch(
      `${baseUrl}/production/projects/project-1/integrations/documenso/envelopes`,
      { method: "POST", body: form, headers: { "x-user-id": "owner-1" } },
    );
  }

  function form(metadataText: string) {
    const body = new FormData();
    body.set("metadata", metadataText);
    body.set(
      "file",
      new Blob(["%PDF-1.7"], { type: "application/pdf" }),
      "contract.pdf",
    );
    return body;
  }

  it("metadata 한 필드와 파일 한 개는 서비스까지 전달한다", async () => {
    const response = await request(form(JSON.stringify(metadata)));
    expect(response.status).toBe(201);
    expect(createDocumensoEnvelope).toHaveBeenCalledWith(
      "owner-1",
      "project-1",
      {
        ...metadata,
        distribute: false,
        recipients: [{ ...metadata.recipients[0], fields: [] }],
      },
      expect.objectContaining({
        originalname: "contract.pdf",
        mimetype: "application/pdf",
      }),
    );
  });

  it("metadata 상한과 같은 길이는 허용한다", async () => {
    // fieldSize는 바이트 한도이므로 경계값은 ASCII metadata로 맞춘다.
    const text = JSON.stringify({
      ...metadata,
      title: "contract",
      recipients: [{ ...metadata.recipients[0], name: "signer" }],
    });
    const padded = text + " ".repeat(PRODUCTION_DOCUMENSO_METADATA_MAX_CHARS - text.length);
    expect(padded).toHaveLength(PRODUCTION_DOCUMENSO_METADATA_MAX_CHARS);
    expect((await request(form(padded))).status).toBe(201);
    expect(createDocumensoEnvelope).toHaveBeenCalledTimes(1);
  });

  it("추가 multipart 필드는 서비스 호출 전에 거부한다", async () => {
    const body = form(JSON.stringify(metadata));
    body.set("extra", "value");
    expect((await request(body)).status).toBe(400);
    expect(createDocumensoEnvelope).not.toHaveBeenCalled();
  });

  it("metadata 상한을 넘는 필드는 서비스 호출 전에 거부한다", async () => {
    const text = JSON.stringify({
      ...metadata,
      title: "contract",
      recipients: [{ ...metadata.recipients[0], name: "signer" }],
    });
    const oversized =
      text + " ".repeat(PRODUCTION_DOCUMENSO_METADATA_MAX_CHARS - text.length + 1);
    expect((await request(form(oversized))).status).toBe(400);
    expect(createDocumensoEnvelope).not.toHaveBeenCalled();
  });
});
