import { LibraryBig } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { researchNextSteps } from "./research-next-steps";
import { researchScene } from "./research-scenes";
import { ResearchNavigation } from "./ResearchNavigation";

import "./resource-atelier.css";
import "./resource-illustrated.css";
import "./research-source-identity.css";
import "./resource-task-layout.css";
import "./research-workroom.css";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";

import { Container } from "@/shared/components/container";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const NOTICE_SCOPE = "domains.creator.resources.ResourceLayout.LocalSaveNotice";
const noticeTx = (source: string): string => translateCurrentStaticSourceText(NOTICE_SCOPE, "ko", source);

/** 자료 화면의 공통 틀: 장면 한 장과 제목, 할 일 하나, 그 아래 바로 작업. */
export function ResourceLayout({
  title,
  intro,
  children,
  width = "default",
  action,
  more = [],
  heroContent,
  heroAside,
  heroStage,
  sourceClassName = "",
  libraryInMore = false,
}: {
  /** 10자 이하 한 줄. */
  title: string;
  /** 화면 소개. 그림 귀퉁이 단추 안에 둔다. */
  intro: string;
  children: ReactNode;
  width?: "default" | "wide";
  /** 이 화면에서 할 일 하나. */
  action?: SceneActionSpec;
  /** 화면만의 둘째 줄 할 일. 다음에 갈 곳은 틀이 뒤에 붙인다. */
  more?: readonly MoreItem[];
  /** 기본 머리 대신 쓰는 첫 화면. 제목(h1)도 이 안에 둔다. */
  heroStage?: ReactNode;
  /** 제목 바로 아래의 첫 행동(예: 통합 검색). */
  heroContent?: ReactNode;
  /** 소개에 딸린 관찰 도구나 그림. 귀퉁이 단추 안에 둔다. */
  heroAside?: ReactNode;
  /** 제공처 색을 쓰는 화면의 표시 이름. */
  sourceClassName?: string;
  /** 다른 영역의 화면(예: 소개의 데이터 출처)에서는 자료실 이동을 이름표 대신 더보기 안에 둔다. */
  libraryInMore?: boolean;
}) {
  const bt = useBilingual("ResourceLayout");
  const { pathname } = useLocation();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const library: readonly MoreItem[] = libraryInMore
    ? [{ id: "library", label: bt("자료실", "Library"), icon: LibraryBig, opensPanel: true, onSelect: () => setLibraryOpen(true) }]
    : [];
  return (
    <Container size={width === "wide" ? "wide" : "default"}>
      <section className={`resource-atelier resource-illustrated py-4 text-fg sm:py-6 ${sourceClassName}`}>
        {heroStage ?? (
          <>
            <SceneHead
              scene={researchScene(pathname)}
              size="strip"
              title={title}
              corner={libraryInMore ? undefined : <ResearchNavigation key={pathname} pathname={pathname} />}
              action={action}
              moreLabel={bt("더보기", "More")}
              more={[...library, ...more, ...researchNextSteps(bt)]}
            />
            {libraryInMore ? <ResearchNavigation key={pathname} pathname={pathname} control={{ open: libraryOpen, onOpenChange: setLibraryOpen }} /> : null}
            <PageExtra><p className="m-0 max-w-[60ch] break-keep text-sm leading-relaxed text-fg-2">{intro}</p></PageExtra>
            {heroAside ? <PageExtra>{heroAside}</PageExtra> : null}
            {heroContent ? <div className="resource-first-task">{heroContent}</div> : null}
          </>
        )}
        <div className="resource-task-content">{children}</div>
      </section>
    </Container>
  );
}

/** 저장 위치 안내는 귀퉁이 단추에, 지금 알아야 할 저장 상태와 오류만 본문에 둔다. */
export function LocalSaveNotice({ error, saving = false, writable = true }: { error?: string; saving?: boolean; writable?: boolean }) {
  useBilingualI18nRevision();
  return <>
    <PageExtra><p className="m-0 text-xs leading-5 text-fg-2">{noticeTx("자료와 기획서는 이 브라우저에만 저장돼요. 계정·다른 기기로 동기화되지 않아요. 공용 기기에서는 개인 작업 정보를 저장하지 마세요.")}</p></PageExtra>
    {saving || !writable || error ? <div className="local-save-caption grid gap-1 text-sm leading-6">
      {saving && <p role="status" className="text-fg-2">{noticeTx("다른 탭의 변경을 확인하며 저장하고 있어요…")}</p>}
      {!writable && <p className="text-fg-2">{noticeTx("이 환경에서는 안전한 동시 저장을 사용할 수 없어요. 읽기·내보내기는 가능하며, 저장은 HTTPS의 최신 브라우저를 이용하세요.")}</p>}
      {error && <p role="alert" className="font-medium text-fg">{formatI18nTemplate(noticeTx("저장 오류: {v0}"), { v0: error })}</p>}
    </div> : null}
  </>;
}
