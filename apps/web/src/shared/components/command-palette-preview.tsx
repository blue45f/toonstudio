import {
  Compass,
  CornerDownLeft,
  History,
  Sliders,
  Info,
  Keyboard,
} from "lucide-react";

import { MiniPoster } from "./rank-row";
import { SpectrumNavIcon, type SpectrumNavDomain } from "./icons/SpectrumNavIcon";
import { RatingInline } from "./ui/stars";
import { CompetitorAliasChip } from "./command-palette-competitor-ui";

import type { PaletteSelectedItem } from "./command-palette-types";

import { statsAreEstimated } from "@/shared/lib/estimate";
import { genreBorder, genreTextColor, genreTint } from "@/shared/lib/genre-color";
import { STATUS_LABEL, TYPE_LABEL } from "@/shared/lib/taxonomy";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function paletteCommandDomain(category: string): SpectrumNavDomain {
  if (category === "studio") return "draw";
  if (category === "audio") return "character";
  if (category === "navigation") return "3d";
  return "collab";
}

function paletteStudioToolDomain(category: string): SpectrumNavDomain {
  const normalized = category.toLowerCase();
  if (normalized.includes("3d") || normalized.includes("bg")) return "3d";
  if (normalized.includes("char") || normalized.includes("pose") || normalized.includes("color")) return "character";
  if (normalized.includes("market") || normalized.includes("text") || normalized.includes("letter")) return "market";
  if (normalized.includes("layer") || normalized.includes("collab")) return "collab";
  return "draw";
}

interface CommandPalettePreviewProps {
  selectedItem: PaletteSelectedItem;
  onExecute?: () => void;
}

