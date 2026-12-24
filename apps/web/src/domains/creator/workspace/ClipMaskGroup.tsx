/**
 * 마스크의 모양대로 내용을 자르는 묶음.
 *
 * Konva의 그룹은 자식을 레이어에 하나씩 얹는다. 그래서 `source-in`으로 얹은 내용은 형제인 마스크가 아니라 레이어 전체와 섞인다. 격리한 그룹은 자식을 빈
 * 장에 먼저 그린 뒤 그 장을 얹으므로, 내용이 마스크의 알파로만 잘린다.
 *
 * 그릴 때마다 새로 합친다. 그림이 늦게 도착하거나 마스크가 바뀌면 다음 그리기에 보이고, 확대하거나 크게 내보내도 그 해상도로 자른다.
 */
import { useLayoutEffect, useRef } from "react";
import { Group } from "react-konva/lib/ReactKonvaCore";

import { followStudioLayerMask } from "../layer/studio-layer-mask-follow";

import type Konva from "konva";
import type { ReactNode } from "react";

export function ClipMaskGroup({ mask, composite, layerMaskOwnerId, children }: {
  /** 자르는 모양. 그린 것의 알파만 쓴다. */
  readonly mask: ReactNode;
  /** 잘라 낸 한 장을 아래에 얹을 합성 모드. */
  readonly composite?: Konva.NodeConfig["globalCompositeOperation"];
  /** 개별 레이어 내보내기가 자기 마스크까지 캡처할 수 있는 경계. 자기 마스크를 지닌 요소의 이름이다. */
  readonly layerMaskOwnerId?: string | undefined;
  /** 자를 내용. 요소의 합성 모드는 떼고(`source-over`) 그린다. 완성한 한 장에 `composite`로 한 번 건다. */
  readonly children: ReactNode;
}): React.ReactElement {
  const ref = useRef<Konva.Group>(null);
  useLayoutEffect(
    () => (ref.current && layerMaskOwnerId !== undefined ? followStudioLayerMask(ref.current, layerMaskOwnerId) : undefined),
    [layerMaskOwnerId],
  );
  // 자르는 모양으로 쓰는 사본은 변형 미리보기를 따라오지 않으므로, 이 안의 획은 놓을 때 확정한다.
  return (
    <Group ref={ref} isolated studioLayerMaskOwnerId={layerMaskOwnerId} studioLiveTransformPreviewBlocked
      {...(composite ? { globalCompositeOperation: composite } : {})}>
      {mask}
      {/* 내용도 한 장에 모아 얹는다. 컷에 잘린 내용을 바로 얹으면 컷 밖에 마스크가 그대로 남고, 획은 찍은 자국마다 앞 자국을 지운다. */}
      <Group isolated globalCompositeOperation="source-in">{children}</Group>
    </Group>
  );
}
