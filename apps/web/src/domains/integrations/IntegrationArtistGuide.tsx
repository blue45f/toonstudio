import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clapperboard,
  Copy,
  Image as Picture,
  KeyRound,
  PanelsTopLeft,
  ShieldCheck,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { useTaskScreen } from "@/shared/components/use-task-screen";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useSaveData } from "@/shared/lib/use-save-data";

import { GoogleAiUltraEcosystemHub } from "./GoogleAiUltraEcosystemHub";
import { useIntegrationCopy } from "./integration-center-i18n";

const destinations = {
  flow: "https://labs.google/fx/tools/flow",
  activity: "https://one.google.com/ai/activity",
  images: "https://support.google.com/flow/answer/16729550#imagequotas",
  video: "https://support.google.com/flow/answer/16526234",
  studio: "https://aistudio.google.com/",
  plans: "https://ai.google.dev/gemini-api/docs/google-ai-plans",
  prices: "https://ai.google.dev/gemini-api/docs/pricing",
  usage: "https://aistudio.google.com/usage",
  billing: "https://aistudio.google.com/billing",
  limits: "https://aistudio.google.com/rate-limit?timeRange=last-28-days",
} as const;

const scenes = [
  { id: "backdrop", icon: Picture, art: "sunset", title: "backdropTitle", alt: "backdropAlt",
    hint: "backdropHint", prompt: "backdropPrompt", service: "Google Flow" },
  { id: "board", icon: PanelsTopLeft, art: "storyboard", title: "boardTitle", alt: "boardAlt",
    hint: "boardHint", prompt: "boardPrompt", service: "Google AI Studio" },
  { id: "motion", icon: Clapperboard, art: "chase", title: "motionTitle", alt: "motionAlt",
    hint: "motionHint", prompt: "motionPrompt", service: "Google Flow" },
] as const;
type Scene = typeof scenes[number];

function OfficialLink({ to, children, primary = false }: {
  to: keyof typeof destinations;
  children: ReactNode;
  primary?: boolean;
}) {
  const text = useIntegrationCopy();
  return (
    <a href={destinations[to]} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
      className={primary ? "integration-guide-primary" : "integration-guide-link"}>
      {children}
      <ArrowUpRight size={16} aria-hidden />
      <span className="sr-only"> ({text("newTab")})</span>
    </a>
  );
}

function splitLeadSentence(copy: string): { lead: string; rest: string } {
  const splitAt = copy.indexOf(". ");
  if (splitAt === -1) return { lead: copy, rest: "" };
  return { lead: copy.slice(0, splitAt + 1), rest: copy.slice(splitAt + 2) };
}

function PromptSample({ prompt }: { prompt: string }) {
  const text = useIntegrationCopy();
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const [copied, setCopied] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState(false);

  const handleCopy = async () => {
    const ok = await copyText(prompt);
    setCopied(ok);
    if (!ok) setExpanded(true);
  };

  return (
    <div className="integration-guide-sample">
      <div className="integration-guide-copy">
        <strong>{text("sample")}</strong>
        <button type="button" onClick={handleCopy}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          <span aria-live="polite">{text(copied ? "copied" : "copy")}</span>
        </button>
      </div>
      {copied === false && <p role="status">{text("manualCopy")}</p>}
      <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>
          {ko ? "예시 원문 보기" : "View sample prompt"}
          <ChevronDown size={18} aria-hidden />
        </summary>
        <p>{prompt}</p>
      </details>
    </div>
  );
}

// 공개 한도만 보여 준다. 선택한 작업이나 요금제에서 개인 잔액을 계산하지 않는다.
function Allowance({ task, extraNote }: { task: Scene["id"]; extraNote?: string }) {
  const text = useIntegrationCopy();
  const isStudio = task === "board";
  const isImage = task === "backdrop";
  return (
    <details className="integration-guide-limits">
      <summary>
        {text(isStudio ? "webLimits" : isImage ? "imageLimits" : "videoLimits")}
        <ChevronDown size={18} aria-hidden />
      </summary>
      <p>{text(isStudio ? "webRule" : isImage ? "imageRule" : "videoRule")}</p>
      {extraNote && <p>{extraNote}</p>}
      {isImage && (
        <table aria-label={text("imageLimits")}>
          <thead><tr><th scope="col">{text("tier")}</th><th scope="col">1K</th><th scope="col">2K</th></tr></thead>
          <tbody>
            <tr><th scope="row">{text("free")}</th><td>20</td><td>{text("unavailable")}</td></tr>
            <tr><th scope="row">Plus · Pro</th><td>150</td><td>75</td></tr>
            <tr><th scope="row">Ultra</th><td>600</td><td>300</td></tr>
          </tbody>
        </table>
      )}
      {task === "motion" && (
        <table aria-label={text("videoLimits")}>
          <thead><tr><th scope="col">{text("tier")}</th><th scope="col">{text("monthly")}</th></tr></thead>
          <tbody>
            <tr><th scope="row">Plus</th><td>200</td></tr>
            <tr><th scope="row">Pro</th><td>1,000</td></tr>
            <tr><th scope="row">Ultra 5×</th><td>10,000</td></tr>
            <tr><th scope="row">Ultra 20×</th><td>25,000</td></tr>
          </tbody>
        </table>
      )}
      <div className="integration-guide-sources">
        <span>{text("checkDate")}</span>
        <OfficialLink to={isStudio ? "prices" : isImage ? "images" : "video"}>
          {text(isStudio ? "prices" : "source")}
        </OfficialLink>
      </div>
    </details>
  );
}

