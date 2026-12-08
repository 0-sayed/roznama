import { and, eq, sql } from 'drizzle-orm';
import type { getDb } from '../../server/db/client';
import { users } from '../../server/db/schema';
import { countryForIp } from '../../server/geo/country';
import { logger, safeFailure } from '../../server/logging';

export async function recordSessionCountry(
  db: ReturnType<typeof getDb>,
  session: { userId: string; ipAddress?: string | null },
) {
  try {
    const country = countryForIp(session.ipAddress);
    if (!country) return;
    await db
      .update(users)
      .set({ country })
      .where(
        and(
          eq(users.id, session.userId),
          sql`${users.country} is distinct from ${country}`,
        ),
      );
  } catch (error) {
    logger.error(
      { event: 'auth.country_failed', ...safeFailure(error) },
      'Sign-in country update failed',
    );
  }
}
