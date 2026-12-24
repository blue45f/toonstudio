/** 획을 하나 고르면 속성 패널에 나오는 «말풍선으로 바꾸기». 바꿀 수 없는 획이면 까닭만 한 줄로 알린다. */
import { MessageCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import { isStudioDraftElement } from "../layer/studio-draft-layers";
import { uid } from "../workspace/studio-id";
import { readStrokeForBalloon } from "./studio-closed-stroke";
import { strokeBalloonPlace, type StrokeLeftover, type StudioStrokeBalloon } from "./studio-stroke-balloon-swap";

import type { LayerGroup } from "../layer/layers";
import type { DrawEl, El } from "../studio-element-model";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioStrokeToBalloonCardProps {
  readonly stroke: DrawEl;
  /** 이 획이 놓인 페이지. 위에 놓인 지우개가 말풍선의 대사까지 지우는지 본다. */
  readonly elements?: readonly El[];
  readonly groups?: readonly LayerGroup[];
  readonly leftovers?: readonly StrokeLeftover[];
  readonly disabled: boolean;
  readonly disabledReason?: string;
  /** 획과 말풍선을 바꿔 끼운다. 그사이 원고가 바뀌어 넣지 못했으면 false다. */
  readonly onReplace: (stroke: DrawEl, balloon: StudioStrokeBalloon) => boolean;
}

const NONE: readonly never[] = [];

/** 선에 걸어 둔 모습 가운데 말풍선에 옮기지 않는 것. */
function looksLeftOnStroke({ strokeStyle, sketch, opacity = 1, blendMode = "source-over", layerRole }: DrawEl, bt: ReturnType<typeof useBilingual>): readonly string[] {
  return [
    ...((strokeStyle?.dash ?? "solid") === "solid" ? [] : [bt("점선", "dashes")]),
    ...(sketch?.enabled ? [bt("손그림 스케치", "hand-drawn look")] : []),
    ...(opacity < 1 ? [bt("불투명도", "opacity")] : []),
    ...(blendMode === "source-over" || blendMode === "normal" ? [] : [bt("합성 모드", "blend mode")]),
    ...(isStudioDraftElement({ layerRole }, []) ? [bt("밑그림 표시", "draft mark")] : []),
  ];
}

export function StudioStrokeToBalloonCard({ stroke, elements = NONE, groups = NONE, leftovers = NONE, disabled, disabledReason, onReplace }: StudioStrokeToBalloonCardProps): ReactElement | null {
  const bt = useBilingual("studio.strokeToBalloon");
  const { obstacle } = useMemo(() => readStrokeForBalloon(stroke), [stroke]);
  const isErased = useMemo(() => !obstacle && strokeBalloonPlace(elements, groups, stroke).isErased, [elements, groups, obstacle, stroke]);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<{ readonly strokeId: string; readonly text: string } | null>(null);
  const latestStroke = useRef<DrawEl | null>(null);
  useEffect(() => {
    latestStroke.current = stroke;
    return () => { latestStroke.current = null; };
  }, [stroke]);
  if (obstacle === "never") return null;
  if (obstacle) {
    const reasons: Readonly<Record<typeof obstacle, string>> = {
      open: bt(
        "말풍선으로 바꾸기는 처음과 끝이 이어진 선에서 쓸 수 있어요. 끝을 시작점 가까이 이어 그려 주세요.",
        "Change to balloon works on a line whose ends meet. Draw the end back to where it started.",
      ),
      small: bt(
        "안쪽이 좁아 대사가 들어가지 않아서 말풍선으로 바꿀 수 없어요. 더 크게 그리거나 안쪽을 넓게 그려 주세요.",
        "There's no room inside for dialogue, so this can't become a balloon. Draw it larger, or leave more space inside.",
      ),
      tangled: bt(
        "선이 엇갈려 대사가 들어갈 안쪽이 없어서 말풍선으로 바꿀 수 없어요. 한 바퀴로 그려 주세요.",
        "This line crosses itself and leaves no room for dialogue, so it can't become a balloon. Draw it as one loop.",
      ),
      symmetry: bt(
        "대칭으로 그린 선은 반쪽만 바뀌어서 말풍선으로 바꿀 수 없어요. 대칭을 끄고 그려 주세요.",
        "A line drawn with symmetry would change on one side only, so it can't become a balloon. Draw it with symmetry off.",
      ),
    };
    return (
      <p data-studio-stroke-to-balloon={obstacle} className="px-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
        {reasons[obstacle]}
      </p>
    );
  }

  const lostLooks = looksLeftOnStroke(stroke, bt).join(bt("·", ", "));
  const convert = async () => {
    setBusy(true);
    setRefusal(null);
    const refuse = (text: string) => setRefusal({ strokeId: stroke.id, text });
    const changed = bt("그사이 원고가 바뀌어서 바꾸지 않았어요. 다시 눌러 주세요.", "Nothing changed: the page was edited in the meantime. Press it again.");
    try {
      const { planStrokeBalloon } = await import("./studio-stroke-balloon");
      const balloon = await planStrokeBalloon(stroke, uid());
      // 다른 획을 고른 뒤라면 그 화면에서 이 획을 바꾸지 않는다.
      if (latestStroke.current !== stroke) return;
      if (!balloon) {
        refuse(bt(
          "선이 크게 엇갈려 한 윤곽으로 이을 수 없어서 바꾸지 않았어요. 한 바퀴로 다시 그린 뒤 눌러 주세요.",
          "Nothing changed: the line crosses itself too much to form one outline. Redraw it as a single loop, then press it again.",
        ));
      } else if (!onReplace(stroke, balloon)) refuse(changed);
    } catch {
      refuse(bt("말풍선 도구를 불러오지 못했어요. 연결을 확인한 뒤 다시 눌러 주세요.", "Couldn't load the balloon tool. Check your connection, then press it again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label={bt("닫힌 선", "Closed line")}
      data-studio-stroke-to-balloon="ready"
      className="rounded-xl border border-line bg-panel/40 p-3 [word-break:keep-all]"
    >
      <button
        type="button"
        disabled={disabled || busy}
        title={disabled ? disabledReason : undefined}
        onClick={() => void convert()}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-3 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
      >
        <MessageCircle size={15} className="shrink-0 text-accent" aria-hidden />
        {bt("말풍선으로 바꾸기", "Change to balloon")}
      </button>
      <p className="mt-2 text-xs leading-relaxed text-fg-3">
        {bt(
          "이 선이 말풍선 테두리가 되고, 대사 자리는 선 안쪽에 맞춰 잡아요. 선 색은 남고 브러시 질감과 필압은 사라져요. 실행 취소 한 번이면 돌아와요.",
          "This line becomes the balloon's border, with the dialogue area fitted inside it. The line color stays; brush texture and pressure don't. One undo brings it back.",
        )}
        {stroke.gradient || stroke.pattern
          ? ` ${bt("그라데이션과 패턴 채우기는 말풍선에 나타나지 않아요.", "Gradient and pattern fills don't show in the balloon.")}`
          : null}
        {lostLooks ? ` ${formatI18nTemplate(bt("이 선의 {looks}은(는) 말풍선에 남지 않아요.", "These don't carry over to the balloon: {looks}."), { looks: lostLooks })}` : null}
        {isErased
          ? ` ${bt(
              "이 선 위로 지우개가 지나가서 그 자리의 대사도 지워져 보여요. 바꾼 뒤 «맨 앞으로»를 누르면 모두 보여요.",
              "An eraser went over this line, so dialogue there will look erased too. After changing it, press Bring to front to see it all.",
            )}`
          : null}
        {leftovers.includes("comment")
          ? ` ${bt(
              "이 선에 단 댓글은 댓글 창에 남지만 캔버스의 핀은 사라져요. 핀을 남기려면 먼저 끌어서 다른 자리에 놓아 주세요.",
              "Comments on this line stay in the comment panel, but their pin leaves the canvas. To keep the pin, drag it somewhere else first.",
            )}`
          : null}
        {leftovers.includes("views")
          ? ` ${bt(
              "저장한 레이어 보기는 이 말풍선을 숨기거나 보이지 못해요. 레이어 설정을 바꿀 수 있는 사람이 보기를 다시 저장해야 해요.",
              "Saved layer views won't hide or show this balloon until someone who can change layer settings saves them again.",
            )}`
          : null}
      </p>
      <p role="status" className="mt-1 text-xs leading-relaxed text-warning empty:hidden">
        {refusal?.strokeId === stroke.id ? refusal.text : null}
      </p>
    </section>
  );
}
