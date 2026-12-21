import { ChevronDown, Download, Link2 } from "lucide-react";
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

/** 문이 열리는 순간을 세 컷으로 그린 실물 일러스트 — 슬라이더 변화를 그림 위에서 바로 확인한다. */
const RECIPE_SCENES: readonly { src: string; alt: string }[] = [
  { src: "/brand/recipe-scenes-20261008/door-closed.webp", alt: "닫힌 문 앞에 선 인물" },
  { src: "/brand/recipe-scenes-20261008/door-opening.webp", alt: "문이 열리며 빛이 새어 나오는 장면" },
  { src: "/brand/recipe-scenes-20261008/door-reunion.webp", alt: "문 앞의 두 인물이 서로를 마주한 장면" },
];

/** 실습별 1줄 핵심 목표(<= 36자) — 상세 설명과 팁은 <details>로 접어 시선을 프리뷰에 모은다. */
const RECIPE_MICRO_GOALS: Readonly<Record<string, string>> = {
  scroll: "반응 컷 앞 여백을 늘려 긴장 속도를 비교해요.",
  dialogue: "한 줄 글자 수를 조절해 말풍선 호흡을 맞춰요.",
  camera: "인물 확대 비율에 따른 배경·감정 비중을 봐요.",
  values: "배경 밝기를 바꿔 주인공 실루엣 분리를 확인해요.",
  motion: "효과선 수를 조절해 동작 방향과 가독성을 맞춰요.",
  beats: "마지막 반응 컷 높이로 여운과 다음 질문을 만들어요.",
};

/** 실습별 아트 배정 — 연출 주제의 무드 신호일 뿐 실습 데이터가 아니다. */
const RECIPE_ART: Readonly<Record<string, string>> = {
  scroll: "storyboard", dialogue: "character-blue", camera: "hero",
  values: "canvas-noir", motion: "project-crimson", beats: "project-romance",
};

