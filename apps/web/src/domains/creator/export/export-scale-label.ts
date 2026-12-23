/** 배율 이름. 일반 배율은 둘째 자리까지, 아주 작은 양수 배율은 유효 숫자 3자리로 적는다. */
export const exportScaleLabel = (scale: number): string => `${scale > 0 && scale < 0.01 ? Number(scale.toPrecision(3)) : Math.round(scale * 100) / 100}×`;
