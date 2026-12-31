import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const harness = readFileSync(
  resolve(root, "scripts/verify-studio-companion.mts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(resolve(root, "package.json"), "utf8"),
) as { scripts?: Record<string, string> };

describe("Studio companion browser harness boundary", () => {
  it("keeps a runnable package entry for the production-preview gate", () => {
    expect(packageJson.scripts?.["verify:studio-companion"]).toBe(
      "tsx scripts/verify-studio-companion.mts",
    );
  });

  it("uses real top-level pages and popup transport instead of an in-process channel fake", () => {
    expect(harness).toContain("context.newPage()");
    expect(harness.split('waitForEvent("popup"')).toHaveLength(3);
    expect(harness).toContain('data-testid="studio-tools-companion-root"');
    expect(harness).toContain("verifyToolRoundTrip");
    expect(harness).toContain("navigatorReconnected");
    expect(harness).toContain("workspaceReconnected");
    expect(harness).not.toContain("class FakeBroadcastChannel");
    expect(harness).not.toContain("class SharedBroadcastChannel");
  });

  it("observes popup boot before awaiting layout and verifies both transport directions", () => {
    const workspacePopup = harness.indexOf(
      "async function openWorkspaceCompanion(",
    );
    const navigatorPopup = harness.indexOf(
      "async function openNavigatorCompanion(",
    );
    const roundTrip = harness.indexOf("async function verifyToolRoundTrip(");

    expect(workspacePopup).toBeGreaterThanOrEqual(0);
    expect(navigatorPopup).toBeGreaterThan(workspacePopup);
    expect(roundTrip).toBeGreaterThan(navigatorPopup);
    expect(
      harness.indexOf("observePopup(popup);", workspacePopup),
    ).toBeLessThan(
      harness.indexOf("popup.setViewportSize", workspacePopup),
    );
    expect(
      harness.indexOf("observePopup(popup);", navigatorPopup),
    ).toBeLessThan(
      harness.indexOf("popup.setViewportSize", navigatorPopup),
    );

    const roundTripSource = harness.slice(roundTrip, harness.indexOf(
      "async function installStudioPreferences(",
      roundTrip,
    ));
    expect(roundTripSource).toContain(
      'palette.getByRole("button", { name: "지우개", exact: true }).click()',
    );
    expect(roundTripSource).toContain('[data-studio-rail-tool-id="pen"]');
    expect(roundTripSource).toContain('[data-studio-rail-tool-id="eraser"][aria-pressed="true"]');
    expect(harness).toContain('openStudioMainMenu(page, "window")');
    expect(harness).toContain('url.pathname === `/studio/companion/${surface}`');
    expect(roundTripSource).toContain(
      "palette.locator('button[aria-pressed=\"true\"]', { hasText: /^펜$/u })",
    );
  });

  it("fails on unexpected page, console, or server errors", () => {
    expect(harness).toContain('page.on("console"');
    expect(harness).toContain('page.on("pageerror"');
    expect(harness).toContain('page.on("response"');
    expect(harness).toContain('page.on("requestfailed"');
    expect(harness).toContain("diagnosticsAreClean");
    expect(harness).toContain('parsed.protocol === "http:"');
    expect(harness).toContain('parsed.hostname === "127.0.0.1"');
    expect(harness).toContain("parsed.port.length > 0");
    expect(harness).toContain("source.origin === preview.origin");
    expect(harness).toContain('source.search === ""');
    expect(harness).toContain('source.hash === ""');
    expect(harness).toContain(
      "'ws://127.0.0.1:${preview.port}/socket.io/?EIO=4&transport=websocket' failed: ",
    );
    expect(harness).toContain(
      "isExpectedStaticPreviewSocketIoHandshakeClose(text, previewBaseUrl)",
    );
    expect(harness).not.toContain(
      "text.includes(\"WebSocket connection to 'ws://127.0.0.1:\")",
    );
    expect(harness).not.toContain(
      '"/api/v1/apps/toonstudio/visits/ping"',
    );
  });

  it("정본 popup 경로와 이전 링크를 같은 surface로 확인하고 충돌한 view는 거부한다", async () => {
    const file = ts.createSourceFile("companion.mts", harness, ts.ScriptTarget.Latest, true);
    const declaration = file.statements.find((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === "waitForCompanionConnection");
    if (!declaration) throw new Error("실제 popup 연결 대기 함수가 없습니다.");
    type Surface = "workspace" | "navigator";
    const settled = { waitFor: async () => undefined };
    type PageProbe = {
      waitForURL(predicate: (url: URL) => boolean): Promise<void>;
      locator(): typeof settled;
      getByRole(): { filter(): typeof settled };
    };
    const waitForConnection = runInNewContext(ts.transpile(declaration.getText(file), { target: ts.ScriptTarget.ES2022 })
      + "\nwaitForCompanionConnection", { URL }) as (page: PageProbe, surface: Surface) => Promise<void>;
    for (const surface of ["workspace", "navigator"] as const) {
      const other = surface === "workspace" ? "navigator" : "workspace";
      const canonical = `/studio/companion/${surface}`;
      const cases = [
        [canonical, true], [`${canonical}?view=${surface}`, true],
        [`${canonical}?view=${other}`, false], [`${canonical}?view=${surface}&view=${surface}`, false],
        [`/studio/companion/${other}`, false], [`${canonical}/extra`, false],
        ["/studio/tools-companion", surface === "workspace"],
        ["/studio/tools-companion?view=navigator", surface === "navigator"],
        ["/studio/tools-companion?view=navigator&view=navigator", false],
      ] as const;
      await waitForConnection({
        waitForURL: async (predicate) => {
          for (const [path, accepted] of cases) expect(predicate(new URL(path, "http://127.0.0.1:4179")), `${surface}: ${path}`).toBe(accepted);
        },
        locator: () => settled,
        getByRole: () => ({ filter: () => settled }),
      }, surface);
    }
  });

  it("실제 console 분류 함수는 소유 preview의 정확한 socket 종료와 자산 출처만 허용한다", () => {
    const file = ts.createSourceFile("companion.mts", harness, ts.ScriptTarget.Latest, true);
    const names = new Set(["staticPreviewUrl", "isExpectedStaticPreviewSocketIoHandshakeClose", "isExpectedStaticPreviewConsoleError"]);
    const functions = file.statements.filter((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && names.has(statement.name?.text ?? ""));
    expect(functions).toHaveLength(names.size);
    const source = functions.map((statement) => statement.getText(file)).join("\n");
    const classify = runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022 })
      + "\nisExpectedStaticPreviewConsoleError", { URL }) as (
      message: { text(): string; location(): { url: string } }, preview: string,
    ) => boolean;
    const preview = "http://127.0.0.1:4179";
    const message = "WebSocket connection to 'ws://127.0.0.1:4179/socket.io/?EIO=4&transport=websocket' failed: Connection closed before receiving a handshake response";
    const classifyAt = (url: string, base = preview, text = message) =>
      classify({ text: () => text, location: () => ({ url }) }, base);
    expect(classifyAt(`${preview}/assets/studio.A-1.js`)).toBe(true);
    expect(classifyAt("")).toBe(true);
    for (const url of [
      "http://127.0.0.1:4180/assets/studio.js", "http://localhost:4179/assets/studio.js",
      "https://example.test/assets/studio.js", `${preview}/api/studio-realtime/tickets`,
      `${preview}/assets/studio.js?retry=1`, `${preview}/assets/studio.js#fragment`, "invalid",
    ]) expect(classifyAt(url), url).toBe(false);
    for (const base of ["https://127.0.0.1:4179", "https://example.test", "http://localhost:4179", "http://127.0.0.1"])
      expect(classifyAt(`${preview}/assets/studio.js`, base), base).toBe(false);
    expect(classifyAt(`${preview}/assets/studio.js`, preview, message.replace("4179", "4180"))).toBe(false);
    expect(classifyAt(`${preview}/assets/studio.js`, preview, "net::ERR_CONNECTION_REFUSED")).toBe(false);
  });

  it("validates decoded Navigator pixels and awaits the in-process preview shutdown", () => {
    expect(harness).toContain("navigatorImage.evaluate(async (image)");
    expect(harness).toContain("await (image as HTMLImageElement).decode()");
    expect(harness).toContain("(image as HTMLImageElement).naturalWidth > 0");
    expect(harness).toContain("(image as HTMLImageElement).naturalHeight > 0");
    expect(harness).not.toContain("document.querySelector<HTMLImageElement>");
    expect(harness.split("await waitForNavigatorPreview(navigator)").length).toBe(3);
    expect(harness).toContain('import { preview, type PreviewServer } from "vite"');
    expect(harness).toContain('import { companionStaticPreviewOptions } from "./lib/studio-companion-static-preview.mjs"');
    expect(harness).toContain("previewServer = await preview(companionStaticPreviewOptions(port))");
    expect(harness).toContain("await previewServer?.close()");
    expect(harness).not.toContain('spawn("pnpm"');
    expect(harness).not.toContain('preview.kill("SIGTERM")');
  });

  it("passes the offline isolation config to the real preview entry and awaits shutdown on startup failure", async () => {
    const optionsSource = readFileSync(
      resolve(root, "scripts/lib/studio-companion-static-preview.mts"),
      "utf8",
    );
    const optionsFile = ts.createSourceFile("options.mts", optionsSource, ts.ScriptTarget.Latest, true);
    const isolationImports = optionsFile.statements.filter((statement): statement is ts.ImportDeclaration =>
      ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)
      && statement.moduleSpecifier.text === "../../apps/web/config/vite-studio-cross-origin-isolation");
    expect(isolationImports).toHaveLength(1);
    const isolationClause = isolationImports[0]?.importClause;
    expect(isolationClause?.isTypeOnly).toBe(false);
    expect(isolationClause?.name).toBeUndefined();
    const isolationBindings = isolationClause?.namedBindings;
    if (!isolationBindings || !ts.isNamedImports(isolationBindings)) {
      throw new Error("실제 preview 격리 플러그인 import가 없습니다.");
    }
    expect(isolationBindings.elements).toHaveLength(1);
    expect(isolationBindings.elements[0]?.name.text).toBe("studioCrossOriginIsolationPlugin");
    expect(isolationBindings.elements[0]?.propertyName).toBeUndefined();
    expect(isolationBindings.elements[0]?.isTypeOnly).toBe(false);
    const optionsDeclaration = optionsFile.statements.find((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === "companionStaticPreviewOptions");
    if (!optionsDeclaration) throw new Error("실제 preview 설정 함수가 없습니다.");
    const isolationPlugin = { name: "isolation-probe" };
    const options = runInNewContext(ts.transpile(
      optionsDeclaration.getText(optionsFile).replace(/^export /u, ""),
      { target: ts.ScriptTarget.ES2022 },
    ) + "\ncompanionStaticPreviewOptions", {
      studioCrossOriginIsolationPlugin: () => isolationPlugin,
    }) as (port: number) => unknown;
    const expected = {
      configFile: false, plugins: [isolationPlugin],
      preview: { host: "127.0.0.1", port: 4179, strictPort: true },
    };
    expect(options(4179)).toEqual(expected);

    const harnessFile = ts.createSourceFile("companion.mts", harness, ts.ScriptTarget.Latest, true);
    const mainDeclaration = harnessFile.statements.find((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === "main");
    if (!mainDeclaration) throw new Error("실제 preview 진입 함수가 없습니다.");
    const startupError = new Error("preview startup failure");
    let finishClose: (() => void) | undefined;
    let closeStarted = false;
    const main = runInNewContext(ts.transpile(mainDeclaration.getText(harnessFile), {
      target: ts.ScriptTarget.ES2022,
    }) + "\nmain", {
      findFreePort: async () => 4179,
      companionStaticPreviewOptions: options,
      preview: async (config: unknown) => {
        expect(config).toEqual(expected);
        return { close: () => {
          closeStarted = true;
          return new Promise<void>((resolveClose) => { finishClose = resolveClose; });
        } };
      },
      waitForServer: async () => { throw startupError; },
    }) as () => Promise<void>;
    let settled = false;
    const result = main().catch((error: unknown) => {
      settled = true;
      return error;
    });
    await new Promise<void>((resolveTick) => setImmediate(resolveTick));
    expect(closeStarted).toBe(true);
    expect(settled).toBe(false);
    finishClose?.();
    expect(await result).toBe(startupError);
  });

});
