import { mock } from 'node:test';

const fixedTime = process.env.ROZNAMA_SOURCE_FIXTURE_TIME;
if (fixedTime) mock.timers.enable({ apis: ['Date'], now: new Date(fixedTime) });
globalThis.fetch = () => {
  throw new Error('Source CLI fixtures must not call global fetch');
};
