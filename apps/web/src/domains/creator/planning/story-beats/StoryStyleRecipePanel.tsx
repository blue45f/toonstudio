import { useId, useMemo, useState } from "react";
import { useUserAi } from "@/shared/ai/user-ai-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getLang } from "@/shared/lib/i18n";
import { STYLE_TRAITS } from "../../ai/studio-drawing-style-model";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyImageFingerprint } from "./story-image-generation";
import { storyStyleAnalysisRoutes } from "./story-style-analysis";
import type { StoryStyleDocumentChange } from "./story-style-recipe";
import { useStoryStyleRecipe } from "./use-story-style-recipe";
import { useStoryStyleAuth } from "./use-story-style-auth";

interface Props {
  readonly document: PlotrDocumentState;
  readonly onChange: StoryStyleDocumentChange;
  readonly readCurrent?: () => PlotrDocumentState;
  readonly disabled?: boolean;
}
const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
const FIELD = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2 text-sm text-fg";

function StoryStyleRecipeFields(props: Props) {
  const bt = useBilingual("studio.story.styleRecipes");
  const { actorId, authRevision } = useStoryStyleAuth();
  const snapshot = useUserAi();
  const id = useId();
  const routes = useMemo(() => storyStyleAnalysisRoutes(snapshot.configuration), [snapshot.configuration]);
  const [selectedRouteId, setSelectedRouteId] = useState("");
  const route = routes.find((item) => item.routeId === selectedRouteId) ?? routes[0];
  const [consent, setConsent] = useState<string | null>(null);
  const refs = useMemo(() => props.document.artStyle.referenceImages ?? [], [props.document.artStyle.referenceImages]);
  const consentKey = useMemo(() => storyImageFingerprint([actorId, authRevision, snapshot.revision, props.document.projectId, refs, route?.routeId]), [actorId, authRevision, snapshot.revision, props.document.projectId, refs, route?.routeId]);
  const model = useStoryStyleRecipe({ ...props, actorId, authRevision, revision: snapshot.revision, language: getLang() === "en" ? "en" : "ko" });
  const locked = props.disabled || model.busy !== null;
  const traitLabels = {
    line: bt("선", "Line"), figure: bt("인물 비례", "Figure proportions"), color: bt("채색과 명암", "Color and shading"),
    texture: bt("질감", "Texture"), background: bt("배경과 효과", "Background and effects"),
  };
  return <div className="min-w-0 space-y-3 pt-3" data-testid="story-style-analysis-panel">
    <p className="text-xs leading-5 text-fg-2">{bt("위의 실제 참조 1~3장을 함께 분석해요. 전송용 사본만 흰 바탕 JPEG·최대 384px로 준비하며 프로젝트 원본은 그대로 유지해요. 인물 정체성과 구도는 화풍 특징에 포함하지 않아요.", "Analyze one to three actual references above together. Only transmission copies use white-background JPEG up to 384 px; project originals stay intact. Character identity and composition are excluded from the style recipe.")}</p>
    <label className="block text-xs font-semibold" htmlFor={`${id}-route`}>{bt("화풍 분석 AI 연결", "Style analysis AI connection")}
      <select id={`${id}-route`} className={FIELD} value={route?.routeId ?? ""} disabled={locked || !routes.length} onChange={(event) => { setSelectedRouteId(event.target.value); setConsent(null); }}>
        {!routes.length && <option value="">{bt("연결한 멀티모달 AI 없음", "No multimodal AI connection")}</option>}
        {routes.map((item) => <option key={item.routeId} value={item.routeId}>{item.label} · {item.textModel}</option>)}
      </select>
    </label>
    {!routes.length ? <p className="text-xs leading-5 text-fg-2">{bt("통합 AI 설정에서 Gemini 또는 이미지를 읽을 수 있는 개인 BYOK 모델을 연결해 주세요.", "Connect Gemini or a personal BYOK model that can read images in unified AI settings.")} <a href="/settings/ai" className="inline-flex min-h-11 items-center underline">{bt("AI 설정 열기", "Open AI settings")}</a></p> : <p className="break-words text-xs leading-5 text-fg-2">{route?.costPolicy === "user-funded-byok"
      ? bt("선택한 개인 키의 공급자 요금이 발생할 수 있어요. 정확한 비용은 공급자 사용량에서 확인해 주세요.", "The selected personal key may incur provider charges. Check provider usage for the exact cost.")
      : bt("선택한 Gemini 무료 티어의 한도와 데이터 처리 약관이 적용돼요. 한도 초과·실패 때 다른 유료 연결로 자동 전환하지 않아요.", "The selected Gemini free tier's limits and data terms apply. A limit or failure does not switch automatically to a paid connection.")}</p>}
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs leading-5" htmlFor={`${id}-consent`}>
      <input id={`${id}-consent`} type="checkbox" className="h-5 w-5 shrink-0 accent-accent" disabled={locked || !route} checked={consent === consentKey} onChange={(event) => setConsent(event.target.checked ? consentKey : null)} />
      {bt("참조 사본 전송과 선택한 연결의 비용·데이터 조건을 확인했어요.", "I confirm sending reference copies and the selected connection's cost and data terms.")}
    </label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={locked || !route || !refs.length || consent !== consentKey} onClick={() => { if (route) void model.analyze(route.routeId, consent === consentKey); }}>{model.busy === "analysis" ? bt("화풍 분석 중…", "Analyzing style…") : bt("참조 화풍 AI 분석", "Analyze reference style with AI")}</button>
      {model.busy && <button type="button" className={BUTTON} onClick={model.cancel}>{bt("화풍 작업 중단", "Stop style operation")}</button>}
    </div>
    {model.preview && <section data-testid="story-style-recipe-preview" aria-label={bt("화풍 특징 미리보기", "Style trait preview")} className="min-w-0 space-y-2 rounded-lg border border-line bg-card p-3">
      <h5 className="text-sm font-semibold">{model.preview.origin === "analysis" ? bt("분석한 화풍 특징", "Analyzed style traits") : bt("보관함에서 가져온 특징 설명", "Trait recipe from the library")}</h5>
      <label className="block text-xs" htmlFor={`${id}-name`}>{bt("저장할 화풍 이름", "Style name to save")}<input id={`${id}-name`} className={FIELD} value={model.preview.recipe.name} disabled={locked} maxLength={48} onChange={(event) => model.changeName(event.target.value)} /></label>
      <dl className="space-y-2 text-xs leading-5">{STYLE_TRAITS.map((key) => <div key={key} className="min-w-0"><dt className="font-semibold">{traitLabels[key]}</dt><dd className="break-words text-fg-2">{model.preview?.recipe[key] || bt("지정하지 않음", "Unspecified")}</dd></div>)}</dl>
      {model.preview.recipe.visualProfile && <p className="text-xs leading-5 text-fg-2">{bt("생성 지시용 추정 수치", "Estimated generation guidance")}: {bt("선 굵기", "Line weight")} {model.preview.recipe.visualProfile.lineWeight} · {bt("질감", "Grain")} {model.preview.recipe.visualProfile.textureGrain}</p>}
      {model.preview.receipt && <><p className="break-words text-xs text-fg-2">{model.preview.receipt.provider} · {model.preview.receipt.model}</p><ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-fg-2">{model.preview.receipt.limitations.map((note, index) => <li key={index}>{note}</li>)}</ul></>}
      <p className="text-xs leading-5 text-fg-2">{bt("작품에 적용해도 기존 이미지는 다시 그리지 않아요. 현재 프로젝트 참조 이미지는 유지해요. 보관함에는 특징 설명만 저장하며 참조 이미지는 포함하지 않아요.", "Applying a recipe does not redraw existing images. Current project references stay in place. The library stores only the trait recipe, without reference images.")}</p>
      <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={locked || !model.preview.recipe.name.trim()} onClick={() => void model.apply()}>{bt("확인한 특징을 작품에 적용", "Apply reviewed traits to this project")}</button><button type="button" className={BUTTON} disabled={locked || !model.preview.recipe.name.trim()} onClick={() => void model.save()}>{bt("공용 화풍 보관함에 사본 저장", "Save a copy to the shared style library")}</button></div>
    </section>}
    <section data-testid="story-style-library" aria-label={bt("공용 화풍 보관함", "Shared style library")} className="space-y-2 border-t border-line pt-3">
      <h5 className="text-sm font-semibold">{bt("다른 프로젝트와 함께 쓰는 화풍", "Styles shared across projects")}</h5>
      <p className="text-xs leading-5 text-fg-2">{actorId ? bt("이 계정의 현재 기기에 저장해요. 다른 계정의 보관함은 표시하지 않아요.", "Saved on this device for this account. Other accounts' libraries are not shown.") : bt("로그인 전 기기 보관함이에요. 로그인한 계정의 보관함과 분리돼요.", "This is the signed-out device library. It is separate from signed-in accounts.")}</p>
      {model.library.phase === "loading" ? <p role="status" className="text-xs text-fg-2">{bt("화풍 보관함을 불러오는 중…", "Loading the style library…")}</p> : model.library.phase === "failed" ? <p role="alert" className="text-xs text-fg-2">{model.library.error}</p> : model.library.entries.length ? <ul className="max-h-56 space-y-2 overflow-y-auto">{model.library.entries.map((entry) => <li key={entry.id} className="flex min-w-0 flex-wrap items-center gap-2"><span className="min-w-0 flex-1 break-words text-xs">{entry.recipe.name}</span><button type="button" className={BUTTON} disabled={locked} onClick={() => model.selectSaved(entry)} aria-label={bt(`${entry.recipe.name} 특징 설명 가져오기`, `Import the ${entry.recipe.name} trait recipe`)}>{bt("특징 설명 가져오기", "Import trait recipe")}</button></li>)}</ul> : <p className="text-xs text-fg-2">{bt("저장한 화풍 특징이 없어요.", "No style recipes have been saved.")}</p>}
      <button type="button" className={BUTTON} disabled={locked || model.library.phase === "loading"} onClick={model.reloadLibrary}>{bt("화풍 보관함 다시 읽기", "Reload style library")}</button>
    </section>
    {model.message && <p role={model.message.error ? "alert" : "status"} className="break-words text-xs leading-5 text-fg-2">{model.message.text}</p>}
  </div>;
}
export function StoryStyleRecipePanel(props: Props) {
  const bt = useBilingual("studio.story.styleRecipes");
  const [opened, setOpened] = useState(false);
  return <details className="min-w-0 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
    <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold">{bt("AI 화풍 분석 · 공용 보관함", "AI style analysis and shared library")}</summary>
    {opened && <StoryStyleRecipeFields {...props} />}
  </details>;
}
