import { createServer, request as httpRequest, type Server } from "node:http";
import express from "express";
import { describe, expect, it, vi } from "vitest";
import { CUSTOM_VOICE_CONSENT_POLICY } from "@toonstudio/contracts/custom-voice";
import { CustomVoiceController } from "./custom-voice.controller";
import { CustomVoiceService } from "./custom-voice.service";
import type { CustomVoiceProvider } from "./custom-voice-provider";
import type { CustomVoiceRecord, CustomVoiceRepository } from "./custom-voice.repository";

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function wave(): Buffer {
  const bytes = Buffer.alloc(44 + 48_000); bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(24_000, 24); bytes.writeUInt32LE(48_000, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(48_000, 40); return bytes;
}
function input() {
  return { expectedOwnerId: "http-owner", audioBase64: wave().toString("base64"),
    consent: { ownOrAuthorizedSource: true, allowVoiceConversion: true, allowProviderProcessing: true } };
}
function repository(): CustomVoiceRepository {
  const now = "2026-12-10T00:00:00.000Z";
  const voice: CustomVoiceRecord = { id: "bf5800ad-d15b-4dc1-b17a-cccd74931321", ownerId: "http-owner", name: "registered voice", provider: "elevenlabs", providerVoiceId: "registered-provider-voice",
    state: "ready", consentPolicy: CUSTOM_VOICE_CONSENT_POLICY, consentAtIso: now, revokedAtIso: null, createdAtIso: now, updatedAtIso: now, requestHash: "a".repeat(64), sampleHash: "b".repeat(64) };
  const unused = async (): Promise<never> => { throw Error("unexpected repository mutation"); };
  return { list: async () => [voice], get: async (owner, id) => owner === voice.ownerId && id === voice.id ? voice : null,
    byKey: async () => null, claim: unused, attach: unused, ambiguous: unused, revoke: unused, deleted: unused };
}
async function start(convert: NonNullable<CustomVoiceProvider["convert"]>) {
  const unused = async (): Promise<never> => { throw Error("unexpected provider method"); };
  const provider: CustomVoiceProvider = { configured: () => true, create: unused, find: unused, remove: unused, synthesize: unused, convert };
  const service = new CustomVoiceService(repository(), provider, { execute: (operation) => operation.run() });
  const controller = new CustomVoiceController(service);
  const bodyRead = deferred<{ complete: boolean; aborted: boolean }>(); const finished = deferred<void>();
  const app = express(); app.use(express.json({ limit: "16mb" }));
  app.post("/convert", async (req, res) => {
    bodyRead.resolve({ complete: req.complete, aborted: req.aborted });
    try {
      const result = await controller.convert("http-owner", "bf5800ad-d15b-4dc1-b17a-cccd74931321", "http-conversion-key", req.body, req, res);
      if (!res.destroyed) res.json(result);
    } catch {
      if (!res.destroyed) res.status(503).json({ error: "conversion-stopped" });
    } finally { finished.resolve(undefined); }
  });
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); }); });
  const address = server.address(); if (!address || typeof address === "string") throw Error("HTTP address missing");
  return { server, port: address.port, bodyRead, finished };
}
async function close(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
async function within<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(Error("HTTP lifecycle did not settle")), 2_000); })]);
  } finally { if (timer) clearTimeout(timer); }
}

describe("변환 요청의 실제 HTTP 연결 종료", () => {
  it("WAV 본문 업로드가 끝난 뒤 클라이언트가 연결을 닫아도 공급자 신호를 중단한다", async () => {
    const started = deferred<AbortSignal>(); const stopped = deferred<void>();
    const convert = vi.fn<NonNullable<CustomVoiceProvider["convert"]>>(async (_voice, bytes, signal) => {
      expect(bytes).toEqual(wave()); if (!signal) throw Error("provider signal missing"); started.resolve(signal);
      return new Promise<Uint8Array>((_resolve, reject) => {
        const abort = () => { stopped.resolve(undefined); reject(signal.reason); };
        if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
      });
    });
    const h = await start(convert); const body = JSON.stringify(input());
    const request = httpRequest({ host: "127.0.0.1", port: h.port, path: "/convert", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } });
    request.on("error", () => undefined);
    try {
      request.end(body);
      const signal = await within(started.promise);
      expect(await h.bodyRead.promise).toEqual({ complete: true, aborted: false }); expect(signal.aborted).toBe(false);
      request.destroy(); await within(stopped.promise); await within(h.finished.promise);
      expect(signal.aborted).toBe(true); expect(convert).toHaveBeenCalledTimes(1);
    } finally { request.destroy(); await close(h.server); }
  });

  it("정상 WAV 응답이 끝난 연결 종료는 공급자 취소로 오인하지 않는다", async () => {
    const started = deferred<AbortSignal>();
    const convert = vi.fn<NonNullable<CustomVoiceProvider["convert"]>>(async (_voice, _bytes, signal) => {
      if (!signal) throw Error("provider signal missing"); started.resolve(signal); return wave();
    });
    const h = await start(convert); const body = JSON.stringify(input());
    try {
      const response = await within(new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
        const request = httpRequest({ host: "127.0.0.1", port: h.port, path: "/convert", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } }, (res) => {
          const chunks: Buffer[] = []; res.on("data", (chunk: Buffer) => chunks.push(chunk)); res.on("error", reject);
          res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
        }); request.on("error", reject); request.end(body);
      }));
      expect(response.status).toBe(200); expect(JSON.parse(response.body)).toMatchObject({ sampleRate: 24000, mimeType: "audio/wav" });
      expect((await started.promise).aborted).toBe(false); expect(convert).toHaveBeenCalledTimes(1);
    } finally { await close(h.server); }
  });
});
