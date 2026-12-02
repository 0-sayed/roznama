import { eq } from 'drizzle-orm';
import { users, verification } from '../../server/db/schema';
import { lockDeliveryWrites, type Transaction } from '../reminders/gate';

export async function deleteAccount(
  tx: Transaction,
  userId: string,
): Promise<boolean> {
  await lockDeliveryWrites(tx);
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
