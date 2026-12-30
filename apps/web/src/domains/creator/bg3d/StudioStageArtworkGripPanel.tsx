"use no memo";
// 장면 호스트의 준비 상태와 첨부는 같은 객체 안에서 바뀐다.
import { useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { freeStageActorHand } from "../contracts/studio-shared-3d-actor-hands";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { availableStageArtwork, changeStageActorArtwork, stageArtworkBusy } from "./studio-stage-actor-artwork";

type Props = { host: StudioBg3dEditorHostBag; actor: StudioShared3dCharacterSource; busy: boolean };
const button = "min-h-11 min-w-11 flex-1 rounded-lg border border-line bg-card px-2 py-1 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-accent disabled:opacity-60";

export function StudioStageArtworkGripPanel({ host, actor, busy }: Props) {
  const bt = useBilingual("StudioStageArtworkGripPanel");
  const hint = useId();
  const [picked, setPicked] = useState("");
  const [rejected, setRejected] = useState(false);
  const held = actor.heldArtwork;
  const choices = availableStageArtwork(host, actor);
  if (!held && !choices.length) return null;
  const source = choices.find(item => item.id === picked) ?? choices[0];
  const disabled = busy || stageArtworkBusy(host, actor);
  const left = freeStageActorHand(actor, "left");
  const right = freeStageActorHand(actor, "right");
  const blocked = Boolean(held && (!freeStageActorHand(actor, held.side) || host.sharedCharacterStatuses[actor.runtimeKey] === "unavailable"));
  const label = bt("이 컷에서만 쥐기", "Hold in this panel");
  const change = (side: "left" | "right") => {
    if (disabled || (!held && !source)) return;
    setRejected(!changeStageActorArtwork(host, actor, held ? null : source, side));
  };
  return (
    <section aria-label={label} data-stage-actor-artwork
      className="my-2 grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-2 text-xs leading-relaxed text-fg [word-break:keep-all]">
      {held ? (
        <>
          <strong>{held.side === "left" ? bt("왼손에 든 원화 소품", "Artwork in left hand")
            : bt("오른손에 든 원화 소품", "Artwork in right hand")}</strong>
          <p id={hint} role="status">{blocked
            ? bt("이 손에 소품을 표시할 수 없어요. 제자리로 돌려놓은 뒤 손과 파일을 확인해 주세요.",
              "This hand cannot hold the prop. Return it and check the hand and source file.")
            : bt("소품을 놓으면 처음 배치한 자리로 돌아가요.", "Release the prop to put it back where you placed it.")}</p>
          <button type="button" className={button} disabled={disabled} aria-describedby={hint} onClick={() => change(held.side)}>
            {bt("제자리로 돌려놓기", "Return to original position")}
          </button>
        </>
      ) : source ? (
        <>
          <strong>{label}</strong>
          {choices.length > 1 ? (
            <select aria-label={bt("손에 쥘 원화 소품", "Artwork to hold")} disabled={disabled} value={source.id}
              onChange={event => { setPicked(event.currentTarget.value); setRejected(false); }}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-sm text-fg">
              {choices.map((item, index) => (
                <option key={item.id} value={item.id}>{index + 1}. {item.name} · {item.cm} cm</option>
              ))}
            </select>
          ) : <p className="[overflow-wrap:anywhere]">{source.name} · {source.cm} cm</p>}
          <p id={hint}>{!left || !right
            ? bt("원고에서 이미 소품을 든 손은 사용할 수 없어요.", "Hands already holding props on the page are unavailable.")
            : bt("원고의 다른 컷에는 영향을 주지 않아요.", "Other panels keep their own props.")}</p>
          <div className="flex min-w-0 flex-wrap gap-1.5">
            <button type="button" className={button} disabled={disabled || !left} aria-describedby={hint} onClick={() => change("left")}>
              {bt("왼손에 쥐기", "Hold in left hand")}
            </button>
            <button type="button" className={button} disabled={disabled || !right} aria-describedby={hint} onClick={() => change("right")}>
              {bt("오른손에 쥐기", "Hold in right hand")}
            </button>
          </div>
        </>
      ) : null}
      {rejected && <p role="alert">{bt("인물이나 소품이 바뀌었어요. 다시 선택해 주세요.", "The character or prop changed. Please select it again.")}</p>}
    </section>
  );
}
