import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '../../server/db/client';
import { readShellEnv } from '../../server/env/schema';
import { requireSession } from '../auth/guards';
import { readPreferences } from './repository';

export async function requireSettingsOwner() {
  const session = await requireSession(await headers());
  if (!session) redirect('/sign-in');
  const preferences = await readPreferences(
    getDb(readShellEnv(process.env).databaseUrl),
    session.user.id,
  );
  if (!preferences) redirect('/build');
  return { email: session.user.email, preferences };
}
