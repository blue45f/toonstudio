import { formatI18nTemplate, translateCurrentStaticSourceText, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowDown, ArrowRight, Box, Brush, Check, Download, Layers, LayoutGrid, Link2, MousePointer2, Play, Plus, Square, Type } from "lucide-react";
import { useState } from "react";

import { CreatorBrandFilm } from "./CreatorBrandFilm";
import {
  buildCreatorHomeWorkflowCsv,
  downloadCreatorHomeCsv,
  parseCreatorHomeStageParam,
  writeWindowCreatorHomeStage,
} from "./creator-home-csv";
import { HOME_COPY, creatorHomeLocale, type CreatorHomeCopy } from "./creator-home-content";
import { CreatorHomeNavigation, CreatorSectionLink } from "./CreatorHomeNavigation";
import { CreatorWorkflowPicker } from "./CreatorWorkflowPicker";
import "./creator-home.css";
import "./creator-film.css";
import "./creator-home-spacing.css";

import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import { VoiceGuideButton, VoiceGuidePrompt } from "@/shared/voice";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("CreatorHomePage", ko, en);

const FEATURE_ICONS = [Brush, LayoutGrid, Box, Layers] as const;

const PREVIEW_STAGE_ARTWORKS = [
  "/brand/atelier-process-960.webp",
  "/brand/luminous-atelier-20261114/scene-hero-living-atelier.webp",
  "/brand/atelier-world-960.webp",
] as const;

function StudioPreview({ copy, stage }: { copy: CreatorHomeCopy; stage: number }) {
  useBilingualI18nRevision();
  const stageArtwork = PREVIEW_STAGE_ARTWORKS[stage] ?? PREVIEW_STAGE_ARTWORKS[0];
  return (
    <figure className={formatI18nTemplate(translateCurrentStaticSourceText("domains.marketing.CreatorHomePage", "en", "ch-workspace ch-workspace--{v0}"), { v0: String(copy.stages[stage].id) })} aria-label={copy.previewNote}>
      <div className="ch-windowbar"><span className="ch-windowdots" aria-hidden="true"><i /><i /><i /></span><span>{copy.preview}</span><span className="ch-window-status"><Check size={12} aria-hidden="true" /> ToonStudio</span></div>
      <div className="ch-editor">
        <div className="ch-tools" aria-hidden="true"><MousePointer2 size={17} /><span><Brush size={17} /></span><Square size={17} /><Type size={17} /><Layers size={17} /><Plus size={17} /></div>
        <div className="ch-canvas"><div className="ch-art-title"><span>{translateCurrentStaticSourceText("domains.marketing.CreatorHomePage", "en", "CHAPTER 01")}</span><span>{copy.example}</span></div><img className="ch-scene" src={stageArtwork} alt="" width={960} height={640} decoding="async" fetchPriority="high" /><div className="ch-caption" aria-hidden="true">{stage === 1 ? translateCurrentStaticSourceText("domains.marketing.CreatorHomePage", "en", "Every story starts with a little courage.") : translateCurrentStaticSourceText("domains.marketing.CreatorHomePage", "en", "MAKE SOMETHING ONLY YOU CAN MAKE.")}</div></div>
        <div className="ch-inspector" aria-hidden="true"><span>{copy.layer}</span><div className="ch-swatches"><i /><i /><i /><i /></div><div className="ch-layer"><span />{copy.scene} 03</div><div className="ch-layer"><span />{copy.scene} 02</div><div className="ch-layer is-selected"><span />{copy.scene} 01</div><div className="ch-inspector-lines"><i /><i /><i /></div></div>
      </div>
      <figcaption className="ch-workspace-footer"><span>{copy.previewNote}</span><span>100%</span></figcaption>
    </figure>
  );
}

