'use client';

import { useState } from 'react';
import type { RunMode, SourceId } from '../../sources/types';
import styles from './admin.module.css';

const messages = {
  accepted: 'أضيف الطلب إلى قائمة الانتظار.',
  conflict: 'يوجد طلب قيد الانتظار بوضع مختلف.',
  failed: 'تعذر إرسال الطلب. حاول مرة أخرى.',
};

export function ManualFetchForm({ source }: { source: SourceId }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  async function enqueue(mode: RunMode) {
    setPending(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/source-fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, mode }),
      });
      setMessage(
        response.status === 202
          ? messages.accepted
          : response.status === 409
            ? messages.conflict
            : messages.failed,
      );
    } catch {
      setMessage(messages.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <div aria-busy={pending}>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={pending}
          onClick={() => void enqueue('normal')}
        >
          جلب عادي
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => void enqueue('silent')}
        >
          جلب صامت
        </button>
      </div>
      <p className={styles.feedback} role="status">
        {pending ? 'جارٍ إرسال الطلب…' : message}
      </p>
    </div>
  );
}
