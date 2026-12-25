/**
 * 픽셀 붓의 "브러시 모양" 칸(`StudioRetouchTipControls`) 문구.
 *
 * 패널 청크가 평가될 때 ko/en 을 등록한다. 화면은 `t(key, 한국어 문구)` 로 부르므로 등록되기 전에도 한국어가 보인다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const RETOUCH_TIP_I18N_KO = Object.freeze({
  "studio.retouchTip.heading": "브러시 모양",
  "studio.retouchTip.round": "둥근 붓",
  "studio.retouchTip.take": "지금 브러시 모양 쓰기",
  "studio.retouchTip.takeTip": "그리기에서 고른 브러시의 붓끝 모양과 질감을 가져와요. 크기와 세기는 이 붓의 값을 그대로 써요.",
  "studio.retouchTip.inHand": "지금 브러시: {name}",
  "studio.retouchTip.picture": "‘{name}’ 붓끝 모양",
  "studio.retouchTip.hintRound": "그리기 브러시의 붓끝 모양과 질감으로도 그을 수 있어요.",
  "studio.retouchTip.hintShape": "그리기 브러시를 바꾸거나 지워도 이 모양을 계속 써요.",
  "studio.retouchTip.hintLookalike": "붓끝을 그대로 가져올 수 없는 브러시라 가장 비슷한 모양을 써요.",
  "studio.retouchTip.hintPaper": "마른 브러시라 종이의 볼록한 곳에만 닿아요.",
  "studio.retouchTip.hintTexture": "브러시의 질감 그림은 종이처럼 제자리에 붙어 있어요.",
  "studio.retouchTip.hintHardness": "가장자리 단단함은 둥근 붓에만 써요.",
  "studio.retouchTip.eraser": "지금 고른 것은 지우개예요. 그리기 브러시를 고르면 그 모양을 쓸 수 있어요.",
  "studio.retouchTip.failed": "이 브러시에서는 붓끝 모양을 찾지 못했어요. 쓰던 모양을 그대로 써요.",
  "studio.retouchTip.loading": "기억해 둔 모양을 불러오고 있어요.",
  "studio.retouchTip.unavailable": "기억해 둔 모양을 불러오지 못했어요. 지금 브러시 모양은 새로 쓸 수 있어요.",
  "studio.retouchTip.unsaved": "이 브라우저에 저장하지 못했어요. 이 탭을 닫기 전까지만 이 모양을 써요.",
});

export const RETOUCH_TIP_I18N_EN = Object.freeze({
  "studio.retouchTip.heading": "Brush shape",
  "studio.retouchTip.round": "Round",
  "studio.retouchTip.take": "Use the current brush's shape",
  "studio.retouchTip.takeTip": "Borrows the tip shape and texture of the brush you draw with. Size and strength stay this tool's own.",
  "studio.retouchTip.inHand": "Current brush: {name}",
  "studio.retouchTip.picture": "Tip shape of “{name}”",
  "studio.retouchTip.hintRound": "You can also stroke with the tip shape and texture of your drawing brush.",
  "studio.retouchTip.hintShape": "This shape stays even if you change or delete the drawing brush.",
  "studio.retouchTip.hintLookalike": "This brush's tip can't be borrowed as is, so the closest shape is used.",
  "studio.retouchTip.hintPaper": "A dry brush, so it only touches the raised parts of the paper.",
  "studio.retouchTip.hintTexture": "The brush's texture stays in place, like paper.",
  "studio.retouchTip.hintHardness": "Edge hardness only applies to the round brush.",
  "studio.retouchTip.eraser": "You have the eraser in hand. Pick a drawing brush to use its shape.",
  "studio.retouchTip.failed": "No tip shape was found in this brush. The shape you had stays.",
  "studio.retouchTip.loading": "Loading the remembered shape.",
  "studio.retouchTip.unavailable": "The remembered shape could not be loaded. You can still take the current brush's shape.",
  "studio.retouchTip.unsaved": "This browser could not save it. The shape lasts until you close this tab.",
});

registerI18nLocaleEntries("ko", RETOUCH_TIP_I18N_KO);
registerI18nLocaleEntries("en", RETOUCH_TIP_I18N_EN);
