import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import * as schema from '../../server/db/schema';
import {
  lockDeliveryWrites,
  withDeliveryGate,
  type Transaction,
} from '../reminders/gate';

export function deleteAccountWhenIdle(pool: Pool, userId: string) {
  // Wait before opening the transaction so a slow send cannot outlast a DB query.
  return withDeliveryGate(pool, (client) =>
    drizzle(client, { schema }).transaction((tx) => deleteAccount(tx, userId)),
  );
}

export async function deleteAccount(
  tx: Transaction,
  userId: string,
): Promise<boolean> {
  await lockDeliveryWrites(tx);
  const { users, verification } = schema;
  const [owner] = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .for('update');
  if (!owner) return false;
  // The email OTP identifier has no user foreign key.
  await tx
    .delete(verification)
    .where(eq(verification.identifier, 'sign-in-otp-' + owner.email));
  await tx.delete(users).where(eq(users.id, userId));
  return true;
}
