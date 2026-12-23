import { BookOpen, Download, Link2, PenLine } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { buildContentBrief, CONTENT_FORMATS, CONTENT_PACKS, findContentPack, isContentFormat, MAX_BRIEF_SOURCES } from "./content-packs";
import { buildContentPackSourcesCsv, parseContentPackCategory } from "./content-packs-sources-csv";
import { copyText } from "@/shared/lib/copy-text";
import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import { researchSourceIdentity } from "./research-source-identity";
import { ResearchSourceMark } from "./ResearchSourceCover";
import { LocalSaveNotice, ResourceLayout } from "./ResourceLayout";
import { ResourceCard } from "./ResourceSearchPage";
import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { toast } from "@/shared/lib/toast-store";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { TranslatedQueryNotice } from "./TranslatedQueryNotice";
import { useTranslatedResearchQuery } from "./use-translated-research-query";
import { packProvider, usePackResourceSearch } from "./usePackResourceSearch";
import { downloadText, useCreatorWorkspace } from "./workspace";
import { RESOURCE_LABELS } from "@/shared/lib/creator-resources";
import type { CreatorResource } from "@/shared/lib/creator-resources";
import {
  formatI18nTemplate,
  getCurrentUiLocale,
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { MotionEmptyState } from "@/shared/motion-assets";
import { resolveReferenceQuery } from "@toonstudio/contracts/reference-query-language";

const SCOPE = "domains.creator.resources.ContentPacksPage";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);

/**
 * 장면 팩별 아트 배정 (디자인 웨이브 7) — 팩의 분위기를 브랜드 일러스트로 읽히게 한다.
 * 일러스트는 장면의 무드 신호일 뿐 팩 데이터가 아니며, 카드 본문(제목·가정)이 내용을 담당한다.
 */
const PACK_SCENE: Readonly<Record<string, SceneId>> = {
  armor: "armor", costume: "robe", tea: "teacup", mirror: "bronze",
  lantern: "lantern", bridge: "archbridge", garden: "peony", wave: "breaker",
  snow: "snowpath", pattern: "motif", clay: "potter", music: "ballroom",
};

/** 그림 타일에 적는 두세 글자 이름. 긴 제목은 고른 뒤 그림 아래에 나온다. */
const PACK_LABELS: Readonly<Record<string, string>> = {
  armor: "갑옷", costume: "예복", tea: "찻잔", mirror: "거울", lantern: "등불", bridge: "다리",
  garden: "정원", wave: "바다", snow: "눈길", pattern: "문양", clay: "도자기", music: "무도회",
};

