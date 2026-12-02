import { open } from 'node:fs/promises';
import { z } from 'zod';
import { addDays, riyadhDay } from '../sources/dates';

const utc = z.iso.datetime({ precision: 3 }).refine((value) => {
  const time = new Date(value);
  return Number.isFinite(time.getTime()) && time.toISOString() === value;
});
const fields = {
  version: z.literal(1),
  lastAttemptAt: utc,
  lastSuccessAt: utc.nullable(),
};
const recordSchema = z
  .discriminatedUnion('outcome', [
    z.strictObject({
      ...fields,
      outcome: z.literal('succeeded'),
      failure: z.null(),
    }),
    z.strictObject({
      ...fields,
      outcome: z.literal('failed'),
      failure: z.enum(['dump', 'encrypt', 'verify', 'copy', 'retention']),
    }),
  ])
  .refine(({ lastSuccessAt, lastAttemptAt, outcome }) =>
    outcome === 'succeeded'
      ? lastSuccessAt !== null && lastSuccessAt >= lastAttemptAt
      : lastSuccessAt === null || lastSuccessAt <= lastAttemptAt,
  );

type BackupHealth =
  | { state: 'unavailable' }
  | ({ state: 'available'; stale: boolean } & z.infer<typeof recordSchema>);

export async function readBackupStatus(
  now: Date,
  path = process.env.BACKUP_STATUS_PATH ?? '/run/roznama/backup/status.json',
): Promise<BackupHealth> {
  try {
    // The deployment mounts this file at runtime.
    const file = await open(/* turbopackIgnore: true */ path, 'r');
    try {
      const limit = 4096;
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > limit) return { state: 'unavailable' };
      const data = Buffer.alloc(limit);
      const { bytesRead } = await file.read(data, 0, stat.size, 0);
      if (bytesRead !== stat.size) return { state: 'unavailable' };
      const result = recordSchema.safeParse(
        JSON.parse(data.toString('utf8', 0, bytesRead)),
      );
      if (!result.success) return { state: 'unavailable' };

      const cutoff = new Date(now.getTime() - 60 * 60_000);
      const day = riyadhDay(cutoff);
      const slot = new Date(day + 'T02:15:00+03:00');
      const settledSlot =
        slot <= cutoff ? slot : new Date(addDays(day, -1) + 'T02:15:00+03:00');
      return {
        ...result.data,
        state: 'available',
        stale:
          !result.data.lastSuccessAt ||
          new Date(result.data.lastSuccessAt) < settledSlot,
      };
    } finally {
      await file.close();
    }
  } catch {
    return { state: 'unavailable' };
  }
}
