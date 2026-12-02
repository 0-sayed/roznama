import type { ReactNode } from 'react';
import { onboardingCopy } from '@/modules/preferences/onboarding-copy';

export const metadata = { title: onboardingCopy.builder.title };

export default function BuildLayout({ children }: { children: ReactNode }) {
  return children;
}
