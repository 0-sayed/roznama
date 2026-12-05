import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr';
import type { ReactNode } from 'react';

export function FaqItem({
  question,
  children,
}: {
  question: string;
  children: ReactNode;
}) {
  return (
    <details className="landing-faq">
      <summary>
        <span>{question}</span>
        <span className="landing-faq-caret" aria-hidden="true">
          <CaretDownIcon size={16} aria-hidden="true" focusable="false" />
        </span>
      </summary>
      <div className="landing-faq-answer">
        <div className="landing-faq-content">{children}</div>
      </div>
    </details>
  );
}
