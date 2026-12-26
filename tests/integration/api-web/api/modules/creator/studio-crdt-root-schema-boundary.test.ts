import { existsSync, readFileSync } from "node:fs";

import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY } from "@toonstudio/contracts/studio-crdt-lettering";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema as directRootValidator } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { StudioCrdtInvalidPayloadError, StudioCrdtStorageCorruptionError } from "../../../../../../apps/api/src/modules/creator/studio-crdt-service-contracts";
import { hasValidStudioCrdtRootSchema as compatibilityRootValidator, StudioCrdtInvalidPayloadError as compatibilityPayloadError, StudioCrdtStorageCorruptionError as compatibilityStorageError } from "../../../../../../apps/api/src/modules/creator/studio-crdt.service";
import { applyCrdtUpdate } from "../../../../../../apps/api/src/modules/creator/studio-live-gateway-handlers-crdt";
import { performJoin } from "../../../../../../apps/api/src/modules/creator/studio-live-gateway-join";
import { applyStudioCrdtBg3dReaderUpdate, studioCrdtBg3dReaderMetadata } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-bg3d-reader-fence";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { studioCrdtElementToSceneElement, studioPageToCrdtPage, studioSceneElementToCrdtElement } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { encodeStudioCrdtUpdate, STUDIO_CRDT_PROTOCOL_VERSION } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-protocol";
import { STUDIO_CRDT_READER_CAPABILITIES } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-reader-capability";
import { validateStudioCrdtSceneElementPayload } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-schema";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../../../../../../apps/web/src/domains/creator/project/project-file";
import { parseStudioAutosave, serializeStudioAutosave } from "../../../../../../apps/web/src/domains/creator/studio-autosave";

import { MemoryStudioCrdtRepository, service, services } from "./studio-crdt.service.test-support";

import type { StudioLiveGatewayHost } from "../../../../../../apps/api/src/modules/creator/studio-live-gateway-host";
import type { StudioLiveSocket } from "../../../../../../apps/api/src/modules/creator/studio-live.protocol";
import type { TextEl } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

