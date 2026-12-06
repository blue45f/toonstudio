import { Download, Link2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { ArtBand } from "./ArtBand";
import { RESOURCE_BUTTON } from "./navigation";
import { exerciseSvg, recipeById, RECIPES } from "./recipes";
import { buildRecipesProgressCsv, parseRecipeAmountParam } from "./recipes-progress-csv";
import { LocalSaveNotice } from "./ResourceLayout";
import { downloadText, useCreatorWorkspace } from "./workspace";

import type { Recipe } from "./recipes";

import { Container } from "@/shared/components/container";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { StaggerReveal } from "@/shared/components/stagger-reveal";
import { copyText } from "@/shared/lib/copy-text";

/**
 * 실습 프리뷰 장면 — 문이 열리는 순간을 세 컷으로 그린
 * 실물 일러스트 장면. 캡션의 흐름(문이 열렸다 → 그런데… → 이곳에 네가 왜?)과
 * 같은 장면이라, 슬라이더가 바꾸는 여백·확대·명도·효과선·반응 컷 높이가
 * 도형이 아닌 실제 그림 위에서 읽힌다.
 */
const RECIPE_SCENES: readonly { src: string; alt: string }[] = [
  { src: "/brand/recipe-scenes-20261008/door-closed.webp", alt: "닫힌 문 앞에 선 인물" },
  { src: "/brand/recipe-scenes-20261008/door-opening.webp", alt: "문이 열리며 빛이 새어 나오는 장면" },
  { src: "/brand/recipe-scenes-20261008/door-reunion.webp", alt: "문 앞의 두 인물이 서로를 마주한 장면" },
];

function RecipePreview({ recipe, amount }: { recipe: Recipe; amount: number }) {
  const captions = ["문이 열렸다.", "그런데…", "이곳에 네가 왜?"];
  const [failedScenes, setFailedScenes] = useState<ReadonlySet<number>>(() => new Set());
  return <div className="space-y-3">
    <p className="text-xs text-fg-2">실물 일러스트 장면으로 확인하는 연출 실험 · 실제 작품 원고가 아닌 실습용 장면이에요.</p>
    <div className="mx-auto max-w-md rounded-xl border border-line bg-canvas p-4" aria-label="실습 예시">
      {captions.map((caption, index) => <div key={caption} className="relative overflow-hidden rounded-lg border border-line bg-raised" style={{ marginTop: index ? recipe.id === "scroll" ? amount : 20 : 0, height: index === 2 && recipe.id === "beats" ? amount : 220 }}>
        {!failedScenes.has(index) && (
          <img
            src={RECIPE_SCENES[index].src}
            alt={RECIPE_SCENES[index].alt}
            loading="lazy"
            decoding="async"
            onError={() => setFailedScenes((prev) => new Set(prev).add(index))}
            className="absolute inset-0 h-full w-full object-cover"
            style={{
              transform: recipe.id === "camera" ? `scale(${amount / 100})` : undefined,
              filter: recipe.id === "values" ? `brightness(${amount + 25}%)` : undefined,
            }}
          />
        )}
        {/* eslint-disable shadcn/no-raw-colors -- 효과선은 실물 장면 위에 얹는 연출 데이터라 고정 흰색(#fff)을 쓴다. 장면 명도가 컷마다 달라 테마 토큰으로 바꾸면 어두운 컷에서 선이 묻힌다. 예외 원장: docs/SHADCN_RAW_COLORS_EXCEPTIONS.md */}
        {recipe.id === "motion" && <svg className="absolute inset-0 h-full w-full" viewBox="0 0 320 220" preserveAspectRatio="none" aria-hidden="true" style={{ filter: "drop-shadow(0 0 2px rgba(0,0,0,.45))" }}>
          {Array.from({ length: amount }, (_, line) => <line key={`motion-${line}`} x1="15" x2={95 + line % 3 * 20} y1={12 + line * 11} y2={12 + line * 11} stroke="#ffffff" strokeOpacity="0.9" strokeWidth="2" />)}
        </svg>}
        {/* eslint-enable shadcn/no-raw-colors */}
        <p className="relative m-3 inline-block rounded-2xl border border-line bg-card px-3 py-2 text-sm text-fg shadow-sm" style={{ maxWidth: recipe.id === "dialogue" ? `${amount}ch` : "24ch" }}>{recipe.id === "dialogue" ? "문이 열렸어. 우리가 기다리던 사람이 돌아온 걸까?" : caption}</p>
      </div>)}
    </div>
  </div>;
}
function RecipeLesson({
  recipe,
  amount,
  copyState,
  onAmountChange,
  onCopyLink,
  onExportCsv,
}: {
  recipe: Recipe;
  amount: number;
  copyState: "idle" | "copied" | "failed";
  onAmountChange: (nextAmount: number) => void;
  onCopyLink: () => void;
  onExportCsv: (checkedIds: ReadonlySet<string>) => void;
}) {
  const { workspace, update, error, ready, saving, writable } = useCreatorWorkspace();
  const checkedSet = useMemo(() => new Set(workspace.checks), [workspace.checks]);
  const completeCount = recipe.steps.filter((_, index) => checkedSet.has(`recipe-${recipe.id}-${index}`)).length;
  return <section className="space-y-5 rounded-2xl border border-line bg-panel p-5 sm:p-7">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="text-sm text-accent">{recipe.tag} · 약 {recipe.minutes}분 실습</p>
        <h2 className="mt-2 break-keep text-2xl font-bold">{recipe.title}</h2>
        <p className="mt-3 break-keep leading-7 text-fg-2">{recipe.intro}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={RESOURCE_BUTTON} onClick={onCopyLink}>
          <Link2 size={15} aria-hidden="true" />
          {copyState === "copied" ? "실습 링크 복사됨" : copyState === "failed" ? "주소창에서 복사해 주세요" : "실습 설정 링크 복사"}
        </button>
        <button type="button" className={RESOURCE_BUTTON} onClick={() => onExportCsv(checkedSet)}>
          <Download size={15} aria-hidden="true" />
          전체 실습 체크 CSV
        </button>
      </div>
    </header>
    <div className="grid gap-7 lg:grid-cols-2"><div className="space-y-4">
      <label htmlFor="recipe-amount" className="block font-semibold">{recipe.control}: {amount}</label>
      <input id="recipe-amount" type="range" min={recipe.min} max={recipe.max} value={amount} onChange={(event) => onAmountChange(Number(event.target.value))} className="min-h-11 w-full accent-current" />
      <RecipePreview recipe={recipe} amount={amount} />
    </div><div className="space-y-4"><p className="font-semibold">실습 체크 · {completeCount}/{recipe.steps.length}</p>
      {recipe.steps.map((step, index) => {
        const id = `recipe-${recipe.id}-${index}`;
        return <label key={id} htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line p-4 leading-7">
          <input id={id} type="checkbox" className="mt-1.5 size-5 shrink-0" checked={checkedSet.has(id)} disabled={!ready || !writable || saving} onChange={(event) => { const checked = event.target.checked; void update((value) => ({ ...value, checks: checked ? [...new Set([...value.checks, id])] : value.checks.filter((key) => key !== id) })); }} />
          <span>{index + 1}. {step}</span>
        </label>;
      })}
      <p className="rounded-xl bg-accent-soft p-4 text-sm leading-7">{recipe.tip}</p>
      <button type="button" className={RESOURCE_BUTTON} onClick={() => downloadText(`${recipe.id}-exercise.svg`, exerciseSvg(recipe, amount), "image/svg+xml;charset=utf-8")}>편집 가능한 SVG 실습 시트</button>
      <p className="text-xs leading-6 text-fg-2">SVG는 빈 컷 프레임이에요. 여백·반응 컷 높이만 시트에 반영하며, 다른 슬라이더는 화면 실험용이에요. 스튜디오에 자동으로 프로젝트를 생성하지 않아요.</p>
    </div></div>
    <LocalSaveNotice error={error} writable={writable} saving={saving} />
  </section>;
}

/** 실습별 아트 배정 — 연출 주제의 무드 신호일 뿐 실습 데이터가 아니다. */
const RECIPE_ART: Readonly<Record<string, string>> = {
  scroll: "storyboard",
  dialogue: "character-blue",
  camera: "hero",
  values: "canvas-noir",
  motion: "project-crimson",
  beats: "project-romance",
};

/**
 * 실습 목차 — 여섯 실습을 첫 화면에서 펼쳐 보여 고르게 한다.
 * 선택은 지금까지와 같은 ?lesson= 딥링크가 소유하고, 카드가 드롭다운을 대신한다.
 */
function RecipeIndex({ current, onSelect }: { current: Recipe; onSelect: (id: string) => void }) {
  return <section aria-labelledby="recipe-index-title" className="space-y-4">
    <div>
      <h2 id="recipe-index-title" className="break-keep text-xl font-bold">실습 고르기</h2>
      <p className="mt-1.5 text-sm leading-6 text-fg-2">여섯 가지 연출 실험 중 하나를 고르면 아래에서 바로 시작해요. 실습 체크는 이 브라우저에 저장돼요.</p>
    </div>
    <StaggerReveal className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" itemClassName="h-full">
      {RECIPES.map((item) => {
        const selected = item.id === current.id;
        return <button
          key={item.id}
          type="button"
          onClick={() => onSelect(item.id)}
          aria-pressed={selected}
          className={`fx-press flex h-full flex-col overflow-hidden rounded-2xl border p-5 text-left ${selected ? "border-accent bg-accent-soft" : "border-line bg-panel hover:bg-raised"}`}
        >
          <ArtBand art={RECIPE_ART[item.id] ?? "storyboard"} glyph={item.title.charAt(0)} className="-mx-5 -mt-5 mb-3 aspect-[2/1] self-stretch rounded-t-2xl" />
          <span className="text-xs font-semibold text-accent">{item.tag} · 약 {item.minutes}분</span>
          <span className="mt-2 break-keep font-bold leading-6">{item.title}</span>
          <span className="mt-2 line-clamp-3 text-sm leading-6 text-fg-2">{item.intro}</span>
          <span className="mt-4 text-sm font-semibold">{selected ? "지금 실습 중" : "이 실습 열기 →"}</span>
        </button>;
      })}
    </StaggerReveal>
  </section>;
}

export function RecipesPage() {
  const [params, setParams] = useSearchParams();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimerRef = useRef<number | null>(null);
  const recipe = recipeById(params.get("lesson"));
  const amount = parseRecipeAmountParam(params.get("amount"), recipe);
  const minutes = RECIPES.map((item) => item.minutes);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const selectLesson = (id: string) => {
    setCopyState("idle");
    setParams({ lesson: id });
  };

  const updateAmount = (nextAmount: number) => {
    const clamped = parseRecipeAmountParam(String(nextAmount), recipe);
    setCopyState("idle");
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (clamped === recipe.initial) next.delete("amount");
      else next.set("amount", String(clamped));
      return next;
    }, { replace: true });
  };

  const copyLessonLink = async () => {
    const suffix = params.toString();
    const url = `${window.location.origin}/learn/recipes${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopyState(ok ? "copied" : "failed");
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyState("idle"), 2400);
  };

  const exportProgressCsv = (checkedIds: ReadonlySet<string>) => {
    downloadText(
      "toonstudio-webtoon-recipes-progress.csv",
      buildRecipesProgressCsv(RECIPES, checkedIds, { id: recipe.id, amount }),
      "text/csv;charset=utf-8",
    );
  };

  return <Container size="wide" className="py-7 sm:py-10 lg:py-12">
    <CampusObjectSource objects={RECIPES.map((item) => ({
      id: item.id,
      title: item.title,
      href: `/learn/recipes?${new URLSearchParams({ lesson: item.id })}`,
      kind: "recipe",
      exposure: "public",
    }))} />
    <div className="space-y-8">
      <header className="rounded-3xl border border-line bg-panel p-6 sm:p-8">
        <p className="eyebrow text-accent">배우기 · 실습 레시피</p>
        <h1 className="mt-2 max-w-3xl break-keep text-3xl font-bold tracking-tight sm:text-4xl">웹툰 제작 레시피</h1>
        <p className="mt-3 max-w-3xl break-keep leading-7 text-fg-2">설명을 읽고 끝내지 말고, 값을 바꾸어 차이를 확인하세요. 여섯 개의 자체 제작 실습과 편집 가능한 컷 시트를 제공해요.</p>
        <p className="mt-2.5 text-sm font-semibold text-fg-2">실습 {RECIPES.length}종 · 각 {Math.min(...minutes)}~{Math.max(...minutes)}분 · 슬라이더 실험 + 실습 체크</p>
      </header>
      <RecipeIndex current={recipe} onSelect={selectLesson} />
      <RecipeLesson
        key={recipe.id}
        recipe={recipe}
        amount={amount}
        copyState={copyState}
        onAmountChange={updateAmount}
        onCopyLink={() => void copyLessonLink()}
        onExportCsv={exportProgressCsv}
      />
    </div>
  </Container>;
}
