import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireSession } from '@/modules/auth/guards';
import { brandAssetUrl } from '@/modules/brand/asset-url';
import { LandingView } from '@/modules/landing/landing-view';
import { landingCopy } from '@/modules/landing/copy';
import { readShellEnv } from '@/server/env/schema';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  const { title, description, imageAlt } = landingCopy.metadata;
  const { appOrigin } = readShellEnv(process.env);
  const image = {
    url: new URL(brandAssetUrl('/icons/roznama-512.png'), appOrigin),
    alt: imageAlt,
  };
  return {
    title: { absolute: title },
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      locale: 'ar_SA',
      images: [image],
    },
    twitter: { card: 'summary', title, description, images: [image] },
  };
}

export default async function HomePage() {
  if (await requireSession(await headers())) redirect('/calendar');

  return <LandingView />;
}