export function CommandPalettePreview({
  selectedItem,
  onExecute,
}: CommandPalettePreviewProps) {
  const bi = useBilingual("command-palette-preview");
  if (!selectedItem) {
    return (
      <div className="flex h-full flex-col justify-between p-6 text-fg-3">
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <SpectrumNavIcon id="explore" fallbackIcon={Compass} size={15} strokeWidth={1.7} bare />
            <span>{bi("어디로 갈까요?", "Where would you like to go?")}</span>
          </div>
          <p className="text-sm leading-relaxed text-fg-2">
            {bi("찾을 대상을 고르거나 검색어를 입력해 보세요. 결과를 선택하면 자세한 안내가 이곳에 표시돼요.", "Choose a category or enter a search. Select a result to see its details here.")}
          </p>

          <div className="mt-6 space-y-2.5 border-t border-line pt-4 text-sm">
            <div className="font-semibold text-fg">{bi("접두사 빠른 필터", "Quick filters")}</div>
            <div className="grid grid-cols-2 gap-2 text-fg-2">
              <div className="flex items-center gap-1.5">
                <kbd className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-xs text-accent">&gt;</kbd>
                <span>{bi("명령어 모드", "Commands")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-xs text-accent">@</kbd>
                <span>{bi("작품 검색", "Titles")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-xs text-accent">/</kbd>
                <span>{bi("스튜디오 도구", "Studio tools")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-xs text-accent">#</kbd>
                <span>{bi("장르/태그", "Genres / tags")}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-line pt-4 text-xs text-fg-2">
          <div className="flex items-center gap-1.5 text-fg-2">
            <Keyboard size={13} className="text-accent" />
            <span className="font-medium">{bi("키보드 팁", "Keyboard tips")}</span>
          </div>
          <p className="mt-1">
            {bi("Tab으로 입력창과 분류 사이를 이동하고, 분류에서는 ← →, 결과에서는 ↑ ↓로 선택하세요.", "Use Tab to move between search and categories, ← → to switch categories, and ↑ ↓ to select a result.")}
          </p>
        </div>
      </div>
    );
  }

  // 1. Title Preview
  if (selectedItem.type === "title") {
    const t = selectedItem.title;
    const isNovel = t.type === "webnovel";

    return (
      <div className="flex h-full flex-col justify-between overflow-y-auto p-5 text-fg">
        <div className="space-y-4">
          <div className="flex items-start gap-4">
            <MiniPoster
              title={t}
              className="w-20 shrink-0 shadow-lg shadow-[oklch(0.1_0.02_70/0.6)]"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-xs font-semibold",
                    isNovel
                      ? "border border-line-strong bg-raised font-serif text-fg-2"
                      : "bg-accent-soft font-display text-accent"
                  )}
                >
                  {TYPE_LABEL[t.type]}
                </span>
                {t.status && (
                  <span className="rounded border border-line bg-card px-1.5 py-0.5 text-xs text-fg-3">
                    {STATUS_LABEL[t.status] ?? t.status}
                  </span>
                )}
                {t.ageRating === "19" && (
                  <span className="rounded bg-bad-soft px-1.5 py-0.5 text-xs font-bold text-bad">
                    19+
                  </span>
                )}
              </div>
              <h3 className="line-clamp-2 text-base font-bold leading-snug text-fg">
                {t.title}
              </h3>
              <p className="truncate text-xs text-fg-3">
                {t.author}
                {t.artist && t.artist !== t.author && ` · 그림 ${t.artist}`}
              </p>
              <div className="pt-0.5">
                <RatingInline
                  value={t.stats.ratingAvg}
                  estimated={statsAreEstimated(t)}
                  size="sm"
                />
              </div>
            </div>
          </div>

          {/* Genre chips */}
          {t.genres && t.genres.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {t.genres.map((g) => (
                <span
                  key={g}
                  className="rounded-md px-2 py-0.5 text-xs font-medium"
                  style={{
                    color: genreTextColor(g, 0.88),
                    backgroundColor: genreTint(g, 0.16),
                    borderColor: genreBorder(g, 0.3),
                    borderWidth: 1,
                  }}
                >
                  #{g}
                </span>
              ))}
            </div>
          )}

          {/* Availability Platforms */}
          {t.availability && t.availability.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-line bg-card/60 p-3 text-xs">
              <div className="font-semibold text-fg-2">볼 수 있는 플랫폼</div>
              <div className="flex flex-wrap gap-2">
                {t.availability.map((p) => (
                  <div
                    key={p.platformId}
                    className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs"
                  >
                    <span className="size-2 rounded-full bg-accent" />
                    <span className="text-fg-2">{p.platformId}</span>
                    <span className="text-xs text-fg-3">
                      ({p.pricing === "free" ? "무료" : p.pricing === "wait-free" ? "기다무" : "유료"})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Synopsis */}
          {t.synopsis && (
            <div className="space-y-1 text-xs">
              <div className="font-semibold text-fg-3">줄거리</div>
              <p className="line-clamp-4 leading-relaxed text-fg-2">
                {t.synopsis}
              </p>
            </div>
          )}
        </div>

        <div className="mt-4 pt-3">
          <button
            type="button"
            onClick={onExecute}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-on-accent shrink-0 transition-colors duration-150 hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <span>{bi("상세 보기", "View details")}</span>
            <CornerDownLeft size={13} />
          </button>
        </div>
      </div>
    );
  }

  // 2. Command Preview
  if (selectedItem.type === "command") {
    const cmd = selectedItem.command;
    const Icon = cmd.icon;
    const state = cmd.getState?.();

    return (
      <div className="flex h-full min-w-0 flex-col justify-between gap-5 p-5 text-fg">
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <SpectrumNavIcon
              id={cmd.id}
              domain={paletteCommandDomain(cmd.category)}
              fallbackIcon={Icon}
              size={22}
              strokeWidth={1.7}
              badge
              scale="lg"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">
                  {cmd.category.toUpperCase()}
                </span>
                {state && (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-xs font-medium",
                      state.active
                        ? "bg-good-soft text-good"
                        : "bg-panel text-fg-3"
                    )}
                  >
                    {state.label}
                  </span>
                )}
              </div>
              <h3 className="mt-1 text-base font-semibold leading-snug text-fg break-keep [overflow-wrap:anywhere]">{cmd.title}</h3>
              <p className="text-xs text-fg-3">{cmd.subtitle}</p>
            </div>
          </div>

          {cmd.description && (
            <div className="border-t border-line pt-4 text-sm leading-6 text-fg-2 break-keep">
              {cmd.description}
            </div>
          )}

          {cmd.shortcut && (
            <div className="flex items-center justify-between rounded-lg border border-line bg-panel px-3 py-2 text-xs">
              <span className="text-fg-3">단축키</span>
              <div className="flex items-center gap-1">
                {cmd.shortcut.map((k) => (
                  <kbd
                    key={k}
                    className="rounded border border-line-strong bg-raised px-2 py-0.5 font-mono text-xs font-semibold text-fg"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onExecute}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-on-accent shrink-0 transition-colors duration-150 hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <span>{bi("명령 실행", "Run command")}</span>
          <CornerDownLeft size={13} />
        </button>
      </div>
    );
  }

  // 3. Studio Tool Preview
  if (selectedItem.type === "studio-tool") {
    const tool = selectedItem.tool;
    const Icon = tool.icon;

    return (
      <div className="flex h-full min-w-0 flex-col justify-between gap-5 p-5 text-fg">
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <SpectrumNavIcon
              id={tool.id}
              domain={paletteStudioToolDomain(tool.category)}
              fallbackIcon={Icon}
              size={22}
              strokeWidth={1.7}
              badge
              scale="lg"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">
                  스튜디오 도구
                </span>
                <span className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs text-fg-2">
                  단축키: {tool.shortcutKey}
                </span>
              </div>
              <h3 className="mt-1 text-base font-semibold leading-snug text-fg break-keep [overflow-wrap:anywhere]">{tool.name}</h3>
              <p className="text-xs text-fg-3">{tool.category}</p>
            </div>
          </div>

          <div className="border-t border-line pt-4 text-sm leading-6 text-fg-2 break-keep">
            <p className="font-medium text-fg">{bi("도구 설명", "About this tool")}</p>
            <p className="mt-1 text-fg-3">{tool.tip}</p>
          </div>

          {tool.competitorAliases && tool.competitorAliases.length > 0 ? (
            <div className="space-y-2 border-t border-line pt-4 text-xs text-fg-2">
              <div className="font-medium text-fg-2">{bi("다른 앱에서는 이렇게 불러요", "Names in other apps")}</div>
              <div className="flex flex-wrap gap-1.5">
                {tool.competitorAliases.slice(0, 4).map((alias) => (
                  <CompetitorAliasChip key={`${alias.vendor}-${alias.term}`} alias={alias} />
                ))}
              </div>
            </div>
          ) : null}

          <div className="border-t border-line pt-4 text-sm leading-6 text-fg-2 break-keep">
            <div className="flex items-center gap-1.5 font-medium text-fg-2">
              <Sliders size={13} className="text-accent" />
              <span>{bi("작업 팁", "How to use")}</span>
            </div>
            <p className="mt-1">
              {tool.shortcutKey
                ? <>스튜디오 캔버스에서 <kbd className="font-mono text-fg">{tool.shortcutKey}</kbd> 키로 바로 바꾸거나 Enter로 바로 실행할 수 있어요.</>
                : "Enter를 누르면 해당 스튜디오 기능으로 이동하거나 바로 실행해요."}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onExecute}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-on-accent shrink-0 transition-colors duration-150 hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <span>{bi("도구 선택 / 스튜디오 열기", "Use this tool")}</span>
          <CornerDownLeft size={13} />
        </button>
      </div>
    );
  }

  // 4. Page Preview
  if (selectedItem.type === "page") {
    const page = selectedItem.page;
    const Icon = page.icon;

    return (
      <div className="flex h-full min-w-0 flex-col justify-between gap-5 p-5 text-fg">
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <SpectrumNavIcon
              id={page.id}
              href={page.href}
              fallbackIcon={Icon}
              size={22}
              strokeWidth={1.7}
              badge
              scale="lg"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">
                  페이지 이동
                </span>
                {page.trail ? (
                  <span className="rounded border border-line bg-card px-1.5 py-0.5 text-xs font-medium text-fg-2">
                    {page.trail}
                  </span>
                ) : null}
              </div>
              <h3 className="mt-1 text-base font-semibold leading-snug text-fg break-keep [overflow-wrap:anywhere]">{page.title}</h3>
              <p className="text-xs text-fg-3">{page.subtitle}</p>
            </div>
          </div>

          <div className="border-t border-line pt-4 text-sm leading-6 text-fg-2 break-keep">
            <div className="flex items-center gap-1.5 font-semibold text-fg">
              <Info size={13} className="text-accent" />
              <span>{bi("화면 안내", "About this page")}</span>
            </div>
            <p className="mt-1.5 text-fg-3">{page.subtitle}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onExecute}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-on-accent shrink-0 transition-colors duration-150 hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <span>{bi("페이지로 이동", "Open page")}</span>
          <CornerDownLeft size={13} />
        </button>
      </div>
    );
  }

  // 5. Recent Query
  if (selectedItem.type === "recent-query") {
    return (
      <div className="flex h-full min-w-0 flex-col justify-between gap-5 p-5 text-fg">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <History size={14} aria-hidden="true" />
            <span>{bi("최근 검색어", "Recent search")}</span>
          </div>
          <h3 className="text-lg font-bold text-fg">'{selectedItem.query}'</h3>
          <p className="text-xs text-fg-3">
            이 검색어로 작품과 카탈로그를 다시 검색해요.
          </p>
        </div>

        <button
          type="button"
          onClick={onExecute}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-on-accent shrink-0 transition-colors duration-150 hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <span>검색 실행</span>
          <CornerDownLeft size={13} />
        </button>
      </div>
    );
  }

  return null;
}