function moduleImports(fileName: string) {
  const fileUrl = new URL(fileName, import.meta.url);
  const source = readFileSync(fileUrl, "utf8");
  const file = ts.createSourceFile(
    fileUrl.pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const valueImports: string[] = [];
  const dynamicImports: string[] = [];
  const valueExports: string[] = [];

  function visit(node: ts.Node) {
    if (
      ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier
      && ts.isStringLiteral(node.moduleSpecifier)
    ) valueExports.push(node.moduleSpecifier.text);
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !node.importClause?.isTypeOnly
    ) {
      valueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(file);
  return { dynamicImports, source, valueImports, valueExports };
}

describe("Studio CRDT root schema ownership boundary", () => {
  it("preserves the service's public validator export", () => {
    expect(compatibilityRootValidator).toBe(directRootValidator);
    expect(compatibilityPayloadError).toBe(StudioCrdtInvalidPayloadError);
    expect(compatibilityStorageError).toBe(StudioCrdtStorageCorruptionError);
  });

  it("keeps validation pure and one-way from the service", () => {
    const schema = moduleImports("../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema.ts");
    const service = moduleImports("../../../../../../apps/api/src/modules/creator/studio-crdt.service.ts");

    expect(service.valueImports).toContain("./studio-crdt-root-schema");
    expect(schema.valueImports).toEqual([
      "@toonstudio/contracts/studio-authoring-geometry",
      "yjs",
      "@toonstudio/contracts/studio-crdt-raster-document-contract",
      "@toonstudio/contracts/studio-work-asset-contract",
      "./studio-crdt-bg3d-shape",
      "./studio-crdt-identifiers",
      "./studio-crdt-psd-metadata",
      "./studio-crdt-root-schema-page-metadata",
      "./studio-crdt-root-schema-primitives",
      "./studio-crdt-root-schema-scene-work-asset",
      "./studio-crdt-root-schema-shared-3d-roots",
      "./studio-crdt-stroke-root-validator",
    ]);
    expect(schema.valueImports).not.toContain("./studio-crdt.service");
    expect(schema.valueImports).not.toContain("./studio-crdt.repository");
    expect(schema.valueImports.some((specifier) => specifier.includes("web/src"))).toBe(false);
    expect(schema.dynamicImports).toEqual([]);
    expect(schema.source).not.toMatch(/@Injectable|@Inject\(|\bLogger\b|\bOnModuleDestroy\b/u);
  });

  it("순수 validator의 간접 import·재export에도 Nest·DB·서비스가 들어오지 않는다", () => {
    const pending = [new URL("../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema.ts", import.meta.url)];
    const visited = new Set<string>();
    while (pending.length) {
      const url = pending.pop()!;
      if (visited.has(url.href)) continue;
      visited.add(url.href);
      const parsed = moduleImports(url.href);
      expect(parsed.dynamicImports, url.pathname).toEqual([]);
      expect(parsed.source, url.pathname).not.toMatch(/@Injectable|@Inject\(|\bLogger\b|\bOnModuleDestroy\b/u);
      for (const specifier of [...parsed.valueImports, ...parsed.valueExports]) {
        expect(specifier, url.pathname).not.toMatch(/@nestjs|(?:^|\/)(?:pg|postgres|drizzle-orm)(?:\/|$)|(?:service|repository)$|(?:^|\/)database(?:\/|$)|web\/src/u);
        if (specifier.startsWith(".") || specifier.startsWith("@toonstudio/contracts/")) {
          const dependency = specifier.startsWith(".") ? new URL(specifier, url)
            : new URL(`../../../../../../packages/contracts/src/${specifier.slice("@toonstudio/contracts/".length)}`, import.meta.url);
          const suffix = /\.[cm]?[jt]s$/u.test(dependency.pathname) ? "" : ".ts";
          const file = new URL(dependency.href.replace(/\.js$/u, ".ts") + suffix);
          expect(existsSync(file), `${url.pathname} → ${specifier}`).toBe(true);
          pending.push(file);
        } else expect(specifier, url.pathname).toMatch(/^(?:yjs|zod(?:\/.*)?|node:crypto)$/u);
      }
    }
    expect([...visited].some((url) => url.endsWith("/studio-crdt-bg3d-shape.ts"))).toBe(true);
    expect([...visited].some((url) => url.endsWith("/studio-crdt-r8-reference-snapshot.ts"))).toBe(true);
    for (const subSchema of [
      "/studio-crdt-root-schema-primitives.ts",
      "/studio-crdt-root-schema-page-metadata.ts",
      "/studio-crdt-root-schema-scene-work-asset.ts",
      "/studio-crdt-root-schema-shared-3d-entry.ts",
      "/studio-crdt-root-schema-shared-3d-roots.ts",
      "/studio-crdt-root-schema-stroke-paint.ts",
      "/studio-crdt-stroke-root-validator.ts",
    ]) {
      expect([...visited].some((url) => url.endsWith(subSchema)), subSchema).toBe(true);
    }
  });

  it("leaves hydration, queues, compaction, and errors in the service owner", () => {
    const schema = moduleImports("../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema.ts").source;
    const service = moduleImports("../../../../../../apps/api/src/modules/creator/studio-crdt.service.ts").source;

    for (const declaration of [
      "function validateSceneElementRoot",
      "function validatePageRoot",
      "function validateLayerGroupRoot",
      "function validateStrokeRoot",
      "function validateStudioCrdtDeletionRoots",
      "function snapshotStudioWorkAssetReferences",
    ]) {
      expect(schema).toContain(declaration);
      expect(service).not.toContain(declaration);
    }

    const r8 = moduleImports("../../../../../../apps/api/src/modules/creator/studio-crdt-r8-reference-snapshot.ts");
    expect(schema).toContain('export { snapshotStudioCrdtR8GrainReferences, type StudioCrdtR8GrainReferenceSnapshot } from "./studio-crdt-r8-reference-snapshot"');
    expect(r8.source).toContain("export function snapshotStudioCrdtR8GrainReferences");
    expect(service).not.toContain("function snapshotStudioCrdtR8GrainReferences");
    expect(r8.valueImports).toEqual(["yjs", "@toonstudio/contracts/studio-brush-r8-grain-asset-contract", "./studio-crdt-identifiers"]);
    expect(r8.dynamicImports).toEqual([]);

    for (const serviceResponsibility of [
      "class StudioCrdtService",
      "private async catchUpDocument",
      "private async maybeCompact",
      "private withWorkLock",
    ]) {
      expect(service).toContain(serviceResponsibility);
      expect(schema).not.toContain(serviceResponsibility);
    }
    const contracts = moduleImports("../../../../../../apps/api/src/modules/creator/studio-crdt-service-contracts.ts");
    expect(service).toContain('from "./studio-crdt-service-contracts"');
    for (const name of ["StudioCrdtInvalidPayloadError", "StudioCrdtStorageCorruptionError"]) {
      expect(contracts.source).toContain(`class ${name}`);
      expect(service).toContain(`throw new ${name}`);
      expect(service).not.toContain(`class ${name}`);
      expect(schema).not.toContain(`class ${name}`);
    }
    expect(contracts.valueImports.some((specifier) => specifier.includes("web/src"))).toBe(false);
    expect(contracts.dynamicImports).toEqual([]);
    expect(service).toContain('} from "./studio-crdt-service-contracts";');
    for (const name of [
      "StudioCrdtBackpressureError",
      "StudioCrdtDocumentTooLargeError",
      "StudioCrdtInvalidPayloadError",
      "StudioCrdtStorageCorruptionError",
      "StudioCrdtUpdateIdConflictError",
    ]) {
      expect(service).toContain(`  ${name},`);
    }
    expect(service).not.toContain('export * from "./studio-crdt-service-contracts"');
  });
});

describe("텍스트 조판과 기준선의 기기·협업 저장 경계", () => {
  const legacy = { id: "caption", type: "text", text: "우리의 이야기", x: 20, y: 30, width: 240, fontSize: 24, fill: "#112233", rotation: 0 } satisfies TextEl;
  const styled = { ...legacy, flowShapeId: "target", flowEllipseHeight: 180, flowInsideTriangle: true,
    flowInsideCircle: false, wrapInBox: false, baselineShift: -12, dominantBaseline: "ideographic", alignmentBaseline: "central" } satisfies TextEl;
  const page = { id: "page-a", bg: "#ffffff", bgGrad: null, canvasH: 320, elements: [] };
  const project = { version: 2 as const, title: "글자 원고", pagesList: [page] };

  it.each([["기존", legacy], ["조판 속성이 있는", styled]] as const)(
    "%s 원고는 기기 파일과 자동 저장에서 버전과 글자 속성을 그대로 읽는다",
    (_label, element) => {
      const source = { ...project, pagesList: [{ ...page, elements: [element] }] };
      const saved = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(source)));
      const autosave = parseStudioAutosave(serializeStudioAutosave({ ...source, savedAt: "2026-12-11T00:00:00.000Z" }));
      for (const reopened of [saved, autosave]) {
        expect(reopened?.version).toBe(2);
        expect(reopened?.pagesList[0]?.elements).toEqual([element]);
      }
    },
  );

  it("API 저장과 다시 읽기에서 기존 reader를 보호하고 명시적 false와 연결 해제를 보존한다", async () => {
    const local = new StudioCrdtDocument(), remote = new StudioCrdtDocument();
    const hydrated = new Y.Doc();
    const repository = new MemoryStudioCrdtRepository();
    const api = service(repository);
    const workId = "work-text-layout";
    const write = (readerCapabilities?: readonly string[]) => api.applyUpdateBytes({
      workId, updateId: crypto.randomUUID(), actorUserId: "editor",
      data: local.encodeStateAsUpdate(), readerCapabilities,
    });
    const read = () => {
      const record = remote.getSceneElement(legacy.id);
      if (!record) throw new Error("동기화한 글자 요소가 없어요.");
      return studioCrdtElementToSceneElement(record);
    };
    try {
      local.addPage(studioPageToCrdtPage(page));
      local.addSceneElement(studioSceneElementToCrdtElement(page.id, legacy));
      await write();
      const oldSync = await api.syncBytes(workId);
      expect(oldSync.requiredReaderCapabilities).toBeUndefined();
      remote.applyUpdate(oldSync.update);
      expect(read()).toEqual(legacy);

      const { id: _id, type: _type, ...props } = styled;
      local.patchSceneElement(legacy.id, { set: props });
      const readers = { requiredReaderCapabilities: [STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY] };
      const oldReaders = STUDIO_CRDT_READER_CAPABILITIES.filter((reader) => reader !== STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY);
      expect(studioCrdtBg3dReaderMetadata(local)).toMatchObject(readers);
      await expect(write(oldReaders)).rejects.toMatchObject(readers);
      await write(STUDIO_CRDT_READER_CAPABILITIES);
      await expect(api.syncBytes(workId, null, oldReaders)).rejects.toMatchObject(readers);

      const participant = { userId: "editor", status: "active", capabilities: { view: true, edit: true } };
      const join = vi.fn(), to = vi.fn(), disconnectInvalidJoinSession = vi.fn();
      const client = { id: "old-reader", data: { studioReaderCapabilities: oldReaders }, join, to, emit: vi.fn() } as unknown as StudioLiveSocket;
      const host = {
        studioCrdtService: api, disconnectInvalidJoinSession, currentJoinedCrdtParticipant: () => participant,
        isCurrentJoinTransition: () => true, isSocketPrincipalCurrent: () => true, hasUserConnectionCapacity: () => true,
        socketAuthentication: { revalidate: async () => true, principal: () => participant },
        creatorService: { getWorkTeam: async () => ({ workId, viewer: participant }) },
        crdtQuotaLimiter: { consumeUpdate: () => true }, runWithAuthorizedParticipant: async () => ({ value: participant }),
        logger: { warn: vi.fn(), error: vi.fn() },
      } as unknown as StudioLiveGatewayHost;
      const upgrade = { ok: false, code: "reader_upgrade_required", ...readers };
      await expect(performJoin.call(host, client, { workId, clientInstanceId: "old-reader", readerCapabilities: oldReaders }, 1)).resolves.toMatchObject(upgrade);
      expect(join).not.toHaveBeenCalled();
      expect(disconnectInvalidJoinSession).toHaveBeenCalledWith(client);
      await expect(applyCrdtUpdate.call(host, client, { workId, protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
        updateId: crypto.randomUUID(), clientSequence: 1, update: encodeStudioCrdtUpdate(local.encodeStateAsUpdate()) })).resolves.toMatchObject(upgrade);
      expect(to).not.toHaveBeenCalled();
      expect(repository.receipts.size).toBe(2);

      // 같은 저장소를 읽는 새 서버에서 복구한 응답을 웹 reader 경계로 받는다.
      const restarted = service(repository);
      const sync = await restarted.syncBytes(workId, null, STUDIO_CRDT_READER_CAPABILITIES);
      expect(sync).toMatchObject(readers);
      const application = { isActive: () => true, apply: () => remote.applyUpdate(sync.update) };
      expect(() => applyStudioCrdtBg3dReaderUpdate(remote, sync.update, {}, workId, true, application)).toThrow();
      expect(read()).toEqual(legacy);
      await applyStudioCrdtBg3dReaderUpdate(remote, sync.update, sync, workId, true, application);
      expect(read()).toEqual(styled);

      local.patchSceneElement(legacy.id, {
        set: { flowInsideTriangle: false, wrapInBox: false, baselineShift: 0 },
        unset: ["flowShapeId", "flowEllipseHeight", "dominantBaseline", "alignmentBaseline"],
      });
      await write(STUDIO_CRDT_READER_CAPABILITIES);
      const cleared = await restarted.syncBytes(workId, remote.encodeStateVector(), STUDIO_CRDT_READER_CAPABILITIES);
      await applyStudioCrdtBg3dReaderUpdate(remote, cleared.update, cleared, workId, true, {
        isActive: () => true, apply: () => remote.applyUpdate(cleared.update),
      });
      Y.applyUpdate(hydrated, sync.update);
      Y.applyUpdate(hydrated, cleared.update);
      const expected = { ...legacy, flowInsideCircle: false, flowInsideTriangle: false, wrapInBox: false, baselineShift: 0 };
      expect(read()).toEqual(expected);
      expect(materializeStudioAuthoringFromCrdt({ baseline: project, doc: hydrated })).toEqual(expect.objectContaining({
        pagesList: [expect.objectContaining({ elements: [expected] })],
      }));
    } finally {
      hydrated.destroy();
      remote.destroy();
      local.destroy();
      await Promise.all(services.splice(0).map((instance) => instance.onModuleDestroy()));
    }
  });

  it.each([
    ["flowShapeId", "a".repeat(161)], ["wrapInBox", "false"], ["flowInsideCircle", null],
    ["flowInsideTriangle", 1], ["flowEllipseHeight", "180"], ["baselineShift", 10_000_001],
    ["dominantBaseline", "auto"], ["alignmentBaseline", "ideographic"],
  ])("잘못된 %s 값은 웹과 API가 거절하며, 유효한 덮어쓰기로 숨길 수 없다", (key, value) => {
    const local = new StudioCrdtDocument(), server = new Y.Doc();
    try {
      local.addPage(studioPageToCrdtPage(page));
      const input = studioSceneElementToCrdtElement(page.id, styled);
      local.addSceneElement(input);
      expect(() => validateStudioCrdtSceneElementPayload({ ...input.payload, props: { ...input.payload.props, [key]: value } })).toThrow();
      Y.applyUpdate(server, local.encodeStateAsUpdate());
      expect(directRootValidator(server)).toBe(true);
      const record = server.getMap(`scene-element:${legacy.id}`);
      record.set(`prop:${key}`, Reflect.get(styled, key));
      record.set(`base:${key}`, value);
      expect(directRootValidator(server)).toBe(false);
    } finally {
      server.destroy();
      local.destroy();
    }
  });
});