function RecipePreview({ recipe, amount }: { recipe: Recipe; amount: number }) {
  const captions = ["문이 열렸다.", "그런데…", "이곳에 네가 왜?"];
  const [failedScenes, setFailedScenes] = useState<ReadonlySet<number>>(() => new Set());
  return (
    <div className="space-y-2.5">
      <p className="text-xs text-fg-2 [word-break:keep-all]">실물 3컷에서 슬라이더 변화를 바로 확인해요.</p>
      <div className="mx-auto max-w-md rounded-2xl border border-line bg-canvas p-3.5 sm:p-4" aria-label="실습 예시">
        {captions.map((caption, index) => (
          <div
            key={caption}
            className="relative overflow-hidden rounded-xl border border-line bg-raised"
            style={{ marginTop: index ? (recipe.id === "scroll" ? amount : 20) : 0, height: index === 2 && recipe.id === "beats" ? amount : 220 }}
          >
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
            {recipe.id === "motion" && (
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 320 220" preserveAspectRatio="none" aria-hidden="true" style={{ filter: "drop-shadow(0 0 2px rgba(0,0,0,.45))" }}>
                {Array.from({ length: amount }, (_, line) => <line key={`motion-${line}`} x1="15" x2={95 + (line % 3) * 20} y1={12 + line * 11} y2={12 + line * 11} stroke="#ffffff" strokeOpacity="0.9" strokeWidth="2" />)}
              </svg>
            )}
            {/* eslint-enable shadcn/no-raw-colors */}
            <p className="relative m-3 inline-block rounded-2xl border border-line bg-card px-3 py-2 text-sm text-fg shadow-sm [word-break:keep-all]" style={{ maxWidth: recipe.id === "dialogue" ? `${amount}ch` : "24ch" }}>
              {recipe.id === "dialogue" ? "문이 열렸어. 우리가 기다리던 사람이 돌아온 걸까?" : caption}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function RecipeLesson({ recipe, amount, copyState, onAmountChange, onCopyLink, onExportCsv }: {
  recipe: Recipe; amount: number; copyState: "idle" | "copied" | "failed";
  onAmountChange: (nextAmount: number) => void; onCopyLink: () => void; onExportCsv: (checkedIds: ReadonlySet<string>) => void;
}) {
  const { workspace, update, error, ready, saving, writable } = useCreatorWorkspace();
  const checkedSet = useMemo(() => new Set(workspace.checks), [workspace.checks]);
  const completeCount = recipe.steps.filter((_, index) => checkedSet.has(`recipe-${recipe.id}-${index}`)).length;

  return (
    <section className="space-y-5 rounded-3xl border border-line bg-panel p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">{recipe.tag}</span>
            <span className="text-xs font-semibold text-fg-2 tabular-nums">약 {recipe.minutes}분 실습</span>
          </div>
          <h2 className="mt-1.5 text-2xl font-bold [text-wrap:balance] [word-break:keep-all]">{recipe.title}</h2>
          <p className="mt-1 text-sm text-fg-2 [word-break:keep-all]">{RECIPE_MICRO_GOALS[recipe.id] ?? recipe.intro}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={RESOURCE_BUTTON} onClick={onCopyLink}>
            <Link2 size={15} className="mr-1.5" aria-hidden="true" />
            {copyState === "copied" ? "실습 링크 복사됨" : copyState === "failed" ? "주소창에서 복사해 주세요" : "실습 설정 링크 복사"}
          </button>
          <button type="button" className={RESOURCE_BUTTON} onClick={() => onExportCsv(checkedSet)}>
            <Download size={15} className="mr-1.5" aria-hidden="true" />전체 실습 체크 CSV
          </button>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.85fr)]">
        <div className="space-y-4">
          <div className="rounded-2xl border border-line bg-canvas p-4">
            <label htmlFor="recipe-amount" className="block text-sm font-bold text-fg tabular-nums [word-break:keep-all]">{recipe.control}: {amount}</label>
            <input id="recipe-amount" type="range" min={recipe.min} max={recipe.max} value={amount} onChange={(event) => onAmountChange(Number(event.target.value))} className="mt-1 min-h-11 w-full cursor-pointer accent-current" />
            <div className="flex items-center justify-between text-xs text-fg-3 tabular-nums">
              <span>{recipe.min}</span><span>기본 {recipe.initial}</span><span>{recipe.max}</span>
            </div>
          </div>
          <RecipePreview recipe={recipe} amount={amount} />
        </div>

        <aside className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold tabular-nums">실습 체크 · {completeCount}/{recipe.steps.length}</p>
            <span className="rounded-full bg-raised px-2.5 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">{Math.round((completeCount / recipe.steps.length) * 100)}%</span>
          </div>
          <div className="space-y-2">
            {recipe.steps.map((step, index) => {
              const id = `recipe-${recipe.id}-${index}`;
              return (
                <label key={id} htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line bg-canvas p-3 text-sm leading-6 transition-colors hover:border-accent/40 [word-break:keep-all]">
                  <input
                    id={id}
                    type="checkbox"
                    className="mt-1 size-5 shrink-0"
                    checked={checkedSet.has(id)}
                    disabled={!ready || !writable || saving}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      void update((value) => ({ ...value, checks: checked ? [...new Set([...value.checks, id])] : value.checks.filter((key) => key !== id) }));
                    }}
                  />
                  <span>{index + 1}. {step}</span>
                </label>
              );
            })}
          </div>
          <button type="button" className={`${RESOURCE_BUTTON} w-full`} onClick={() => downloadText(`${recipe.id}-exercise.svg`, exerciseSvg(recipe, amount), "image/svg+xml;charset=utf-8")}>
            편집 가능한 SVG 실습 시트
          </button>
          <details className="group rounded-2xl border border-line bg-canvas px-3.5 py-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-fg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
              <span>연출 팁 · SVG 시트 안내 보기</span>
              <ChevronDown size={15} className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <div className="space-y-2.5 border-t border-line pt-3 pb-2 text-xs leading-6 text-fg-2 [word-break:keep-all]">
              <p>{recipe.intro}</p>
              <p className="rounded-xl bg-accent-soft p-3 text-fg">{recipe.tip}</p>
              <p>SVG는 빈 컷 프레임이며 여백·반응 컷 높이만 반영해요. 스튜디오 프로젝트를 자동 생성하지 않아요.</p>
            </div>
          </details>
        </aside>
      </div>
      <LocalSaveNotice error={error} writable={writable} saving={saving} />
    </section>
  );
}

/** 실습 목차 — 여섯 실습을 16:9 비주얼 스트립으로 한눈에 고르게 하며, 선택은 ?lesson= 딥링크가 소유한다. */
function RecipeIndex({ current, onSelect }: { current: Recipe; onSelect: (id: string) => void }) {
  return (
    <section aria-labelledby="recipe-index-title" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="recipe-index-title" className="text-lg font-bold [word-break:keep-all]">실습 고르기</h2>
        <p className="text-xs text-fg-2 [word-break:keep-all]">카드를 눌러 3컷 프리뷰와 슬라이더를 바로 전환해요.</p>
      </div>
      <StaggerReveal className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6" itemClassName="h-full">
        {RECIPES.map((item) => {
          const selected = item.id === current.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-pressed={selected}
              className={`fx-press flex h-full min-h-11 flex-col overflow-hidden rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${selected ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/40 hover:bg-raised"}`}
            >
              <ArtBand art={RECIPE_ART[item.id] ?? "storyboard"} glyph={item.title.charAt(0)} className="mb-2.5 aspect-video w-full rounded-xl" />
              <span className="text-xs font-semibold text-accent tabular-nums">{item.tag} · {item.minutes}분</span>
              <span className="mt-1 text-sm font-bold leading-5 [word-break:keep-all]">{item.title}</span>
              <span className="mt-auto pt-2 text-xs font-semibold text-fg-2">{selected ? "실습 중" : "열기 →"}</span>
            </button>
          );
        })}
      </StaggerReveal>
    </section>
  );
}