export function IntegrationArtistGuide({ status }: { status: ReactNode }) {
  const text = useIntegrationCopy();
  const saveData = useSaveData();
  const { activeScreen, navigateScreen } = useTaskScreen({
    ids: scenes.map(({ id }) => id), defaultScreen: "backdrop", param: "scene",
  });
  const scene = scenes.find(({ id }) => id === activeScreen) ?? scenes[0];
  const studio = scene.id === "board";
  const prompt = text(scene.prompt);
  const art = "/brand/ink-tide/" + scene.art;
  const privacy = splitLeadSentence(text("privacy"));
  const hint = splitLeadSentence(text(scene.hint));
  const safety = splitLeadSentence(text("safetyRule"));
  const extraAllowanceNote = [hint.rest, text(studio ? "studioWhere" : "flowWhere")].filter(Boolean).join(" ");
  return (
    <>
      <section className="integration-guide" aria-labelledby="integration-google-title">
        <div className="integration-guide-head">
          <div>
            <h2 id="integration-google-title">{text("external")}</h2>
            <p>{privacy.rest || privacy.lead}</p>
          </div>
          <div role="group" aria-label={text("choose")} className="integration-guide-picker">
            {scenes.map((item) => (
              <button type="button" key={item.id} aria-pressed={scene.id === item.id}
                aria-controls="integration-google-scene" onClick={() => { if (scene.id !== item.id) navigateScreen(item.id); }}>
                <item.icon size={18} aria-hidden />
                <span>{text(item.id)}<small>{item.service.replace(/^Google /u, "")}</small></span>
              </button>
            ))}
          </div>
        </div>
        <div className="integration-guide-scene" id="integration-google-scene">
          <picture>
            <source media="(max-width: 480px)" srcSet={art + "-small.jpg"} />
            <img src={art + "-small.jpg"} srcSet={saveData ? undefined : art + "-small.jpg 768w, " + art + ".jpg 1536w"}
              sizes="(min-width: 82rem) 34rem, (min-width: 54rem) 44vw, 94vw"
              width={768} height={512} alt={text(scene.alt)} decoding="async" />
          </picture>
          <div className="integration-guide-action">
            <div aria-live="polite" aria-atomic="true">
              <strong>{scene.service}</strong>
              <h3>{text(scene.title)}</h3>
              <p>{hint.lead}</p>
            </div>
            <div className="integration-guide-links">
              <OfficialLink to={studio ? "studio" : "flow"} primary>
                {text(studio ? "studioOpen" : "flowOpen")}
              </OfficialLink>
              <OfficialLink to={studio ? "plans" : "activity"}>
                {text(studio ? "plans" : "activity")}
              </OfficialLink>
            </div>
            <Allowance key={scene.id} task={scene.id} extraNote={extraAllowanceNote} />
          </div>
          <PromptSample key={prompt} prompt={prompt} />
        </div>
      </section>
      <div className="integration-guide-account">
        <section aria-label={text("summary")}>
          <h2>{text("localStatus")}</h2>
          {status}
        </section>
        <div>
          <h2><ShieldCheck size={18} aria-hidden /> {text("safety")}</h2>
          <p>{safety.lead}</p>
          <details>
            <summary><KeyRound size={17} aria-hidden /> {text("keyDetails")}<ChevronDown size={18} aria-hidden /></summary>
            {safety.rest && <p>{safety.rest}</p>}
            <p>{text("privateKey")}</p>
            <div className="integration-guide-links">
              <Link to="/settings/api-keys" className="integration-guide-link">{text("keys")}</Link>
              <OfficialLink to="usage">{text("usage")}</OfficialLink>
              <OfficialLink to="limits">{text("apiLimits")}</OfficialLink>
              <OfficialLink to="billing">{text("billing")}</OfficialLink>
            </div>
          </details>
        </div>
      </div>
      <GoogleAiUltraEcosystemHub />
    </>
  );
}
