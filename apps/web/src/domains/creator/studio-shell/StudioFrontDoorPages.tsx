/**
 * 스튜디오 진입 페이지 모음 중 실제로 라우트가 쓰는 가져오기·소재 페이지만 남긴 파일.
 * 과거 이 파일에 함께 있던 홈(StudioHomePage)과 새 작품(StudioNewPage) 표면은
 * 프로젝트 라이브러리+로비(/studio)와 통합 새 작품 화면(/studio/new)으로 단일화되면서
 * 라우트 연결이 없는 중복 표면이라 2026-10-02에 제거했다. 딥링크는 두 표면 모두
 * 원래 라우트에 연결된 적이 없어 영향이 없다.
 */
import { ChevronRight, FolderOpen, Store } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { Container } from "@/shared/components/section";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import {
  CREATOR_ESSENTIALS,
  ESSENTIALS_KINDS,
  type CreatorEssential,
} from "./creator-essentials/creator-essentials-catalog";
import { RecoverableActionNotice, StudioTaskFlow, type StudioTaskFlowStep } from "./StudioTaskFlow";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioFrontDoorPages", ko, en);

type FrontDoorPicture = Readonly<{
  href: string;
  scene: SceneId;
  ko: string;
  en: string;
  detailKo: string;
  detailEn: string;
}>;

const ASSET_PICTURES: readonly FrontDoorPicture[] = [
  { href: "/studio/brushes", scene: "twobrushes", ko: "브러시", en: "Brushes", detailKo: "전체 브러시를 찾고 최근·즐겨찾기·내 브러시를 관리해요", detailEn: "Browse all brushes and manage recent, favorite and personal ones" },
  { href: "/studio/assets/characters/new", scene: "model", ko: "캐릭터", en: "Characters", detailKo: "캐릭터와 표정, 포즈를 준비해요", detailEn: "Prepare characters, expressions and poses" },
  { href: "/studio/bg3d", scene: "minitown", ko: "3D 배경", en: "3D sets", detailKo: "장소와 소품을 놓고 구도를 잡아 컷에 넣어요", detailEn: "Place a set, frame the shot and send it to a panel" },
  { href: "/studio/assets/audio", scene: "record", ko: "음악·효과음", en: "Sound", detailKo: "장면에 깔 음악과 효과음을 골라요", detailEn: "Pick music and effects for a scene" },
  { href: "/studio/assets?view=essentials", scene: "crate", ko: "무료 소재", en: "Free assets", detailKo: "말풍선·효과·포즈와 3D 소품을 원본 파일로 받아요", detailEn: "Download balloons, effects, poses and 3D props" },
  { href: "/studio/assets/brushes/new", scene: "brush", ko: "붓 만들기", en: "Make a brush", detailKo: "굵기와 질감을 바꿔 내 붓을 만들어요", detailEn: "Shape your own brush" },
];

const IMPORT_PICTURES: readonly FrontDoorPicture[] = [
  { href: "/studio/brushes", scene: "twobrushes", ko: "브러시", en: "Brushes", detailKo: "ToonStudio 브러시와 ABR·MYB·KPP 파일을 내 브러시에 추가해요", detailEn: "Add ToonStudio, ABR, MYB and KPP files to your brushes" },
  { href: "/studio/bg3d", scene: "minitown", ko: "3D 모델", en: "3D models", detailKo: "GLB·glTF·OBJ 같은 3D 파일을 3D 배경 장면으로 불러와요", detailEn: "Load GLB, glTF, OBJ and other 3D files into 3D background scenes" },
  { href: "/studio/assets/audio#music-import", scene: "record", ko: "오디오", en: "Audio", detailKo: "MP3·WAV 음악·효과음·음성을 애니매틱과 모션 작업에 추가해요", detailEn: "Add MP3 or WAV music, sound effects and voice to animatics and motion work" },
];

/** 주소의 작품 번호를 다음 화면까지 들고 간다. */
function withProject(href: string, projectId: string | null): string {
  if (!projectId) return href;
  const [path = href, hash] = href.split("#");
  return `${path}${path.includes("?") ? "&" : "?"}project=${encodeURIComponent(projectId)}${hash ? `#${hash}` : ""}`;
}

