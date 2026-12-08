import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Local & Antigravity IDE Tripo MCP server registration & binary inspection. */
export function inspectTripo3dMcpServers(homeDir: string): Record<string, unknown> {
  const globalTripoCli = "/Users/hjunkim/.nvm/versions/node/v24.22.1/bin/tripo";
  const localTripoWrapper = resolve(homeDir, ".local/bin/toonspectrum-tripo");
  const localTripoCliMcp = resolve(homeDir, ".local/bin/toonspectrum-tripo-cli-mcp");
  const localTripoBlenderMcp = resolve(homeDir, ".local/bin/toonspectrum-tripo-mcp");
  const blenderAddonInit = resolve(
    homeDir,
    "Library/Application Support/Blender/5.2/scripts/addons/tripo_3d/__init__.py",
  );
  const claudeDesktopPath = resolve(homeDir, "Library/Application Support/Claude/claude_desktop_config.json");
  const cursorMcpPath = resolve(homeDir, ".cursor/mcp.json");
  const geminiSettingsPath = resolve(homeDir, ".gemini/settings.json");
  const antigravityMcpConfigPath = resolve(homeDir, ".gemini/antigravity/mcp_config.json");
  const antigravityStudioSchemaDir = resolve(homeDir, ".gemini/antigravity/mcp/tripo-studio");
  const antigravityCliSchemaDir = resolve(homeDir, ".gemini/antigravity/mcp/tripo-cli");
  const antigravityBlenderSchemaDir = resolve(homeDir, ".gemini/antigravity/mcp/tripo3d");

  const hasMcpServer = (filePath: string, serverKey: string): boolean => {
    if (!existsSync(filePath)) return false;
    try {
      const parsed = JSON.parse(readFileSync(filePath, "utf8")) as { mcpServers?: Record<string, unknown> };
      return Boolean(parsed.mcpServers && serverKey in parsed.mcpServers);
    } catch {
      return false;
    }
  };

  const countSchemaTools = (dirPath: string): number => {
    if (!existsSync(dirPath)) return 0;
    try {
      return readdirSync(dirPath).filter((name) => name.endsWith(".json")).length;
    } catch {
      return 0;
    }
  };

  const tripoStudioSchemaCount = countSchemaTools(antigravityStudioSchemaDir);
  const tripoCliSchemaCount = countSchemaTools(antigravityCliSchemaDir);
  const tripo3dSchemaCount = countSchemaTools(antigravityBlenderSchemaDir);
  const antigravityStudioRegistered =
    tripoStudioSchemaCount > 0 || hasMcpServer(antigravityMcpConfigPath, "tripo-studio");

  return {
    recommendedChannel: antigravityStudioRegistered ? "tripo-studio-mcp" : "tripo-cli-mcp",
    binaries: {
      globalTripoCli: { path: globalTripoCli, installed: existsSync(globalTripoCli) },
      localTripoWrapper: { path: localTripoWrapper, installed: existsSync(localTripoWrapper) },
      localTripoCliMcp: { path: localTripoCliMcp, installed: existsSync(localTripoCliMcp) },
      localTripoBlenderMcp: { path: localTripoBlenderMcp, installed: existsSync(localTripoBlenderMcp) },
      blenderAddon: { path: blenderAddonInit, installed: existsSync(blenderAddonInit), tcpPort: 9876 },
    },
    mcpRegistrations: {
      antigravity: {
        path: antigravityMcpConfigPath,
        tripoStudioRegistered: antigravityStudioRegistered,
        tripoStudioToolCount: tripoStudioSchemaCount,
        tripoCliRegistered: tripoCliSchemaCount > 0 || hasMcpServer(antigravityMcpConfigPath, "tripo-cli"),
        tripoCliToolCount: tripoCliSchemaCount,
        tripo3dBlenderRegistered: tripo3dSchemaCount > 0 || hasMcpServer(antigravityMcpConfigPath, "tripo3d"),
        tripo3dToolCount: tripo3dSchemaCount,
      },
      claudeDesktop: {
        path: claudeDesktopPath,
        tripoStudioRegistered: hasMcpServer(claudeDesktopPath, "tripo-studio"),
        tripoCliRegistered: hasMcpServer(claudeDesktopPath, "tripo-cli"),
        tripo3dBlenderRegistered: hasMcpServer(claudeDesktopPath, "tripo3d"),
      },
      cursor: {
        path: cursorMcpPath,
        tripoStudioRegistered: hasMcpServer(cursorMcpPath, "tripo-studio"),
        tripoCliRegistered: hasMcpServer(cursorMcpPath, "tripo-cli"),
        tripo3dBlenderRegistered: hasMcpServer(cursorMcpPath, "tripo3d"),
      },
      geminiCli: {
        path: geminiSettingsPath,
        tripoStudioRegistered: hasMcpServer(geminiSettingsPath, "tripo-studio"),
        tripoCliRegistered: hasMcpServer(geminiSettingsPath, "tripo-cli"),
        tripo3dBlenderRegistered: hasMcpServer(geminiSettingsPath, "tripo3d"),
      },
    },
  };
}
