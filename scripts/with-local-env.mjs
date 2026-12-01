import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { resolveLocalEnv } from './local-env.mjs';

try {
  const args = process.argv.slice(2);
  if (!args.length) throw new Error('A local Node entrypoint is required');

  const env = resolveLocalEnv(process.env);
  if (args[0] === 'node_modules/next/dist/bin/next' && args[1] === 'dev') {
    args.push('--hostname', '127.0.0.1', '--port', env.APP_PORT);
  } else if (args[0] === '.next/standalone/server.js') {
    Object.assign(env, { HOSTNAME: '127.0.0.1', PORT: env.APP_PORT });
  }

  const child = spawn(process.execPath, args, { env, stdio: 'inherit' });
  const interrupt = () => child.kill('SIGINT');
  const terminate = () => child.kill('SIGTERM');
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', terminate);
  child.once('error', () => {
    console.error('Could not start the local Node entrypoint');
    process.exitCode = 1;
  });
  child.once('exit', (code, signal) => {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
    process.exitCode = code ?? (signal ? 128 + constants.signals[signal] : 1);
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
