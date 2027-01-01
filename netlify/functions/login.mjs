import { box, json, no, ours, roleFor, ticket } from '../lib/core.mjs';
export default async (req, context) => {
  if (req.method !== 'POST' || !ours(req)) return no(400, 'bad'); const { password } = await req.json().catch(() => ({})); if (typeof password !== 'string' || !password || password.length > 200) return no(401, 'wrong');
  const key = `t/${new Date().toISOString().slice(0, 13)}/${String(context.ip || 'x').replace(/[^\w.:-]/g, '')}`, b = box(), tries = +(await b.get(key)) || 0; if (tries >= 30) return no(429, 'wait');
  const role = await roleFor(password); if (!role) { await b.set(key, String(tries + 1)); return no(401, 'wrong'); }
  return json({ role }, 200, { 'set-cookie': await ticket(role) });
};
export const config = { path: '/auth/login', rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 10 } };
