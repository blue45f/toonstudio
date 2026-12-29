import { Copy, Download } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { toast } from "@/shared/lib/toast-store";

import { LESSONS } from "./learning-content";
import { isCurrentLearnNav, LEARN_NAV_GROUPS, LEARN_PROGRESS_LABELS } from "./learn-nav-groups";
import { useLearnShareActions } from "./use-learn-share-actions";
import { useLearningProgress } from "./use-learning-progress";

/** 자체 진행 표시가 없는 화면의 내 학습 진행. 그림 귀퉁이 단추 안에 들어간다. */
function LearnProgressExtra() {
  const t = useT();
  const { progress } = useLearningProgress();
  const completed = LESSONS.filter((lesson) => progress.lessons[lesson.id]?.completed).length;
  const label = t(LEARN_PROGRESS_LABELS.label);
  return (
    <section className="learn-progress-strip" aria-label={label}>
      <span className="learn-progress-strip__label">{label}</span>
      <progress className="learn-progress-strip__bar" value={completed} max={Math.max(LESSONS.length, 1)} aria-label={label} />
      <span className="learn-progress-strip__count tabular-nums">
        <strong>{completed} / {LESSONS.length}</strong> {t(LEARN_PROGRESS_LABELS.done)}
      </span>
      <Link className="learn-progress-strip__link" to="/learn/records">{t(LEARN_PROGRESS_LABELS.records)}</Link>
    </section>
  );
}

export interface LearnSceneHeadProps {
  readonly scene: SceneId;
  readonly title: string;
  readonly titleId?: string;
  readonly action?: SceneActionSpec;
  /** 이 화면만의 할 일. 주소 복사와 학습 목차 CSV는 뒤에 저절로 붙는다. */
  readonly more?: readonly MoreItem[];
  /** 한 번만 쓰는 연결 주소처럼 나누면 안 되는 화면에서 끈다. */
  readonly shareable?: boolean;
  /** 주소에 남이 볼 필요 없는 값이 섞이는 화면에서 대신 복사할 주소. */
  readonly sharePath?: string;
  readonly showProgress?: boolean;
  readonly children?: ReactNode;
}

/** 학습 화면의 쪽 머리. 이웃 학습 화면은 이름표 하나로 고르고, 주소 복사와 목차 CSV는 더보기에 있다. */
export function LearnSceneHead({
  scene, title, titleId, action, more = [], shareable = true, sharePath, showProgress = false, children,
}: LearnSceneHeadProps) {
  useBilingualI18nRevision();
  const bt = useBilingual("LearnSceneHead");
  const t = useT();
  const { pathname, hash } = useLocation();
  const share = useLearnShareActions();

  const copyAddress = async () => {
    if (await share.copy(sharePath)) toast(bt("주소를 복사했어요", "Link copied"), { tone: "success" });
    else toast(bt("주소 표시줄에서 복사하세요", "Copy it from the address bar"), { tone: "error" });
  };

  const neighbors: MoreItem[] = LEARN_NAV_GROUPS.flatMap((group) => group.items.map((item) => ({
    group: group.id,
    groupLabel: t(group.label),
    id: item.id,
    label: t(item.label),
    icon: item.icon,
    to: item.path,
    active: isCurrentLearnNav(item.path, pathname, hash),
  })));

  return (
    <>
      <SceneHead
        scene={scene}
        size="strip"
        title={title}
        titleId={titleId}
        action={action}
        corner={<SceneSwitch label={bt("학습 메뉴", "Learning menu")} items={neighbors} />}
        moreLabel={bt("더보기", "More")}
        more={[
          ...more,
          ...(shareable ? [{ id: "learn-copy", label: bt("주소 복사", "Copy link"), icon: Copy, onSelect: () => void copyAddress() }] : []),
          { id: "learn-csv", label: bt("학습 목차 CSV", "Curriculum CSV"), icon: Download, onSelect: share.downloadCsv },
        ]}
      >
        {children}
      </SceneHead>
      {showProgress ? <PageExtra headOnly><LearnProgressExtra /></PageExtra> : null}
    </>
  );
}
