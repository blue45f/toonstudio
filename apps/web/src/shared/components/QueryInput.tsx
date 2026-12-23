import { useState, useTransition, type ComponentPropsWithRef } from "react";

/** 주소에 실릴 때 앞뒤와 겹친 빈칸이 잘려도 같은 글로 본다. */
const plain = (text: string) => text.trim().replace(/\s+/gu, " ");

/**
 * 값이 주소(?q=…)에 묶인 글 입력 칸. `<input>`과 똑같이 쓴다.
 * 주소는 한 박자 늦게 바뀐다. 그 값을 칸에 그대로 물리면 빨리 칠 때 글자가 빠지고 한글 조합이 깨진다.
 * 그래서 주소가 따라올 때까지는 친 글자를 보이고, 따라온 뒤에는 주소를 따른다.
 * `onChange`는 주소를 그 자리에서 바꿔야 한다. 뒤로 미루면 친 글자가 남지 않는다.
 */
export function QueryInput({ value, onChange, ...rest }: Omit<ComponentPropsWithRef<"input">, "value"> & { readonly value: string }) {
  const [typed, setTyped] = useState(value);
  const [following, follow] = useTransition();
  return (
    <input
      {...rest}
      value={following || plain(typed) === plain(value) ? typed : value}
      onChange={(event) => {
        setTyped(event.target.value);
        follow(() => onChange?.(event));
      }}
    />
  );
}
