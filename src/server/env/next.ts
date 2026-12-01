import 'server-only';
import { readShellEnv, type ShellEnv } from './schema';

export function getServerEnv(): ShellEnv {
  return readShellEnv(process.env);
}