function FrontDoorPictures({ pictures, projectId, label, min = "clamp(8.5rem, 25vw, 18rem)" }: {
  readonly pictures: readonly FrontDoorPicture[];
  readonly projectId: string | null;
  readonly label: string;
  readonly min?: string;
}) {
  useBilingualI18nRevision();
  return (
    <PictureGrid min={min} label={label}>
      {pictures.map((picture) => (
        <PictureTile key={picture.href} scene={picture.scene} label={bi(picture.ko, picture.en)}
          description={bi(picture.detailKo, picture.detailEn)} to={withProject(picture.href, projectId)} />
      ))}
    </PictureGrid>
  );
}

/** 종류별로 두 점씩 고른 무료 소재. 실제 카탈로그의 미리보기 그림을 그대로 쓴다. */
const ESSENTIALS_PREVIEW: readonly CreatorEssential[] = ESSENTIALS_KINDS.flatMap((kind) =>
  CREATOR_ESSENTIALS.filter((asset) => asset.kind === kind).slice(0, 2),
);

function AssetEssentialsPreview({ projectId }: { readonly projectId: string | null }) {
  useBilingualI18nRevision();
  const href = withProject("/studio/assets?view=essentials", projectId);
  return (
    <section className="mt-9 min-w-0" aria-labelledby="studio-asset-essentials-preview">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h2 id="studio-asset-essentials-preview" className="m-0 break-words text-lg font-bold text-fg">{bi("무료 소재", "Free assets")}</h2>
        <Link href={href}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
          {bi(`${CREATOR_ESSENTIALS.length}개 모두`, `All ${CREATOR_ESSENTIALS.length}`)}
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <ul className="m-0 mt-2 grid min-w-0 list-none grid-cols-4 gap-2 p-0 lg:grid-cols-8">
        {ESSENTIALS_PREVIEW.map((asset) => (
          <li key={asset.id} className="min-w-0">
            <Link href={href}
              className="relative block aspect-square min-h-11 min-w-0 overflow-hidden rounded-lg bg-raised focus-visible:outline-2 focus-visible:outline-accent">
              <img src={asset.preview} alt={bi(asset.label.ko, asset.label.en)} loading="lazy" decoding="async"
                className="absolute inset-0 size-full object-contain p-2" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Render supported import workflows for projects, media, brushes, and 3D assets. */
export function StudioImportPage({ children }: { readonly children: ReactNode }) {
  useBilingualI18nRevision();
  useDocumentTitle(bi("파일 가져오기", "Import files"));
  const intakeHostRef = useRef<HTMLDivElement>(null);
  const [importStage, setImportStage] = useState<"choose" | "analyze" | "confirm">("choose");

  useEffect(() => {
    const host = intakeHostRef.current;
    if (!host) return;
    const syncStage = () => {
      const reviewCard = host.querySelector("article");
      if (!reviewCard) {
        setImportStage("choose");
        return;
      }
      const actionButton = reviewCard.querySelector("button");
      const canConfirm = actionButton instanceof HTMLButtonElement && !actionButton.disabled;
      setImportStage(canConfirm ? "confirm" : "analyze");
    };
    syncStage();
    const observer = new MutationObserver(syncStage);
    observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => observer.disconnect();
  }, []);

  const chooseState: StudioTaskFlowStep["state"] = importStage === "choose" ? "current" : "complete";
  const analyzeState: StudioTaskFlowStep["state"] =
    importStage === "choose" ? "upcoming" : importStage === "analyze" ? "current" : "complete";
  const confirmState: StudioTaskFlowStep["state"] = importStage === "confirm" ? "current" : "upcoming";

  const steps: readonly StudioTaskFlowStep[] = bi([
      { id: "choose", label: "파일 선택", description: "원본은 변경하지 않음", state: chooseState },
      { id: "analyze", label: "호환성 분석", description: "보존·변환·래스터화 구분", state: analyzeState },
      { id: "confirm", label: "가져오기 확인", description: "손실 항목 확인 후 적용", state: confirmState },
    ], [
      { id: "choose", label: "Choose files", description: "Originals remain unchanged", state: chooseState },
      { id: "analyze", label: "Analyze compatibility", description: "Preserved, converted or rasterized", state: analyzeState },
      { id: "confirm", label: "Confirm import", description: "Apply after reviewing losses", state: confirmState },
    ]);

  return (
    <Container size="wide" className="min-w-0 pb-7 pt-4 sm:py-6">
      <SceneHead
        scene="parcels"
        size="strip"
        title={bi("파일 가져오기", "Import files")}
        more={[{ id: "work", label: bi("내 작업으로", "My work"), icon: FolderOpen, to: "/studio" }]}
      />
      <PageExtra>
        <StudioTaskFlow steps={steps} ariaLabel={bi("파일 가져오기 단계", "File import steps")} />
        <RecoverableActionNotice
          tone="neutral"
          title={bi("가져오기 전에 바뀌는 것을 먼저 보여 줘요", "See what changes before you import")}
          description={bi("파일을 고르면 그대로 남는 것과 바뀌거나 빠지는 것을 나눠 보여 주고, 원본 파일은 따로 보관해요.", "After you choose a file, you see what stays as it is and what changes or is left out. The original file is kept separately.")}
          className="mt-4"
        />
      </PageExtra>
      <div ref={intakeHostRef} data-studio-import-stage={importStage}>
        {children}
      </div>
      <div className="mt-7">
        <FrontDoorPictures pictures={IMPORT_PICTURES} projectId={null} min="clamp(6rem, 25vw, 18rem)" label={bi("다른 파일", "Other files")} />
      </div>
    </Container>
  );
}

/** 소재 홈: 갈 곳은 그림으로 고르고, 이웃 화면은 이름표 하나에, 링크 복사 같은 일은 더보기에 둔다. */
export function StudioAssetsPage({ projectId = null, corner, more = [], children }: {
  readonly projectId?: string | null;
  readonly corner?: ReactNode;
  readonly more?: readonly MoreItem[];
  /** 그림 귀퉁이 단추로 들어갈 소개. */
  readonly children?: ReactNode;
} = {}) {
  useBilingualI18nRevision();
  useDocumentTitle(bi("소재", "Materials"));
  const steps: readonly StudioTaskFlowStep[] = bi([
      { id: "find", label: "소재 찾기", description: "목적·장르·호환성 검색", state: "current" },
      { id: "rights", label: "권리 확인", description: "상업 이용·수정·크레딧", state: "upcoming" },
      { id: "insert", label: "프로젝트에 추가", description: "현재 컷 또는 팀 소재", state: "upcoming" },
      { id: "track", label: "사용 위치 기록", description: "회차·컷·게시본 추적", state: "upcoming" },
    ], [
      { id: "find", label: "Find materials", description: "Search by purpose, genre and compatibility", state: "current" },
      { id: "rights", label: "Check rights", description: "Commercial use, editing and credit", state: "upcoming" },
      { id: "insert", label: "Add to project", description: "Current panel or team library", state: "upcoming" },
      { id: "track", label: "Track usage", description: "Episode, panel and release records", state: "upcoming" },
    ]);

  return (
    <Container size="wide" className="min-w-0 pt-4 sm:pt-6">
      <SceneHead
        scene="drawer"
        size="strip"
        title={bi("소재", "Materials")}
        corner={corner}
        action={{ label: bi("마켓에서 찾기", "Browse market"), icon: Store, to: withProject("/studio/assets?view=market", projectId) }}
        more={[{ id: "market", label: bi("소재 마켓 전체", "Whole asset market"), icon: Store, to: "/market" }, ...more]}
      />
      {children}
      <PageExtra>
        <StudioTaskFlow steps={steps} ariaLabel={bi("소재 사용 흐름", "Material usage flow")} />
      </PageExtra>
      <div className="mt-5">
        <FrontDoorPictures pictures={ASSET_PICTURES} projectId={projectId} label={bi("소재 종류", "Material kinds")} />
      </div>
      <AssetEssentialsPreview projectId={projectId} />
    </Container>
  );
}
