import { Command } from "cmdk";
import { Compass, CornerDownLeft } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { COMPETITOR_VENDOR_LABELS } from "./command-palette-competitor-aliases";
import { SpectrumNavIcon, type SpectrumNavDomain } from "./icons/SpectrumNavIcon";

import type {
  PaletteCommand,
  PaletteCompetitorAlias,
  PaletteCompetitorVendor,
  PaletteStudioTool,
} from "./command-palette-types";

/**
 * 경쟁 앱 벤더별 OKLCH 의미 토큰 색채 코딩 (원시 HEX / rgb 금지).
 * 각 벤더가 한눈에 구별되면서도 Starlight/Ink 양축에서 >= 4.5:1 대비를 유지한다.
 */
const VENDOR_BADGE_CLASSES: Readonly<Record<PaletteCompetitorVendor, string>> = Object.freeze({
  csp: "border-accent/45 bg-accent-soft text-accent",
  photoshop: "border-cool/45 bg-cool/15 text-cool",
  sketchup: "border-warn/45 bg-warn/15 text-warn",
  procreate: "border-good/45 bg-good-soft text-good",
});

const BEGINNER_QUICK_ACTIONS = [
  { toolId: "tool-fill", label: "선화 틈새 채우기", labelEn: "Fill line art gaps", hint: "컬러드롭", hintEn: "ColorDrop", dot: "bg-good" },
  { toolId: "tool-bg3d", label: "3D 배경 바로 넣기", labelEn: "Add a 3D background", hint: "SketchUp", hintEn: "SketchUp", dot: "bg-warn" },
  { toolId: "tool-text", label: "말풍선·대사 넣기", labelEn: "Add balloons and dialogue", hint: "CSP", hintEn: "CSP", dot: "bg-accent" },
  { toolId: "tool-streamline", label: "펜선 손떨림 줄이기", labelEn: "Steady shaky lines", hint: "스트림라인", hintEn: "StreamLine", dot: "bg-cool" },
  { toolId: "tool-export-psd", label: "PSD로 내보내기", labelEn: "Export as PSD", hint: "Photoshop", hintEn: "Photoshop", dot: "bg-accent-2" },
] as const;

function commandDomain(cmd: PaletteCommand): SpectrumNavDomain {
  if (cmd.id === "cmd-open-market" || cmd.id === "cmd-open-fit-lab") return "market";
  if (cmd.category === "studio") return "draw";
  if (cmd.category === "navigation") return "character";
  if (cmd.category === "audio") return "3d";
  return "collab";
}

function studioToolDomain(tool: PaletteStudioTool): SpectrumNavDomain {
  if (tool.actionPath?.includes("bg3d") || tool.actionPath?.includes("/3d")) return "3d";
  if (tool.actionPath?.includes("characters") || tool.actionPath?.includes("poser")) return "character";
  if (tool.actionPath?.includes("/market")) return "market";
  return "draw";
}

