import { CheckIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

export function ChoiceChip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="onboarding-chip"
      aria-pressed={selected}
      onClick={onClick}
    >
      <CheckIcon size={14} weight="bold" aria-hidden="true" focusable="false" />
      {children}
    </button>
  );
}
