import { Boxes, Camera, Clapperboard, Image, Search, Megaphone, Workflow } from "lucide-react";
import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CREATIVE_CATEGORIES, CREATIVE_TOOLS, type CreativeCategory, type CreativeTool } from "./creative-tool-catalog";

const ICONS = { image: Image, video: Clapperboard, marketing: Megaphone, camera: Camera, workflow: Workflow };

export function CreativeToolCatalog({ selected, onSelect }: { readonly selected: string; readonly onSelect: (tool: CreativeTool) => void }) {
  const t = useBilingual("studio.creative.catalog"); const id = useId();
  const [category, setCategory] = useState<CreativeCategory | "all">("all"); const [query, setQuery] = useState("");
  const results = CREATIVE_TOOLS.filter((tool) => (category === "all" || tool.category === category)
    && `${tool.title.ko} ${tool.title.en} ${tool.description.ko} ${tool.description.en}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section aria-label={t("제작 도구", "Creative tools")} className="min-w-0 space-y-4 [word-break:keep-all]">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="flex items-center gap-2 text-xl font-bold text-fg"><Boxes size={22} aria-hidden="true" />{t("무엇을 만들까요?", "What would you like to create?")}</h2><p className="mt-1 text-sm text-fg-2">{t("도구를 고르고, 참조를 넣고, 결과를 이어 만들어요.", "Choose a tool, add references, and keep creating from the result.")}</p></div>
      <label className="flex min-h-11 min-w-0 w-full items-center gap-2 rounded-xl border border-line bg-card px-3 sm:w-64" htmlFor={`${id}-search`}><Search size={18} className="shrink-0 text-fg-2" aria-hidden="true" /><span className="sr-only">{t("도구 검색", "Search tools")}</span><input id={`${id}-search`} className="min-h-11 min-w-0 w-full bg-transparent text-sm text-fg outline-none" type="search" maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("도구 검색", "Search tools")} /></label>
    </div>
    <div role="group" className="flex flex-wrap gap-2" aria-label={t("도구 분류", "Tool categories")}>{CREATIVE_CATEGORIES.map((item) => <button key={item.id} type="button" aria-pressed={category === item.id} onClick={() => setCategory(item.id)} className={`min-h-11 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${category === item.id ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"}`}>{t(item.title.ko, item.title.en)}</button>)}</div>
    <ul className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{results.map((tool) => {
      const Icon = ICONS[tool.category]; const upcoming = tool.action.kind === "unavailable";
      return <li key={tool.id} className="min-w-0"><button type="button" data-creative-tool={tool.id} aria-pressed={selected === tool.id} onClick={() => onSelect(tool)} className={`flex min-h-24 h-full w-full items-start gap-3 rounded-2xl border p-3 text-left transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${selected === tool.id ? "border-accent bg-accent-soft" : "border-line bg-card hover:bg-raised"}`}>
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-panel text-accent"><Icon size={22} aria-hidden="true" /></span>
        <span className="min-w-0"><span className="flex flex-wrap items-center gap-2 font-semibold text-fg">{t(tool.title.ko, tool.title.en)}{upcoming && <span className="rounded-full border border-line px-2 py-0.5 text-xs font-normal text-fg-2">{t("준비 중", "Upcoming")}</span>}{tool.action.kind === "resize" && <span className="rounded-full border border-line px-2 py-0.5 text-xs font-normal text-fg-2">{t("기기에서", "Local")}</span>}</span><span className="mt-1 block text-xs leading-5 text-fg-2">{t(tool.description.ko, tool.description.en)}</span></span>
      </button></li>;
    })}</ul>
    {!results.length && <p role="status" className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-fg-2">{t("일치하는 도구가 없어요. 다른 검색어를 입력해 주세요.", "No tools match. Try another search.")}</p>}
  </section>;
}