export function RecipesPage() {
  const [params, setParams] = useSearchParams();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimerRef = useRef<number | null>(null);
  const recipe = recipeById(params.get("lesson"));
  const amount = parseRecipeAmountParam(params.get("amount"), recipe);
  const minutes = RECIPES.map((item) => item.minutes);

  useEffect(() => () => { if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current); }, []);

  const selectLesson = (id: string) => { setCopyState("idle"); setParams({ lesson: id }); };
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
    const ok = await copyText(`${window.location.origin}/learn/recipes${suffix ? `?${suffix}` : ""}`);
    setCopyState(ok ? "copied" : "failed");
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyState("idle"), 2400);
  };
  const exportProgressCsv = (checkedIds: ReadonlySet<string>) => {
    downloadText("toonstudio-webtoon-recipes-progress.csv", buildRecipesProgressCsv(RECIPES, checkedIds, { id: recipe.id, amount }), "text/csv;charset=utf-8");
  };

  return (
    <Container size="wide" className="py-6 sm:py-8 lg:py-10">
      <CampusObjectSource objects={RECIPES.map((item) => ({ id: item.id, title: item.title, href: `/learn/recipes?${new URLSearchParams({ lesson: item.id })}`, kind: "recipe", exposure: "public" }))} />
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-line bg-panel p-5 sm:p-6">
          <div>
            <p className="eyebrow text-accent">배우기 · 실습 레시피</p>
            <h1 className="mt-1.5 text-3xl font-bold tracking-tight [word-break:keep-all] sm:text-4xl">웹툰 제작 레시피</h1>
            <p className="mt-1.5 text-sm text-fg-2 [word-break:keep-all]">값을 바꾸어 차이를 확인하세요.</p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold text-fg-2 tabular-nums">
            <span className="rounded-full border border-line bg-canvas px-3 py-1.5">실습 {RECIPES.length}종</span>
            <span className="rounded-full border border-line bg-canvas px-3 py-1.5">각 {Math.min(...minutes)}~{Math.max(...minutes)}분</span>
            <span className="rounded-full border border-line bg-canvas px-3 py-1.5">3컷 슬라이더 실험</span>
          </div>
        </header>
        <RecipeIndex current={recipe} onSelect={selectLesson} />
        <RecipeLesson key={recipe.id} recipe={recipe} amount={amount} copyState={copyState} onAmountChange={updateAmount} onCopyLink={() => void copyLessonLink()} onExportCsv={exportProgressCsv} />
      </div>
    </Container>
  );
}
