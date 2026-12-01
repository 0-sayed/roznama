import { getServerEnv } from '@/server/env/next';

export const dynamic = 'force-dynamic';

export default function Home() {
  getServerEnv();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl items-center px-5 py-10 sm:px-8">
      <div className="w-full rounded-2xl border border-[var(--line)] bg-[var(--surface)] py-9 ps-6 pe-6 sm:py-12 sm:ps-10 sm:pe-10">
        <h1 className="text-start text-2xl leading-relaxed font-semibold sm:text-3xl">
          روزنامة الأنظمة السعودية
        </h1>
      </div>
    </main>
  );
}
