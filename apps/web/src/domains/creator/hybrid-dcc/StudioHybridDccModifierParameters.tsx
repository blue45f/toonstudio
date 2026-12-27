import { CONTROL_CLASS, ModifierNumberField, ModifierSelectField, ModifierToggleField } from "./StudioHybridDccModifierFields";
import type {
  StudioHybridDccModifierPatch,
  StudioHybridDccModifierView,
} from "./studio-hybrid-dcc-modifier-types";

export function StudioHybridDccModifierParameters({
  modifier,
  instanceName,
  busy,
  onPatch,
}: {
  readonly modifier: StudioHybridDccModifierView;
  readonly instanceName: string;
  readonly busy: boolean;
  readonly onPatch: (patch: StudioHybridDccModifierPatch) => void;
}) {
  if (modifier.kind === "mirror") {
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ModifierSelectField
          label={`${instanceName} 기준 축`}
          visibleLabel="기준 축"
          value={modifier.axis}
          disabled={busy}
          options={[
            { value: "x", label: "좌우 · X축" },
            { value: "y", label: "위아래 · Y축" },
            { value: "z", label: "앞뒤 · Z축" },
          ]}
          onChange={(axis) => onPatch({ axis })}
        />
        <ModifierNumberField
          label={`${instanceName} 합칠 거리`}
          visibleLabel="합칠 거리"
          value={modifier.mergeThreshold}
          min={0}
          step={0.0001}
          unit="m"
          disabled={busy || !modifier.merge}
          onChange={(mergeThreshold) => onPatch({ mergeThreshold })}
        />
        <ModifierToggleField
          checked={modifier.merge}
          disabled={busy}
          label={`${instanceName} 가운데 점 합치기`}
          description="축 위에서 만나는 점을 하나로 정리해요."
          onChange={(merge) => onPatch({ merge })}
        />
        <ModifierToggleField
          checked={modifier.clip}
          disabled={busy}
          label={`${instanceName} 기준 축 넘지 않기`}
          description="편집 중인 점이 대칭 축을 지나가지 않게 붙잡아요."
          onChange={(clip) => onPatch({ clip })}
        />
        <ModifierToggleField
          checked={modifier.bisect}
          disabled={busy}
          label={`${instanceName} 축에서 자른 뒤 복사`}
          description="축 반대편의 기존 모양을 잘라 겹침을 줄여요."
          onChange={(bisect) => onPatch({ bisect })}
        />
      </div>
    );
  }

  if (modifier.kind === "array") {
    const angleDeg = (modifier.radialAngleRad ?? Math.PI * 2) * 180 / Math.PI;
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ModifierSelectField
          label={`${instanceName} 반복 방식`}
          visibleLabel="반복 방식"
          value={modifier.mode}
          disabled={busy}
          options={[
            { value: "linear", label: "일렬로 반복" },
            { value: "radial", label: "원형으로 반복" },
          ]}
          onChange={(mode) => onPatch({ mode })}
        />
        <ModifierNumberField
          label={`${instanceName} 전체 개수`}
          visibleLabel="전체 개수"
          value={modifier.count}
          min={1}
          max={64}
          step={1}
          unit="개"
          disabled={busy}
          onChange={(count) => onPatch({ count: Math.max(1, Math.trunc(count)) })}
        />
        <fieldset className="min-w-0 sm:col-span-2">
          <legend className="mb-1.5 text-xs font-medium text-fg-2">
            {instanceName} 반복 간격
          </legend>
          <div className="grid min-w-0 grid-cols-1 gap-2 min-[480px]:grid-cols-3">
            {(["x", "y", "z"] as const).map((axis) => (
              <ModifierNumberField
                key={axis}
                label={`${instanceName} 간격 ${axis.toUpperCase()}`}
                visibleLabel={`${axis.toUpperCase()}축 간격`}
                value={modifier.offset[axis]}
                step={0.1}
                unit="m"
                disabled={busy}
                onChange={(value) => onPatch({
                  offset: { ...modifier.offset, [axis]: value },
                })}
              />
            ))}
          </div>
        </fieldset>
        {modifier.mode === "linear" ? <>
          <ModifierToggleField checked={modifier.useConstantOffset ?? true} disabled={busy}
            label={`${instanceName} 고정 거리 사용`} description="위에 입력한 거리만큼 복사본을 이동해요."
            onChange={(useConstantOffset) => onPatch({ useConstantOffset })} />
          <ModifierToggleField checked={modifier.useRelativeOffset ?? false} disabled={busy}
            label={`${instanceName} 모델 크기에 비례한 간격`} description="앞 단계까지 변형된 모델 크기에 배수를 곱해요. 고정 거리와 함께 사용하면 합산해요."
            onChange={(useRelativeOffset) => onPatch({ useRelativeOffset })} />
          {modifier.useRelativeOffset ? <fieldset className="min-w-0 sm:col-span-2">
            <legend className="mb-1.5 text-xs font-medium text-fg-2">모델 크기 기준 배수</legend>
            <div className="grid min-w-0 gap-2 min-[480px]:grid-cols-3">
              {(["x", "y", "z"] as const).map((axis) => <ModifierNumberField key={axis}
                label={`${instanceName} 상대 간격 ${axis.toUpperCase()}`} visibleLabel={`${axis.toUpperCase()}축 배수`}
                value={(modifier.relativeOffset ?? { x: 1, y: 0, z: 0 })[axis]} step={0.1} unit="배" disabled={busy}
                onChange={(value) => onPatch({ relativeOffset: { ...(modifier.relativeOffset ?? { x: 1, y: 0, z: 0 }), [axis]: value } })} />)}
            </div>
          </fieldset> : null}
        </> : null}
        {modifier.mode === "radial" ? (
          <ModifierNumberField
            label={`${instanceName} 원형 전체 각도`}
            visibleLabel="원형 전체 각도"
            value={angleDeg}
            min={0.1}
            max={360}
            step={1}
            unit="°"
            disabled={busy}
            onChange={(value) => onPatch({ radialAngleRad: value * Math.PI / 180 })}
          />
        ) : null}
        <ModifierToggleField
          checked={modifier.realizeInstances}
          disabled={busy}
          label={`${instanceName} 복사본을 실제 메시로 만들기`}
          description="다음 변형이 각 복사본의 점과 면을 직접 다룰 수 있게 해요."
          onChange={(realizeInstances) => onPatch({ realizeInstances })}
        />
      </div>
    );
  }

  if (modifier.kind === "boolean") {
    const operandOptions = modifier.operandOptions ?? [];
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ModifierSelectField
          label={`${instanceName} 계산 방식`}
          visibleLabel="계산 방식"
          value={modifier.operation}
          disabled={busy}
          options={[
            { value: "union", label: "두 형태 합치기" },
            { value: "difference", label: "현재 오브젝트에서 대상 오브젝트 빼기" },
            { value: "intersection", label: "겹친 부분만 남기기" },
          ]}
          onChange={(operation) => onPatch({ operation })}
        />
        <label className="block min-w-0 text-xs font-medium text-fg-2">
          <span className="mb-1.5 block">대상 오브젝트</span>
          {operandOptions.length > 0 ? (
            <select
              aria-label={`${instanceName} 대상 오브젝트`}
              value={modifier.operandId ?? ""}
              disabled={busy}
              className={CONTROL_CLASS}
              onChange={(event) => onPatch({ operandId: event.currentTarget.value || null })}
            >
              <option value="">대상을 선택하세요</option>
              {operandOptions.map((option) => (
                <option key={option.id} value={option.id} disabled={option.disabled}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : (
            <span
              role="status"
              className="flex min-h-11 items-center rounded-lg border border-dashed border-line bg-canvas/35 px-3 text-xs font-normal leading-relaxed text-fg-3"
            >
              먼저 장면에 다른 오브젝트를 하나 추가하세요.
            </span>
          )}
          <span className="mt-1.5 block break-words text-xs leading-relaxed text-fg-3 [overflow-wrap:anywhere]">
            원본은 그대로 두고 선택한 대상과의 계산 결과만 미리 보여 줘요.
          </span>
        </label>
      </div>
    );
  }

  if (modifier.kind === "solidify") {
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ModifierNumberField
          label={`${instanceName} 두께`}
          visibleLabel="두께"
          value={modifier.thickness}
          step={0.01}
          unit="m"
          disabled={busy}
          onChange={(thickness) => onPatch({ thickness })}
        />
        <ModifierToggleField
          checked={modifier.evenThickness}
          disabled={busy}
          label={`${instanceName} 두께를 고르게 유지`}
          description="기울어진 면에서도 보이는 두께 차이를 줄여요."
          onChange={(evenThickness) => onPatch({ evenThickness })}
        />
        <ModifierNumberField label={`${instanceName} 두께 배치`} visibleLabel="원본 면 기준 배치"
          description="-1은 안쪽, 0은 양쪽, 1은 바깥쪽이에요. 원본 면을 직접 움직이지 않아요."
          value={modifier.offset ?? 1} step={0.1} disabled={busy} unit="배"
          onChange={(offset) => onPatch({ offset })} />
        <ModifierToggleField
          checked={modifier.rim}
          disabled={busy}
          label={`${instanceName} 열린 가장자리 막기`}
          description="앞면과 뒷면 사이에 옆면을 만들어 빈 틈을 닫아요."
          onChange={(rim) => onPatch({ rim })}
        />
      </div>
    );
  }

  if (modifier.kind === "subdivision") {
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ModifierNumberField
          label={`${instanceName} 세분화 단계`}
          visibleLabel="세분화 단계"
          description="단계가 높을수록 촘촘하지만 계산량이 늘어나요."
          value={modifier.levels}
          min={1}
          max={3}
          step={1}
          unit="단계"
          disabled={busy}
          onChange={(levels) => onPatch({ levels })}
        />
        <ModifierToggleField
          checked={modifier.smooth}
          disabled={busy}
          label={`${instanceName} 부드럽게 만들기`}
          description="끄면 면 분할만 하고, 켜면 전체적으로 둥글게 말려요."
          onChange={(smooth) => onPatch({ smooth })}
        />
      </div>
    );
  }

  if (modifier.kind === "weld") {
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ModifierNumberField
          label={`${instanceName} 병합 거리`}
          visibleLabel="병합 거리"
          description="이 거리보다 가까운 꼭짓점을 하나로 합쳐요."
          value={modifier.quantum}
          min={0.000001}
          step={0.0001}
          unit="m"
          disabled={busy}
          onChange={(quantum) => onPatch({ quantum })}
        />
      </div>
    );
  }

  if (modifier.kind === "decimate") {
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ModifierNumberField
          label={`${instanceName} 유지 비율`}
          visibleLabel="유지 비율"
          description="원본 삼각형 중 남길 비율이에요. 0.05~0.95."
          value={modifier.ratio}
          min={0.05}
          max={0.95}
          step={0.05}
          disabled={busy}
          onChange={(ratio) => onPatch({ ratio })}
        />
      </div>
    );
  }

  if (modifier.kind === "simple-deform") {
    const angleDeg = modifier.angleRad * 180 / Math.PI;
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ModifierSelectField
          label={`${instanceName} 변형 종류`}
          visibleLabel="변형 종류"
          value={modifier.mode}
          disabled={busy}
          options={[
            { value: "twist", label: "비틀기" },
            { value: "taper", label: "테이퍼(한쪽 좁히기)" },
            { value: "stretch", label: "늘리기" },
          ]}
          onChange={(mode) => onPatch({ mode })}
        />
        <ModifierSelectField
          label={`${instanceName} 기준 축`}
          visibleLabel="기준 축"
          value={modifier.axis}
          disabled={busy}
          options={[
            { value: "x", label: "X축" },
            { value: "y", label: "Y축" },
            { value: "z", label: "Z축" },
          ]}
          onChange={(axis) => onPatch({ axis })}
        />
        {modifier.mode === "twist" ? (
          <ModifierNumberField
            label={`${instanceName} 비틀 각도`}
            visibleLabel="비틀 각도"
            description="끝까지 갔을 때의 회전 각도예요."
            value={angleDeg}
            min={-1440}
            max={1440}
            step={5}
            unit="°"
            disabled={busy}
            onChange={(value) => onPatch({ angleRad: value * Math.PI / 180 })}
          />
        ) : (
          <ModifierNumberField
            label={`${instanceName} 변형 세기`}
            visibleLabel={modifier.mode === "taper" ? "끝 지점 크기 배율" : "축 방향 늘림 배율"}
            description={modifier.mode === "taper"
              ? "1이 원본이며, 작게 주면 한쪽이 좁아져요."
              : "1이 원본이며, 크게 주면 길어져요."}
            value={modifier.factor}
            min={0.001}
            max={100}
            step={0.05}
            unit="×"
            disabled={busy}
            onChange={(factor) => onPatch({ factor })}
          />
        )}
      </div>
    );
  }

  const angleDeg = modifier.angleLimitRad * 180 / Math.PI;
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <ModifierNumberField
        label={`${instanceName} 모서리 폭`}
        visibleLabel="모서리 폭"
        value={modifier.amount}
        min={0}
        step={0.01}
        unit="m"
        disabled={busy}
        onChange={(amount) => onPatch({ amount })}
      />
      <ModifierNumberField
        label={`${instanceName} 분할 수`}
        visibleLabel="둥글기 단계 (현재 1단계)"
        description="정확한 다단계 토폴로지가 준비될 때까지 안전한 1단계로 고정돼요."
        value={modifier.segments}
        min={1}
        max={1}
        step={1}
        unit="단계"
        disabled
        onChange={() => onPatch({ segments: 1 })}
      />
      <ModifierNumberField
        label={`${instanceName} 적용 각도`}
        visibleLabel="적용할 모서리 각도"
        description="이 각도보다 날카로운 모서리를 다듬어요."
        value={angleDeg}
        min={0}
        max={180}
        step={1}
        unit="°"
        disabled={busy}
        onChange={(value) => onPatch({ angleLimitRad: value * Math.PI / 180 })}
      />
      <ModifierNumberField
        label={`${instanceName} 가중치 영향`}
        visibleLabel="그려 둔 모서리 가중치"
        description="모서리에 따로 지정한 강도를 결과에 얼마나 반영할지 정해요."
        value={modifier.weightInfluence}
        min={0}
        max={1}
        step={0.05}
        disabled={busy}
        onChange={(weightInfluence) => onPatch({ weightInfluence })}
      />
    </div>
  );
}
