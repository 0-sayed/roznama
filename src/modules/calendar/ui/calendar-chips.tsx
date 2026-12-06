import Link from 'next/link';

export function CalendarChips({
  label,
  items,
}: {
  label: string;
  items: readonly { label: string; href: string; selected: boolean }[];
}) {
  return (
    <nav className="calendar-tabs" aria-label={label}>
      {items.map(({ href, label, selected }) => (
        <Link
          key={href}
          href={href}
          aria-current={selected ? 'page' : undefined}
          prefetch={false}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
