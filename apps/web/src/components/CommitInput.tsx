import { useEffect, useRef, useState } from 'react';

/** Text field that saves on blur or Enter and restores the old value on Escape. */
export function CommitInput({
  value,
  onCommit,
  selectOnMount,
  ...rest
}: {
  value: string;
  onCommit: (value: string) => void;
  selectOnMount?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (selectOnMount) ref.current?.select();
  }, [selectOnMount]);

  function commit() {
    if (draft !== value && (rest.required ? draft.trim() !== '' : true) && (ref.current?.validity.valid ?? true)) onCommit(draft);
    else setDraft(value);
  }

  return (
    <input
      {...rest}
      ref={ref}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(value);
          // Blur after React has put the old value back, so nothing is saved.
          const element = e.currentTarget;
          setTimeout(() => element.blur());
        }
      }}
    />
  );
}
