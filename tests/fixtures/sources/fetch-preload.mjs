import { mock } from 'node:test';
import { portalFixtureFetch } from './transport.mjs';

const fixedTime = process.env.ROZNAMA_SOURCE_FIXTURE_TIME;
if (fixedTime) mock.timers.enable({ apis: ['Date'], now: new Date(fixedTime) });
globalThis.fetch = portalFixtureFetch;
