import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

function moduleImports(relativePath: string): { source: string; specifiers: string[] } {
  const fileUrl = new URL(relativePath, import.meta.url);
  const source = readFileSync(fileUrl, "utf8");
  const file = ts.createSourceFile(
    fileUrl.pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const specifiers: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return { source, specifiers };
}

describe("studio live socket wire ownership boundary", () => {
  it("keeps wire validation pure and independent from Socket.IO and browser runtime APIs", () => {
    const wire = moduleImports("./studio-live-socket-wire.ts");

    expect(wire.specifiers).toEqual([
      "./studio-crdt-reader-capability",
      "./studio-live-bg3d-reader-capability",
      "./studio-crdt-binary-wire",
      "./studio-live-collaboration-protocol",
      "@toonstudio/contracts/studio-live-lock-resource",
    ]);
    expect(wire.source).not.toMatch(/socket\.io-client|studio-live-socket-endpoint|runtime-api-base/);
    expect(wire.source).not.toMatch(
      /\b(?:globalThis|window|document|navigator|localStorage|sessionStorage|WebSocket|EventSource)\b/
    );
    expect(wire.source).not.toMatch(/\b(?:setTimeout|clearTimeout|setInterval|clearInterval)\b/);
  });

  it("keeps connection lifecycle in transport and wire parsers out of that module", () => {
    const transport = moduleImports("./studio-live-socket-transport.ts");
    const outbound = moduleImports("./studio-live-socket-transport-outbound.ts");
    const lifecycle = moduleImports("./studio-live-socket-transport-lifecycle.ts");
    const family = [
      transport,
      moduleImports("./studio-live-socket-transport-host.ts"),
      outbound,
      lifecycle,
      moduleImports("./studio-live-socket-transport-presence.ts"),
      moduleImports("./studio-live-socket-transport-voice.ts"),
      moduleImports("./studio-live-socket-transport-lock-apply.ts"),
      moduleImports("./studio-live-socket-transport-lock-pending.ts"),
      moduleImports("./studio-live-socket-transport-crdt.ts"),
    ];

    // The native `/studio-live` JSON/TSLV WebSocket client lives in `studio-live-native-socket.ts`
    // and the transport reaches it only through `studio-live-socket-connection-factory.ts` without
    // pulling `socket.io-client` or legacy `/socket.io` / `EIO=4` paths into the runtime graph.
    const connectionFactory = moduleImports(
      "./studio-live-socket-connection-factory.ts",
    );
    const nativeSocket = moduleImports("./studio-live-native-socket.ts");

    expect(connectionFactory.specifiers).not.toContain("socket.io-client");
    expect(connectionFactory.specifiers).toContain("./studio-live-native-socket");
    expect(connectionFactory.source).not.toMatch(/\/socket\.io|EIO=4/);
    expect(nativeSocket.specifiers).not.toContain("socket.io-client");
    expect(nativeSocket.source).not.toMatch(/\/socket\.io|EIO=4/);
    expect(transport.specifiers).toContain("./studio-live-socket-connection-factory");
    for (const mod of family) {
      expect(mod.specifiers).not.toContain("socket.io-client");
    }
    expect(family.some((mod) => mod.specifiers.includes("./studio-live-socket-wire"))).toBe(
      true,
    );
    for (const parser of [
      "parseParticipant",
      "parseLock",
      "parseVoiceMember",
      "parseFailure",
      "parseJoinAck",
      "publicParticipant",
    ]) {
      for (const mod of family) {
        expect(mod.source).not.toMatch(new RegExp(`function\\s+${parser}\\b`));
      }
      expect(family.some((mod) => mod.source.includes(parser))).toBe(true);
    }
    expect(lifecycle.source).toContain("export function beginJoin(");
    expect(lifecycle.source).toContain("export function reconcilePendingPresence(");
    expect(outbound.source).toContain("export function publishCrdtUpdate(");
  });
});
