import {
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { startDesktopSyncConflictServer } from "./conflict-server.js";
import { FileSystemDesktopSyncRemote } from "./filesystem-remote.js";

import type { DesktopSyncConflictResolutionReceipt } from "./conflict-resolution.js";

const roots: string[] = [];

async function temporaryRoot(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `${name}-`));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function serverFixture(fileName = "page.psd") {
  const local = await temporaryRoot("toonstudio-server-local");
  const remoteRoot = await temporaryRoot("toonstudio-server-remote");
  await writeFile(join(local, fileName), "local bytes");
  await writeFile(join(remoteRoot, fileName), "remote bytes");
  const remote = await FileSystemDesktopSyncRemote.create(remoteRoot);
  const server = await startDesktopSyncConflictServer(local, remote, {
    remoteLabel: remoteRoot,
    token: "test-token-that-is-long-enough-for-loopback-auth",
  });
  return { local, remoteRoot, remote, server };
}

describe("desktop sync conflict loopback server", () => {
  it("직접 호출하더라도 겹치는 실제 폴더의 검토 화면을 열지 않는다", async () => {
    const local = await temporaryRoot("toonstudio-server-overlap");
    const nested = join(local, "peer");
    const remote = await FileSystemDesktopSyncRemote.create(nested);

    await expect(startDesktopSyncConflictServer(local, remote, { remoteLabel: nested }))
      .rejects.toMatchObject({ code: "nested-root" });
  });

  it("serves a secret-free CSP shell and protects report APIs with a capability token", async () => {
    const fixture = await serverFixture();
    try {
      const page = await fetch(fixture.server.origin);
      const html = await page.text();
      expect(page.status).toBe(200);
      expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(html).not.toContain(fixture.server.token);
      expect(html).not.toContain(fixture.local);
      expect(html).not.toContain(fixture.remoteRoot);
      expect(html).not.toContain(".innerHTML");
      expect(html).toContain("replaceChildren");
      expect(html).toContain(".toonstudio/conflicts/backups");

      await expect(fetch(`${fixture.server.origin}/api/report`))
        .resolves.toMatchObject({ status: 401 });
      const report = await fetch(`${fixture.server.origin}/api/report`, {
        headers: { "X-ToonStudio-Token": fixture.server.token },
      });
      expect(report.status).toBe(200);
      await expect(report.json()).resolves.toMatchObject({
        reportId: fixture.server.report.reportId,
        conflicts: [{ relativePath: "page.psd" }],
        folderScope: {
          localRoot: await realpath(fixture.local),
          target: await realpath(fixture.remoteRoot),
          targetKind: "filesystem",
        },
      });
    } finally {
      await fixture.server.close();
    }
  });

  it("백업의 접근 거부는 복구 가능한 고정 상태를 반환하고 내부 경로를 숨긴다", async () => {
    const fixture = await serverFixture();
    const conflict = fixture.server.report.conflicts[0]!;
    const denial = vi.spyOn(fixture.remote, "downloadFile").mockRejectedValueOnce(
      Object.assign(new Error("private path " + fixture.remoteRoot), { code: "EACCES" }),
    );
    try {
      const response = await fetch(`${fixture.server.origin}/api/apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: fixture.server.origin,
          "X-ToonStudio-Token": fixture.server.token,
        },
        body: JSON.stringify({
          reportId: fixture.server.report.reportId,
          decisions: [{ conflictId: conflict.id, resolution: "use-local" }],
        }),
      });
      expect(response.status).toBe(422);
      await expect(response.json()).resolves.toEqual({ code: "folder-access-denied" });
      expect(denial).toHaveBeenCalledOnce();
      await expect(readFile(join(fixture.local, "page.psd"), "utf8")).resolves.toBe("local bytes");
      await expect(readFile(join(fixture.remoteRoot, "page.psd"), "utf8")).resolves.toBe("remote bytes");
    } finally {
      await fixture.server.close();
    }
  });

  it("rejects cross-origin mutation and applies a complete decision from the local UI", async () => {
    const fixture = await serverFixture();
    const conflict = fixture.server.report.conflicts[0]!;
    const body = JSON.stringify({
      reportId: fixture.server.report.reportId,
      decisions: [{ conflictId: conflict.id, resolution: "use-local" }],
    });
    try {
      const forbidden = await fetch(`${fixture.server.origin}/api/apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://attacker.invalid",
          "X-ToonStudio-Token": fixture.server.token,
        },
        body,
      });
      expect(forbidden.status).toBe(403);

      const response = await fetch(`${fixture.server.origin}/api/apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: fixture.server.origin,
          "X-ToonStudio-Token": fixture.server.token,
        },
        body,
      });
      expect(response.status).toBe(200);
      const { receipt } = await response.json() as { receipt: DesktopSyncConflictResolutionReceipt };
      expect(receipt).toMatchObject({
        reportId: fixture.server.report.reportId,
        finalSync: { conflict: 0 },
        decisions: [{
          relativePath: "page.psd",
          resolution: "use-local",
          sidecarPath: null,
          backups: [{ side: "remote", relativePath: "page.psd" }],
        }],
      });
      const backup = receipt.decisions[0]!.backups[0]!;
      expect(backup.backupPath).toBe(join(".toonstudio", "conflicts", "backups", receipt.sessionId, "remote", "page.psd"));
      await expect(readFile(join(fixture.local, backup.backupPath), "utf8")).resolves.toBe("remote bytes");
      await expect(fixture.server.completion).resolves.toMatchObject({
        finalCycle: { counts: { conflict: 0 } },
      });
      await expect(readFile(join(fixture.remoteRoot, "page.psd"), "utf8"))
        .resolves.toBe("local bytes");
    } finally {
      await fixture.server.close();
    }
  });

  it("returns stable error codes without reflecting exception text", async () => {
    const fixture = await serverFixture();
    const conflict = fixture.server.report.conflicts[0]!;
    const maliciousResolution = "<img src=x onerror=alert(1)>";
    try {
      const response = await fetch(`${fixture.server.origin}/api/apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: fixture.server.origin,
          "X-ToonStudio-Token": fixture.server.token,
        },
        body: JSON.stringify({
          reportId: fixture.server.report.reportId,
          decisions: [{ conflictId: conflict.id, resolution: maliciousResolution }],
        }),
      });
      expect(response.status).toBe(422);
      const body = await response.json() as { code: string };
      expect(body.code).toBe("decision-invalid");
      expect(body.code).not.toContain(maliciousResolution);
    } finally {
      await fixture.server.close();
    }
  });

  it("rejects an outdated report so a fresh review can compare current files", async () => {
    const fixture = await serverFixture();
    const conflict = fixture.server.report.conflicts[0]!;
    try {
      await writeFile(join(fixture.local, "page.psd"), "edited after opening review");
      const response = await fetch(`${fixture.server.origin}/api/apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: fixture.server.origin,
          "X-ToonStudio-Token": fixture.server.token,
        },
        body: JSON.stringify({
          reportId: fixture.server.report.reportId,
          decisions: [{ conflictId: conflict.id, resolution: "use-local" }],
        }),
      });
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toEqual({ code: "stale-report" });
      await expect(readFile(join(fixture.remoteRoot, "page.psd"), "utf8")).resolves.toBe("remote bytes");
      await expect(readFile(join(fixture.local, "page.psd"), "utf8")).resolves.toBe("edited after opening review");
    } finally {
      await fixture.server.close();
    }
  });

  it("only exposes bounded raster previews and never proprietary document bytes", async () => {
    const proprietary = await serverFixture("page.psd");
    try {
      const conflict = proprietary.server.report.conflicts[0]!;
      const response = await fetch(
        `${proprietary.server.origin}/api/preview?conflictId=${conflict.id}&side=local`,
        { headers: { "X-ToonStudio-Token": proprietary.server.token } },
      );
      expect(response.status).toBe(415);
    } finally {
      await proprietary.server.close();
    }

    const raster = await serverFixture("page.png");
    try {
      const conflict = raster.server.report.conflicts[0]!;
      const response = await fetch(
        `${raster.server.origin}/api/preview?conflictId=${conflict.id}&side=local`,
        { headers: { "X-ToonStudio-Token": raster.server.token } },
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
      expect(Buffer.from(await response.arrayBuffer()).toString("utf8"))
        .toBe("local bytes");
    } finally {
      await raster.server.close();
    }
  });
});
