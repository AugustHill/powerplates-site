// Entry point for the Power Plates Matchmaker (the page is at /match/).
import { getStore } from '@netlify/blobs';
import { handle } from '../lib/match-api.mjs';

export default (request, context) => handle(request, {
  store: getStore({ name: 'matchmaker', consistency: 'strong' }),
  env: process.env,
  fetch: globalThis.fetch,
  now: () => Date.now(),
  ip: context.ip || 'unknown',
});

export const config = { path: '/api/match/*' };