export function ContentPacksPage() {
  useBilingualI18nRevision();
  const bt = useBilingual("ContentPacksPage");
  const heroCopy = resolveAtelierHorizonHeroLocale("content-packs", getCurrentUiLocale());
  const [params, setParams] = useSearchParams();
  const pack = findContentPack(params.get("pack"));
  const provider = packProvider(params.get("provider"));
  const providerIdentity = researchSourceIdentity(provider);
  const rawFormat = params.get("format");
  const format = isContentFormat(rawFormat) ? rawFormat : "storyboard";
  const query = params.get("q") ?? "";
  const rawPage = Number(params.get("page") ?? 1);
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 20 ? rawPage : 1;
  const [draft, setDraft] = useState(query);
  const [category, setCategory] = useState(() => parseContentPackCategory(params.get("cat"), CONTENT_PACKS, tx("전체")));
  const [notes, setNotes] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const { workspace, update, ready, writable, saving, error } = useCreatorWorkspace();
  // aic·cleveland·met 모두 영문 인덱스 — 한글 검색어는 공용 변환 계층으로 보낸다.
  // 서버에도 같은 사전 변환이 있어 이중 적용해도 멱등하다.
  const translated = useTranslatedResearchQuery(query);
  const search = usePackResourceSearch(provider, translated.effectiveQuery, page);
  useEffect(() => { setDraft(query); }, [query]);
  const changeParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) { if (value === null) next.delete(key); else next.set(key, value); }
    setParams(next);
  };
  const sources = workspace.saved.filter((item) => selected.includes(item.id));
  const brief = buildContentBrief(pack, format, sources, notes);
  const resolution = query ? resolveReferenceQuery(query) : null;
  const toggleSaved = (item: CreatorResource) => {
    void update((value) => ({ ...value, saved: value.saved.some((saved) => saved.id === item.id)
      ? value.saved.filter((saved) => saved.id !== item.id) : [...value.saved, item] }));
  };
  const toggleSource = (id: string) => {
    setNotice("");
    if (!selected.includes(id) && sources.length >= MAX_BRIEF_SOURCES) { setNotice(formatI18nTemplate(tx("브리프에는 {v0}개까지 선택할 수 있어요."), { v0: MAX_BRIEF_SOURCES })); return; }
    setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current.filter((value) => workspace.saved.some((item) => item.id === value)), id]);
  };
  const handleCopyPackLink = async () => {
    const next = new URLSearchParams(params);
    next.set("pack", pack.id);
    next.set("format", format);
    next.set("provider", provider);
    if (category !== tx("전체")) next.set("cat", category);
    else next.delete("cat");
    const ok = await copyText(`${window.location.origin}/research/packs?${next.toString()}`);
    toast(ok ? tx("팩 구성 주소 복사됨") : bt("주소를 복사하지 못했어요.", "Could not copy the address."), { tone: ok ? "success" : "error" });
  };
  const exportSourcesCsv = () => {
    try {
      const csv = buildContentPackSourcesCsv(pack, format, sources, notes);
      downloadText(`toonstudio-${pack.id}-${format}-sources.csv`, csv, "text/csv;charset=utf-8;");
      setNotice(tx("선택한 출처와 제작 조건을 CSV로 내보냈어요."));
    } catch {
      setNotice(tx("CSV 파일을 내보내지 못했어요. 브라우저 다운로드 설정을 확인하세요."));
    }
  };
  const exportBrief = () => {
    try { downloadText(`toonstudio-${pack.id}-${format}.md`, brief); setNotice(tx("브리프 파일 다운로드를 요청했어요. 브라우저 다운로드 목록을 확인하세요.")); }
    catch { setNotice(tx("파일을 내보내지 못했어요. 아래 미리보기의 내용을 복사해 보관하세요.")); }
  };
  const more: readonly MoreItem[] = [
    { id: "copy-pack", label: tx("팩 구성 주소 복사"), icon: Link2, onSelect: () => void handleCopyPackLink() },
    { id: "export-csv", label: tx("출처 목록 CSV 내보내기"), icon: Download, onSelect: exportSourcesCsv },
    { id: "own-topic", label: bt("주제 직접 정하기", "Set your own topic"), icon: PenLine, to: "/research/open-creation" },
    { id: "books", label: tx("도서·작법서도 조사하기"), icon: BookOpen, to: "/research/books" },
  ];
  return <ResourceLayout title={bt("장면 팩", "Scene packs")} more={more} action={{ label: bt("브리프 받기", "Get the brief"), icon: Download, onSelect: exportBrief }} intro={tx("무료 공개 자료를 내 장면의 근거로 바꾸세요. 12개 창작 팩에서 출발해 자료를 검색·저장하고, 출처를 붙인 콘티와 설정집을 만들어요. 가입·유료 AI 호출은 필요하지 않아요.")}>
    <AtelierPageVisualHero
      {...heroCopy}
      disclosureCount={3}
      testId="content-packs-hero"
    >
      <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-3" aria-label={tx("무료 제작 방식")}>
        {[tx("장면 팩·브리프 조합은 브라우저에서 처리"), tx("공식 자료 검색은 선택한 제공처만 호출"), tx("메타데이터 저장과 이미지 재사용 권한은 별도")].map((text) => (
          <li key={text} className="rounded-lg border border-line bg-card px-3 py-2 text-xs leading-5 text-fg [word-break:keep-all]">{text}</li>
        ))}
      </ul>
      <p className="m-0 [word-break:keep-all]">{tx("공개 이용 표시가 확인된 자료만 보여줘요. 한글 검색은 제한된 미술 용어 사전으로 확장하며, 일반 번역 서비스는 아니에요.")}</p>
      <p className="m-0 [word-break:keep-all]">{tx("이 기능은 신규 유료 서비스·인증키·DB 저장 공간을 요구하지 않아요. 기존 호스팅의 함수 호출·전송량 한도까지 무제한 무료라는 의미는 아니에요. 자동 수집이나 주기적 새로고침은 사용하지 않아요.")}</p>
    </AtelierPageVisualHero>
    {/* 첫 화면 주인공은 장면 팩 아트 그리드다 (디자인 웨이브 7 주인공 교체) —
        안내 문구·외부 링크는 팩을 고른 뒤 읽는 정보라 그리드 아래로 내렸다. */}
    <section className="space-y-4" aria-labelledby="pack-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="pack-heading" className="sr-only">{tx("어떤 장면을 만들까요?")}</h2>
        <label>
          <span className="sr-only">{tx("분야")}</span>
          <select data-testid="content-pack-category-select" className={RESOURCE_INPUT} value={category} onChange={(event) => { const nextCat = event.target.value; setCategory(nextCat); changeParams({ cat: nextCat === tx("전체") ? null : nextCat }); }}>
            {[tx("전체"), ...new Set(CONTENT_PACKS.map((item) => item.category))].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      <PictureGrid min="9rem">
        {CONTENT_PACKS.filter((item) => category === tx("전체") || item.category === category).map((item) => <PictureTile
          key={item.id}
          label={tx(PACK_LABELS[item.id] ?? item.title)}
          description={`${tx(item.title)} · ${tx(item.category)} · ${tx(item.premise)}`}
          scene={PACK_SCENE[item.id] ?? "stall"}
          selected={pack.id === item.id}
          onSelect={() => changeParams({ pack: item.id, q: null, page: null })}
        />)}
      </PictureGrid>
      <p className="m-0 max-w-[60ch] break-keep"><strong>{tx(pack.title)}</strong><span className="mt-1 block text-sm leading-6 text-fg-2">{tx(pack.premise)}</span></p>
    </section>
    <section className="space-y-4 border-t border-line pt-6" aria-labelledby="pack-search-heading">
      <h2 id="pack-search-heading" className="text-xl font-bold">{bt("자료 찾기", "Find sources")}</h2>
      <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(event) => { event.preventDefault(); changeParams({ q: draft.trim(), page: "1" }); }}>
        <label className="sm:w-60">{tx("제공처")}<select className={RESOURCE_INPUT} value={provider} onChange={(event) => changeParams({ provider: event.target.value, q: null, page: null })}>{(["aic", "cleveland", "met"] as const).map((value) => <option key={value} value={value}>{RESOURCE_LABELS[value]}</option>)}</select></label>
        <label className="flex-1">{tx("자료 검색어")}<input className={RESOURCE_INPUT} type="search" onKeyDown={(event) => { if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault(); }} minLength={2} maxLength={80} required value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={tx("예: 갑옷, 도자기, 정원")} /></label>
        <button type="submit" className={RESOURCE_BUTTON} disabled={search.loading}>{tx("자료 검색")}</button>
      </form>
      <p className={`research-source research-source--${provider} flex items-center gap-3 text-sm leading-6 text-fg-2`}>
        <ResearchSourceMark identity={providerIdentity} />
        <span><strong className="font-bold text-fg">{providerIdentity.name}</strong> — {providerIdentity.tagline}</span>
      </p>
      <div className="flex flex-wrap gap-2">{pack.keywords.map((keyword) => <button key={keyword} className={RESOURCE_BUTTON} disabled={search.loading} onClick={() => changeParams({ q: keyword, page: "1" })}>{formatI18nTemplate(tx("{v0} 검색"), { v0: tx(keyword) })}</button>)}</div>
      {resolution && <p className="text-sm text-fg-2">{formatI18nTemplate(tx("실제 검색어: {v0}{v1}"), { v0: resolution.providerQuery, v1: resolution.unresolved.length ? ` · ${formatI18nTemplate(tx("사전에 없는 표현: {v0}"), { v0: resolution.unresolved.join(", ") })}` : "" })}</p>}
      {query && <TranslatedQueryNotice state={translated} />}
      {!query && <p className="sr-only">{tx("검색어를 선택하기 전에는 외부 자료 API를 호출하지 않아요.")}</p>}
      {search.loading && <MotionEmptyState kind="loading" title={tx("공식 자료를 확인하고 있어요")} description={tx("선택한 제공처의 공개 API를 호출하는 중이에요.")} />}
      {search.error && <p role="alert">{search.error}</p>}
      {search.result && <p role="status" className="text-sm leading-7 text-fg-2">{search.result.message}{search.result.status === "unavailable" ? tx(" 제공처 일시 이용 불가.") : formatI18nTemplate(tx(" 표시 {v0}건."), { v0: search.result.items.length })}</p>}
      {(search.error || search.result?.status === "unavailable" || search.result?.status === "partial") && <button className={RESOURCE_BUTTON} disabled={search.loading} onClick={search.retry}>{tx("다시 시도")}</button>}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" aria-busy={search.loading}>{search.result?.items.map((item) => <ResourceCard key={item.id} item={item} saved={workspace.saved.some((saved) => saved.id === item.id)} onToggle={() => toggleSaved(item)} disabled={!ready || !writable || saving} />)}</div>
      {!search.loading && !search.error && query && search.result && !search.result.items.length && <MotionEmptyState
        kind="search"
        title={tx("조건에 맞는 자료가 없어요")}
        description={tx("다른 검색어나 제공처를 선택해 보세요.")}
        action={<Link className={RESOURCE_BUTTON} to="/research/open-creation">{tx("주제를 직접 정해 브리프 만들기")}</Link>}
      />}
      {search.result && <nav className="flex items-center gap-3" aria-label={tx("자료 검색 페이지")}><button className={RESOURCE_BUTTON} disabled={page <= 1 || search.loading} onClick={() => changeParams({ page: String(page - 1) })}>{tx("이전")}</button><span>{formatI18nTemplate(tx("{v0} 페이지"), { v0: page })}</span><button className={RESOURCE_BUTTON} disabled={page >= 20 || !search.result.hasMore || search.loading} onClick={() => changeParams({ page: String(page + 1) })}>{tx("다음")}</button></nav>}
    </section>
    <section className="space-y-4 border-t border-line pt-6" aria-labelledby="brief-heading">
      <h2 id="brief-heading" className="text-xl font-bold">{bt("제작 브리프", "Creation brief")}</h2>
      <PageExtra><p className="m-0 text-sm leading-6 text-fg-2">{formatI18nTemplate(tx("선택한 자료 {v0}/{v1}개 · 출처 선택과 메모는 현재 화면에만 유지돼요. 작업을 마치면 파일로 내보내세요. 검색 결과는 먼저 보드에 저장한 뒤 선택해요."), { v0: sources.length, v1: MAX_BRIEF_SOURCES })}</p></PageExtra>
      {!workspace.saved.length && <p className="text-sm text-fg-2">{tx("저장한 자료가 없어요. 출처 없이 창작 템플릿만 먼저 사용할 수도 있어요.")}</p>}
      <div className="grid max-h-80 gap-2 overflow-auto sm:grid-cols-2">{workspace.saved.map((item) => <label key={item.id} className="flex min-h-11 items-start gap-3 rounded-lg border border-line p-3 text-sm leading-6"><input type="checkbox" checked={selected.includes(item.id)} onChange={() => toggleSource(item.id)} className="mt-1" /><span>{item.title}<span className="block text-xs text-fg-2">{RESOURCE_LABELS[item.provider]} · {item.license}</span></span></label>)}</div>
      <label className="block">{tx("산출물 형식")}<select className={RESOURCE_INPUT} value={format} onChange={(event) => changeParams({ format: event.target.value })}>{Object.entries(CONTENT_FORMATS).map(([key, title]) => <option key={key} value={key}>{tx(title)}</option>)}</select></label>
      <label className="block">{tx("나의 제작 메모")}<textarea className={`${RESOURCE_INPUT} min-h-28`} value={notes} maxLength={2000} onChange={(event) => setNotes(event.target.value)} placeholder={tx("내 장면에 적용할 아이디어를 적으세요. 서버에 보내지 않아요.")} /></label>
      <div className="flex flex-wrap gap-3"><button type="button" className={RESOURCE_BUTTON} onClick={exportBrief}>{tx("브리프 Markdown 내보내기")}</button><Link className={RESOURCE_BUTTON} to="/research">{tx("저장 보드·백업 관리")}</Link><Link className={RESOURCE_BUTTON} to="/studio/new">{tx("스튜디오에서 그리기")}</Link></div>
      {notice && <p role="status">{notice}</p>}
      <details><summary className="flex min-h-11 cursor-pointer items-center py-2 font-semibold">{tx("제작 브리프 미리보기")}</summary><pre className="max-h-[36rem] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-raised p-4 text-sm leading-7">{brief}</pre></details>
    </section>
    <LocalSaveNotice error={error} writable={writable} saving={saving} />
  </ResourceLayout>;
}