export function CreatorHomePage() {
  useBilingualI18nRevision();
  const language = useI18n((state) => state.lang);
  const locale = creatorHomeLocale(language);
  const isKo = locale === "ko";
  const copy = bi((HOME_COPY).ko, (HOME_COPY).en);
  const [stage, setStageState] = useState(() =>
    parseCreatorHomeStageParam(typeof window !== "undefined" ? window.location.search : "", copy.stages.length),
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const selectedStage = copy.stages[stage] ?? copy.stages[0]!;

  const handleChangeStage = (nextStage: number) => {
    setStageState(nextStage);
    writeWindowCreatorHomeStage(nextStage);
  };

  const handleCopyHomeLink = async () => {
    const url = writeWindowCreatorHomeStage(stage);
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportWorkflowCsv = () => {
    const csv = buildCreatorHomeWorkflowCsv(copy, isKo);
    downloadCreatorHomeCsv("toonstudio-creator-workflow.csv", csv);
  };

  return (
    <div className="creator-home" lang={locale} data-creator-home="studio-first">
      <VoiceGuideButton scriptId="home" variant="fixed" />
      <VoiceGuidePrompt scriptId="home" />
      <div className="ch-shell">
        <section className="ch-hero" aria-labelledby="creator-home-title">
          <img className="ch-hero-art" src="/images/hero-main.webp" alt="" aria-hidden="true" fetchPriority="high" decoding="async" />
          <div className="ch-hero-copy">
            <p className="ch-eyebrow"><span className="ch-live-dot" />{copy.eyebrow}</p>
            <h1 id="creator-home-title">{copy.title[0]}<br /><span>{copy.title[1]}</span></h1>
            <p className="ch-lead">{copy.description}</p>
            <div className="ch-actions">
              <Link href="/studio" className="ch-button ch-button--primary min-h-11">{copy.start}<ArrowRight size={19} aria-hidden="true" /></Link>
              <CreatorSectionLink sectionId="creator-film" className="ch-button ch-button--quiet min-h-11"><Play size={15} aria-hidden="true" />{copy.watch}</CreatorSectionLink>
              <button type="button" data-testid="creator-home-copy-link" onClick={() => void handleCopyHomeLink()} className="ch-button ch-button--quiet min-h-11">
                {copiedLink ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
                {copiedLink ? bi("주소 복사됨", "Link copied") : bi("단계 주소 복사", "Copy stage link")}
              </button>
              <button type="button" data-testid="creator-home-export-csv" onClick={handleExportWorkflowCsv} className="ch-button ch-button--quiet min-h-11">
                <Download size={15} aria-hidden="true" />
                {bi("제작 흐름 CSV", "Export workflow CSV")}
              </button>
            </div>
            <p className="ch-hero-note"><Check size={14} aria-hidden="true" />{copy.note}</p>
          </div>
          <div className="ch-hero-visual"><span className="ch-visual-label" aria-hidden="true">{translateCurrentStaticSourceText("domains.marketing.CreatorHomePage", "en", "A LITTLE IDEA. A WHOLE NEW WORLD.")}</span><StudioPreview copy={copy} stage={stage} /><CreatorWorkflowPicker copy={copy} stage={stage} onChange={handleChangeStage} /></div>
        </section>
        <CreatorHomeNavigation locale={locale} />
        <div className="ch-capabilities" aria-label={copy.tools}><span>{translateCurrentStaticSourceText("domains.marketing.CreatorHomePage", "en", "ONE CREATIVE SPACE")}</span>{copy.strip.map((item) => <span key={item}><Check size={14} aria-hidden="true" />{item}</span>)}</div>
        <section className="ch-process" aria-labelledby="creator-process-title"><div><p className="ch-eyebrow">{copy.processEyebrow}</p><h2 id="creator-process-title" tabIndex={-1}>{copy.processTitle}</h2><p className="ch-section-body">{copy.processBody}</p><CreatorWorkflowPicker copy={copy} stage={stage} onChange={handleChangeStage} placement="process" /></div><div className="ch-stage-card" id="creator-stage-description" data-creator-stage={selectedStage.id} aria-live="polite"><figure className="ch-stage-art"><img key={selectedStage.id} src={selectedStage.art} alt={selectedStage.artAlt} width={1280} height={720} loading="lazy" decoding="async" /></figure><span className="ch-stage-number" aria-hidden="true">0{stage + 1}</span><div><p className="ch-eyebrow">{selectedStage.label}</p><h3>{selectedStage.title}</h3><p>{selectedStage.body}</p><Link href={selectedStage.href} className="ch-text-link inline-flex min-h-11 items-center">{selectedStage.action}<ArrowRight size={17} aria-hidden="true" /></Link></div></div></section>
        <section className="ch-toolkit" aria-labelledby="creator-toolkit-title"><div className="ch-section-heading"><div><p className="ch-eyebrow">{copy.toolkitEyebrow}</p><h2 id="creator-toolkit-title" tabIndex={-1}>{copy.toolkitTitle}</h2></div><ArrowDown size={30} aria-hidden="true" /></div><div className="ch-feature-grid">{copy.features.map((feature, index) => { const Icon = FEATURE_ICONS[index]!; return <article className="ch-feature" key={feature.tag}><div className="ch-feature-top"><Icon size={25} strokeWidth={1.5} aria-hidden="true" /><span>{feature.tag}</span></div><h3>{feature.title}</h3><p>{feature.body}</p><Link href={feature.href} className="ch-text-link inline-flex min-h-11 items-center">{feature.action}<ArrowRight size={17} aria-hidden="true" /></Link></article>; })}</div></section>
        <CreatorBrandFilm copy={copy} locale={locale} presentation="link-card" />
        <section className="ch-inspiration" aria-labelledby="creator-inspiration-title"><p className="ch-eyebrow">{copy.inspirationEyebrow}</p><h2 id="creator-inspiration-title">{copy.inspirationTitle}</h2><div className="ch-discovery-grid"><article><figure className="ch-discovery-art"><img src={copy.galleryArt} alt={copy.galleryArtAlt} width={1920} height={1280} loading="lazy" decoding="async" /></figure><div><h3>{copy.galleryTitle}</h3><p>{copy.galleryBody}</p><Link href="/showcase" className="ch-text-link inline-flex min-h-11 items-center">{copy.galleryAction}<ArrowRight size={17} aria-hidden="true" /></Link></div></article><article><figure className="ch-discovery-art"><img src={copy.exploreArt} alt={copy.exploreArtAlt} width={1920} height={1280} loading="lazy" decoding="async" /></figure><div><h3>{copy.exploreTitle}</h3><p>{copy.exploreBody}</p><div className="ch-discovery-links"><Link href="/explore" className="ch-text-link inline-flex min-h-11 items-center">{copy.exploreAction}<ArrowRight size={17} aria-hidden="true" /></Link><Link href="/ranking" className="ch-text-link inline-flex min-h-11 items-center">{copy.ranking}</Link></div></div></article></div></section>
        <section className="ch-faq" aria-labelledby="creator-support-title"><h2 id="creator-support-title" tabIndex={-1}>{copy.faqTitle}</h2><div>{copy.faqs.map((faq) => <details key={faq.q}><summary className="min-h-11">{faq.q}</summary><p>{faq.a}</p></details>)}</div></section>
        <section className="ch-closing" aria-labelledby="creator-closing-title"><p className="ch-eyebrow">{copy.closingEyebrow}</p><h2 id="creator-closing-title" tabIndex={-1}>{copy.closingTitle}</h2><p>{copy.closingNote}</p><Link href="/studio" className="ch-button ch-button--lime min-h-11">{copy.start}<ArrowRight size={19} aria-hidden="true" /></Link><span className="ch-closing-star" aria-hidden="true">✳</span></section>
      </div>
    </div>
  );
}
