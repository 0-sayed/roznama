import Image from 'next/image';

const brandName = 'روزنامة الأنظمة السعودية';

export function Wordmark() {
  return (
    <svg
      className="brand-wordmark"
      viewBox="0 0 360 192"
      role="img"
      aria-label={brandName}
      focusable="false"
    >
      <use href="/brand/roznama-wordmark-mono.svg#wordmark" />
    </svg>
  );
}

export function HorizontalWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <picture className="brand-wordmark-horizontal">
      {compact && (
        <source
          media="(max-width: 359px)"
          srcSet="/brand/roznama-wordmark.svg"
          width={360}
          height={192}
        />
      )}
      <Image
        src="/brand/roznama-wordmark-horizontal.svg"
        alt={brandName}
        width={432}
        height={96}
        unoptimized
      />
    </picture>
  );
}
