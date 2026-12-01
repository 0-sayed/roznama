'use client';

import { useState } from 'react';
import { onboardingCopy as copy } from '../onboarding-copy';

export function HomeHint() {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return (
    <div className="onboarding-note onboarding-tip">
      <span>{copy.home.installTip}</span>
      <button
        type="button"
        className="onboarding-text-button"
        aria-label={copy.home.hideTipAria}
        onClick={() => {
          setVisible(false);
        }}
      >
        {copy.home.dismissMark}
      </button>
    </div>
  );
}
