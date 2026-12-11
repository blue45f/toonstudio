import { CommandRegistry, type CommandContext } from "@toonstudio/studio-command-registry";
import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_ECOSYSTEM_COMMAND_IDS,
  registerStudioEcosystemCommands,
} from "./studio-ecosystem-commands";

const TEST_CONTEXT: CommandContext = {
  workspace: "comic",
  services: new Map(),
};

describe("studio-ecosystem-commands", () => {
  it("8개 확장 기능 커맨드를 CommandRegistry에 등록·검색·실행·해제한다", async () => {
    const registry = new CommandRegistry({ defaultLocale: "ko" });
    const onOpenPlaza = vi.fn();
    const unregister = registerStudioEcosystemCommands(registry, {
      onOpenMmorpgPlaza: onOpenPlaza,
    });

    expect(registry.size).toBe(STUDIO_ECOSYSTEM_COMMAND_IDS.length);
    const searchHits = registry.search(TEST_CONTEXT, "구인");
    expect(searchHits.some((cmd) => cmd.id === "ecosystem.plaza.open")).toBe(true);

    const execResult = await registry.execute("ecosystem.plaza.open", TEST_CONTEXT);
    expect(execResult.status).toBe("ok");
    expect(onOpenPlaza).toHaveBeenCalledTimes(1);

    unregister();
    expect(registry.size).toBe(0);
  });

  it("구인 광장 명령은 하는 일 그대로 부르고, 옛 낱말로도 찾힌다", () => {
    const registry = new CommandRegistry({ defaultLocale: "ko" });
    registerStudioEcosystemCommands(registry);

    const labels = registry.get("ecosystem.plaza.open")?.labels ?? [];
    expect(labels.find((item) => item.locale === "ko")?.label).toBe("구인 광장 열기");
    expect(labels.find((item) => item.locale === "en")?.label).toBe("Open recruiting plaza");
    for (const item of labels) {
      expect(item.label).not.toMatch(/MMORPG|실시간|\blive\b/iu);
    }
    for (const query of ["모집", "파티", "plaza"]) {
      const hits = registry.search(TEST_CONTEXT, query);
      expect(hits.some((cmd) => cmd.id === "ecosystem.plaza.open"), query).toBe(true);
    }
  });
});