export function CommandPaletteBeginnerQuickStart({
  onRunTool,
}: {
  onRunTool: (toolId: string) => void;
}) {
  const bi = useBilingual("command-palette");
  return (
    <div data-slot="command-palette-beginner-quickstart" className="px-3 pb-2 pt-1">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-fg-3 break-keep">
        <Compass size={12} className="text-accent" aria-hidden="true" />
        <span>{bi("다른 앱에서 쓰던 이름으로도 찾을 수 있어요", "Search by the names you used in other apps")}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {BEGINNER_QUICK_ACTIONS.map((item, index) => (
          <button
            key={item.toolId}
            type="button"
            onClick={() => onRunTool(item.toolId)}
            className={`min-h-11 min-w-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg [word-break:keep-all] transition-[transform,border-color,background-color] duration-150 hover:border-accent/60 hover:bg-raised active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              index < 3 ? "inline-flex" : "hidden sm:inline-flex"
            }`}
          >
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${item.dot}`} />
            <span>{bi(item.label, item.labelEn)}</span>
            <span className="text-xs font-normal text-fg-3">({bi(item.hint, item.hintEn)})</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function CompetitorAliasChip({ alias }: { alias: PaletteCompetitorAlias }) {
  const vendorLabel = COMPETITOR_VENDOR_LABELS[alias.vendor];
  return (
    <span
      data-competitor-vendor={alias.vendor}
      data-competitor-term={alias.term}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold tracking-tight break-keep ${VENDOR_BADGE_CLASSES[alias.vendor]}`}
    >
      <span>{vendorLabel}</span>
      <span aria-hidden="true" className="opacity-65">·</span>
      <span className="max-w-[9rem] truncate">{alias.term}</span>
    </span>
  );
}

export function CommandPaletteCommandsGroup({
  commands,
  onSelectCommand,
}: {
  commands: readonly PaletteCommand[];
  onSelectCommand: (cmdId: string) => void;
}) {
  const bi = useBilingual("command-palette");
  if (commands.length === 0) return null;
  return (
    <Command.Group
      forceMount
      heading={
        <div className="px-2 py-1 text-xs font-medium text-fg-3 [word-break:keep-all]">
          {bi("빠른 명령", "Quick commands")}
        </div>
      }
    >
      {commands.map((cmd) => {
        const Icon = cmd.icon;
        const state = cmd.getState?.();
        return (
          <Command.Item
            forceMount
            key={cmd.id}
            value={cmd.id}
            onSelect={() => onSelectCommand(cmd.id)}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-fg transition-colors data-[selected=true]:bg-raised"
          >
            <SpectrumNavIcon id={cmd.id} domain={commandDomain(cmd)} fallbackIcon={Icon} size={15} strokeWidth={1.7} badge scale="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-medium text-fg break-keep">{cmd.title}</span>
                {state && (
                  <span className="rounded bg-panel px-1.5 py-0.5 text-xs text-fg-3">
                    {state.label}
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-fg-3">{cmd.subtitle}</p>
            </div>
            <CornerDownLeft size={13} className="text-fg-3 opacity-0 data-[selected=true]:opacity-100" />
          </Command.Item>
        );
      })}
    </Command.Group>
  );
}

export function CommandPaletteStudioToolsGroup({
  tools,
  aliasMatchById,
  onSelectTool,
}: {
  tools: readonly PaletteStudioTool[];
  aliasMatchById: ReadonlyMap<string, PaletteCompetitorAlias>;
  onSelectTool: (toolId: string) => void;
}) {
  const bi = useBilingual("command-palette");
  if (tools.length === 0) return null;
  return (
    <Command.Group
      forceMount
      heading={
        <div className="flex items-center justify-between px-2 py-1 text-xs font-medium text-fg-3 break-keep">
          <span>{bi("스튜디오 도구 · 기능", "Studio tools and features")}</span>
          {aliasMatchById.size > 0 ? (
            <span className="text-xs text-accent">{bi("다른 앱 용어 매칭 · Enter 즉시 실행", "Matched a name from another app · Enter to run")}</span>
          ) : null}
        </div>
      }
    >
      {tools.map((tool) => {
        const Icon = tool.icon;
        const matchedAlias = aliasMatchById.get(tool.id);
        return (
          <Command.Item
            forceMount
            key={tool.id}
            value={tool.id}
            onSelect={() => onSelectTool(tool.id)}
            className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-fg transition-colors data-[selected=true]:bg-raised ${
              matchedAlias ? "command-palette-alias-hit" : ""
            }`}
          >
            <SpectrumNavIcon id={tool.id} href={tool.actionPath} domain={studioToolDomain(tool)} fallbackIcon={Icon} size={15} strokeWidth={1.7} badge scale="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-fg break-keep">{tool.name}</span>
                {matchedAlias ? (
                  <CompetitorAliasChip alias={matchedAlias} />
                ) : null}
              </div>
              <p className="truncate text-xs text-fg-3">{tool.tip}</p>
            </div>
            {tool.shortcutKey ? (
              <kbd className="shrink-0 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-accent">
                {tool.shortcutKey}
              </kbd>
            ) : (
              <CornerDownLeft size={13} className="shrink-0 text-fg-3 opacity-60" />
            )}
          </Command.Item>
        );
      })}
    </Command.Group>
  );
}
