import { QueryInput } from "@/shared/components/QueryInput";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { Check, Copy, Link2 } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import {
  CREATOR_ESSENTIALS,
  ESSENTIALS_KINDS,
  ESSENTIALS_LABELS,
  essentialsByteLabel,
  essentialsEditorHref,
  essentialsFormat,
  essentialsKind,
  filterCreatorEssentials,
  type CreatorEssential,
  type EssentialsLocale,
} from "./creator-essentials-catalog";
import { downloadCreatorEssential } from "./creator-essentials-download";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("CreatorEssentialsPage", ko, en);

export type EssentialsDimensionFilter = "all" | "2d" | "3d";

function parseDimensionFilter(raw: string | null): EssentialsDimensionFilter {
  return raw === "2d" || raw === "3d" ? raw : "all";
}

const ModelPreview = lazyRetry(() => import("./CreatorEssentialModelPreview"), "CreatorEssentialModelPreview");
const PRIMARY_BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent px-3.5 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-50 [word-break:keep-all]";
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-50 [word-break:keep-all]";
const GHOST_BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-transparent px-2.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-50 [word-break:keep-all]";

export default function CreatorEssentialsPage() {
  useBilingualI18nRevision();
  const language = useI18n((state) => state.lang);
  const locale: EssentialsLocale = language.toLowerCase().startsWith("ko") ? "ko" : "en";
  const location = useLocation();

  useDocumentTitle(bi("무료 제작 소재", "Creator essentials"));
  const [params, setParams] = useSearchParams();
  const query = (params.get("q") ?? "").slice(0, 160);
  const kind = essentialsKind(params.get("category"));
  const dim = parseDimensionFilter(params.get("dim"));
  const baseAssets = filterCreatorEssentials(query, kind);
  const assets = baseAssets.filter((asset) => {
    if (dim === "2d") return !asset.kind.endsWith("3d");
    if (dim === "3d") return asset.kind.endsWith("3d");
    return true;
  });

  const [previewId, setPreviewId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const [copiedCreditId, setCopiedCreditId] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); }, []);

  const change = (key: "q" | "category" | "dim", value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === "all") next.delete(key); else next.set(key, value);
    setParams(next, { replace: true });
  };
  const clear = () => {
    const next = new URLSearchParams(params);
    next.delete("q");
    next.delete("category");
    next.delete("dim");
    setParams(next, { replace: true });
  };

  async function copyFilteredUrl() {
    const copied = await copyText(`${window.location.origin}${location.pathname}${location.search}`);
    setLinkCopied(copied);
    if (copied) {
      setNotice("");
      window.setTimeout(() => setLinkCopied(false), 1800);
    } else {
      setNotice(bi("링크를 복사하지 못했어요. 브라우저 주소창에서 주소를 복사해 주세요.", "Could not copy the link. Copy it from your browser’s address bar."));
    }
  }

  async function copyCreditSnippet(asset: CreatorEssential) {
    const title = locale === "ko" ? asset.label.ko : asset.label.en;
    const credit = `ToonStudio Creator Essentials — ${title} (${essentialsFormat(asset)}, CC0 1.0)`;
    const copied = await copyText(credit);
    setCopiedCreditId(copied ? asset.id : null);
    if (copied) {
      setNotice("");
      window.setTimeout(() => setCopiedCreditId((prev) => (prev === asset.id ? null : prev)), 1800);
    } else {
      setNotice(`${bi("출처를 복사하지 못했어요. 아래 문구를 직접 복사해 주세요.", "Could not copy the credit. Select and copy the text manually.")} ${credit}`);
    }
  }

  async function download(asset: CreatorEssential, png = false) {
    if (pending.current) return;
    const controller = new AbortController(); pending.current = controller;
    setBusyId(asset.id); setNotice(""); setError("");
    try {
      await downloadCreatorEssential(asset, png, controller.signal);
      if (!controller.signal.aborted) setNotice(bi(`${asset.label.ko} 다운로드를 요청했어요. 브라우저 다운로드 목록을 확인하세요.`, `Download requested for ${asset.label.en}. Check your browser downloads.`));
    } catch {
      if (!controller.signal.aborted) setError(bi("소재를 확인하거나 저장하지 못했어요. 연결과 다운로드 권한을 확인한 뒤 다시 시도하세요. PNG 변환이 제한된 브라우저에서는 SVG 원본을 사용하세요.", "The asset could not be verified or saved. Check your connection and download permissions, then retry. Use the SVG original when PNG conversion is unavailable."));
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusyId(null);
    }
  }
  return <Container size="wide" className="py-5 sm:py-7 [word-break:keep-all]" data-testid="creator-essentials">
    <header className="rounded-3xl border border-line bg-panel p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-accent">{bi("무료 제작 소재 · 상업 이용 가능(CC0)", "Free creator assets · Commercial use OK (CC0)")}</p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-fg sm:text-3xl">{bi("바로 꺼내 쓰는 무료 제작 소재", "Free construction assets, ready to use")}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">{formatI18nTemplate(String(bi("{value0}개의 원본 SVG·GLB. 말풍선과 효과, 2D 포즈 시트, 3D 데생 인형·소품을 저장해 내 편집기에서 활용하세요. 회원가입이나 유료 생성 API가 필요하지 않아요.", "{value0} original SVG and GLB assets: balloons, effects, 2D pose sheets, 3D mannequins and props. Download for your editor, without an account or paid generation API.")), { value0: CREATOR_ESSENTIALS.length })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/creator-essentials/LICENSE.txt" download className={BUTTON}>{bi("소재 이용 조건 저장", "Download asset license")}</a>
          <button
            type="button"
            data-testid="essentials-copy-link"
            onClick={() => void copyFilteredUrl()}
            className={BUTTON}
          >
            {linkCopied ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />}
            {linkCopied ? bi("링크 복사됨", "Link copied") : bi("현재 목록 주소 복사", "Copy filtered link")}
          </button>
        </div>
      </div>
      <details className="mt-3 border-t border-line/70 pt-2">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg-2 transition-colors hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span>{bi("불러오기 · 3D 인형 안내", "Import & 3D mannequin guide")}</span>
        </summary>
        <div className="space-y-1.5 pb-1 text-xs leading-6 text-fg-3">
          <p>{bi("인형은 이름이 붙은 부품으로 구성한 데생 참고 모델이에요. 자동 2D→3D 복원, 스킨·본 리깅 또는 애니메이션이 포함되지 않아요. 다운로드만으로 현재 원고가 변경되지는 않아요.", "Mannequins are named-part drawing references, not automated 2D-to-3D reconstruction, skinned rigs or animations. Downloads never replace your current document.")}</p>
          <p>{bi("2D: SVG 원본 또는 PNG를 저장한 뒤 캔버스의 이미지 가져오기를 사용하세요. 3D: GLB를 저장한 뒤 3D 배경 편집기에서 모델을 가져오세요. 길이 단위는 m이고, 위쪽은 Y예요.", "2D: download SVG or PNG and use image import in the canvas. 3D: download GLB and import it in the 3D background editor. Units: meters; Y up.")}</p>
        </div>
      </details>
    </header>
    <section className="mt-5 space-y-3" aria-label={bi("소재 찾기", "Find assets")}>
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="min-w-0 flex-1 text-sm text-fg-2">{bi("소재 검색", "Search assets")}
          <QueryInput type="search" maxLength={160} value={query} onChange={(event) => change("q", event.target.value)} placeholder={bi("말풍선, 걷기, 책상…", "Balloon, walking, desk…")} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
        </label>
        <label className="min-w-0 text-sm text-fg-2 sm:w-64">{bi("소재 종류", "Asset type")}
          <select value={kind} onChange={(event) => change("category", event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            <option value="all">{bi("전체 종류", "All types")}</option>
            {ESSENTIALS_KINDS.map((item) => <option key={item} value={item}>{bi((ESSENTIALS_LABELS[item]).ko, (ESSENTIALS_LABELS[item]).en)}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={bi("규격 구분", "Format dimension")} className="flex flex-wrap gap-1.5">
          {([
            ["all", bi("전체 규격", "All formats")],
            ["2d", bi("2D 그림·포즈", "2D Art & Poses")],
            ["3d", bi("3D 인형·소품", "3D Mannequins & Props")],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              data-testid={`essentials-dim-${key}`}
              aria-pressed={dim === key}
              onClick={() => change("dim", key)}
              className={`min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors [word-break:keep-all] ${
                dim === key
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-accent/45"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" aria-live="polite" className="text-sm tabular-nums text-fg-2">{formatI18nTemplate(String(bi("{value0} / {value1}개 소재", "{value0} of {value1} assets")), { value0: assets.length, value1: CREATOR_ESSENTIALS.length })}</p>
          {query || kind !== "all" || dim !== "all" ? <button type="button" onClick={clear} className={BUTTON}>{bi("검색·필터 초기화", "Clear search and filters")}</button> : null}
        </div>
      </div>
      {notice ? <p role="status" className="rounded-xl border border-line p-3 text-sm text-fg-2">{notice}</p> : null}
      {error ? <p role="alert" className="rounded-xl border border-line p-3 text-sm text-bad">{error}</p> : null}
    </section>
    {assets.length === 0 ? <section className="mt-6 rounded-2xl border border-dashed border-line p-8 text-center">
      <h2 className="text-lg font-semibold text-fg">{bi("검색에 맞는 소재가 없어요", "No matching assets")}</h2>
      <p className="mt-2 text-sm text-fg-2">{bi("다른 한글·영문 검색어를 쓰거나 위에서 검색·필터를 초기화하세요.", "Try another Korean or English term, or clear the filters above.")}</p>
    </section> : <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {assets.map((asset) => <article key={asset.id} className="min-w-0 rounded-2xl border border-line bg-card p-4" data-essentials-id={asset.id}>
        <img src={asset.preview} alt={bi((asset.label).ko, (asset.label).en)} loading="lazy" decoding="async" width={480} height={480} className="aspect-square w-full rounded-xl border border-line bg-panel object-contain" />
        <p className="mt-3 text-xs font-medium text-accent">{bi((ESSENTIALS_LABELS[asset.kind]).ko, (ESSENTIALS_LABELS[asset.kind]).en)}</p>
        <h2 className="mt-1 text-base font-bold text-fg">{bi((asset.label).ko, (asset.label).en)}</h2>
        <p className="mt-1 text-xs text-fg-3">{essentialsFormat(asset)} · {essentialsByteLabel(asset.bytes)} · CC0</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busyId !== null} className={PRIMARY_BUTTON} onClick={() => void download(asset)} aria-label={`${bi((asset.label).ko, (asset.label).en)} ${essentialsFormat(asset)} ${bi("저장", "download")}`}>{busyId === asset.id ? (bi("처리 중…", "Working…")) : `${essentialsFormat(asset)} ${bi("저장", "download")}`}</button>
          {!asset.kind.endsWith("3d") ? <button type="button" disabled={busyId !== null} className={BUTTON} onClick={() => void download(asset, true)} aria-label={`${bi((asset.label).ko, (asset.label).en)} PNG ${bi("저장", "download")}`}>PNG {bi("저장", "download")}</button> : <button type="button" className={BUTTON} aria-expanded={previewId === asset.id} onClick={() => setPreviewId(previewId === asset.id ? null : asset.id)}>{previewId === asset.id ? (bi("미리보기 닫기", "Close preview")) : (bi("3D 미리보기", "3D preview"))}</button>}
          <Link href={essentialsEditorHref(asset)} className={BUTTON}>{bi("가져올 편집기 열기", "Open import editor")}</Link>
          <button
            type="button"
            data-testid={`essentials-copy-credit-${asset.id}`}
            onClick={() => void copyCreditSnippet(asset)}
            className={GHOST_BUTTON}
          >
            {copiedCreditId === asset.id ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
            {copiedCreditId === asset.id ? bi("표기 복사됨", "Credit copied") : bi("CC0 표기 복사", "Copy CC0 note")}
          </button>
        </div>
        {previewId === asset.id && asset.kind.endsWith("3d") ? <Suspense fallback={<p role="status" className="mt-3 text-xs text-fg-2">{bi("3D 도구 준비 중…", "Loading 3D tools…")}</p>}><ModelPreview asset={asset} locale={locale} /></Suspense> : null}
      </article>)}
    </div>}
  </Container>;
}
