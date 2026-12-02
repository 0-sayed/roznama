import Link from 'next/link';
import styles from '@/modules/admin/ui/admin.module.css';

export default function NotFound() {
  return (
    <main className={styles.page}>
      <h1>الصفحة غير متاحة</h1>
      <Link href="/calendar">العودة إلى التقويم</Link>
    </main>
  );
}
