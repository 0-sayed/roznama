import type { ReactNode } from 'react';
import { onboardingCopy } from '@/modules/preferences/onboarding-copy';

export const metadata = { title: onboardingCopy.reminders.title };

export default function RemindersLayout({ children }: { children: ReactNode }) {
  return children;
}
