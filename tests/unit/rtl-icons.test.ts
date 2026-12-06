import { renderToStaticMarkup } from 'react-dom/server';
import { jsx } from 'react/jsx-runtime';
import { expect, it, vi } from 'vitest';
import { onboardingCopy } from '../../src/modules/preferences/onboarding-copy';
import { OnboardingShell } from '../../src/modules/preferences/ui/onboarding-shell';

vi.mock('../../src/modules/theme/controls', () => ({
  ThemeToggle: () => null,
}));

it('renders a decorative SVG inside the named back link', () => {
  const markup = renderToStaticMarkup(
    jsx(OnboardingShell, {
      title: 'روزنامتي',
      back: '/',
      children: null,
    }),
  );
  const link = /<a\b[^>]*>[\s\S]*?<\/a>/u.exec(markup)?.[0];
  expect(link).toContain('href="/"');
  expect(link).toContain(`aria-label="${onboardingCopy.backAria}"`);
  expect(link).toMatch(/<svg\b[^>]*aria-hidden="true"/u);
  expect(link).not.toContain('›');
});
