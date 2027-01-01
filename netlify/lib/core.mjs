// Shared by every function: storage, sign-in and roles.
import { getStore } from '@netlify/blobs';
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCb);

// One store, one region, always strongly consistent. Changing either of the first two makes the archive look empty.
export const box = () => getStore({ name: 'album', region: 'us-east-2', consistency: 'strong' });
export const KINDS = { photos: 32, pages: 8, people: 4, links: 4 }, ROLES = ['view', 'add', 'admin'], KEEP_DAYS = 30;

const SAFE = { 'x-robots-tag': 'noindex, nofollow, noarchive, noimageindex', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', 'strict-transport-security': 'max-age=31536000' };
export const reply = (body, status = 200, headers = {}) => new Response(body, { status, headers: { 'cache-control': 'private, no-store', ...SAFE, ...headers } });
export const json = (x, status = 200, headers = {}) => reply(JSON.stringify(x), status, { 'content-type': 'application/json', ...headers });
export const no = (status, code) => json({ code }, status);

/* ---------- Passwords and sign-in ---------- */
let seen = null, at = 0;   // the sign-in record, remembered for up to a minute
export async function auth(fresh) { if (fresh || !seen || Date.now() - at > 60000) { seen = await box().get('auth', { type: 'json' }); at = Date.now(); } return seen; }
export async function setPasswords(words) {
  const now = (await auth(true)) || {}, next = { ...now };
  for (const r of ROLES) if (words[r]) { const salt = randomBytes(16).toString('hex'); next[r] = { salt, hash: (await scrypt(words[r].normalize('NFKC'), salt, 32)).toString('hex'), key: randomBytes(32).toString('hex') }; }
  await box().setJSON('auth', next); seen = next; at = Date.now();
}
const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);
export async function roleFor(password) {
  const a = await auth(true); if (!a) return null; let found = null;
  for (const r of ROLES) if (a[r] && same(await scrypt(String(password).normalize('NFKC'), a[r].salt, 32), Buffer.from(a[r].hash, 'hex'))) found = r;
  return found;
}
const sign = (role, until, key) => createHmac('sha256', Buffer.from(key, 'hex')).update(role + '.' + until).digest('base64url'), YEAR = 395 * 864e5;
export async function ticket(role) { const until = Date.now() + YEAR; return `album=${role}.${until}.${sign(role, until, (await auth())[role].key)}; Path=/; Max-Age=${YEAR / 1000}; HttpOnly; Secure; SameSite=Lax`; }
export const noTicket = 'album=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
export async function who(req) {
  const m = /(?:^|;\s*)album=(\w+)\.(\d+)\.([\w-]+)/.exec(req.headers.get('cookie') || ''); if (!m || +m[2] < Date.now() || !ROLES.includes(m[1])) return null;
  const ok = a => a?.[m[1]] && same(Buffer.from(sign(m[1], m[2], a[m[1]].key)), Buffer.from(m[3]));
  if (ok(await auth()) || ok(await auth(true))) return { role: m[1], stale: +m[2] - Date.now() < YEAR - 30 * 864e5 }; return null;
}
// Changes only count if they come from our own pages
export const ours = req => req.headers.get('x-album') === '1' && (!req.headers.get('origin') || req.headers.get('origin') === new URL(req.url).origin);

/* ---------- Photos' details, kept in small groups so that two people can save at once ---------- */
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
export const shardOf = (kind, id) => `d/${kind}/${String(hash(id) % KINDS[kind]).padStart(2, '0')}`;
// Reads, changes and writes one group. If someone else got there first, it reads again and repeats.
export async function edit(key, fn) {
  const b = box();
  for (let n = 0; n < 12; n++) {
    const got = await b.getWithMetadata(key, { type: 'json' }), cur = got?.data || { v: 0, docs: {} }, next = fn(structuredClone(cur.docs)); if (!next) return { v: cur.v, docs: cur.docs };
    const val = { v: cur.v + 1, docs: next }, res = await b.setJSON(key, val, got ? { onlyIfMatch: got.etag } : { onlyIfNew: true }); if (res?.modified) return val;
    await new Promise(r => setTimeout(r, 30 + Math.random() * 120 * (n + 1)));
  }
  throw Object.assign(new Error('busy'), { code: 'store_unavailable' });
}
export async function everything() {
  const b = box(), { blobs } = await b.list({ prefix: 'd/' }), out = {}; for (const k in KINDS) out[k] = {};
  await Promise.all(blobs.map(async ({ key }) => { const s = await b.get(key, { type: 'json' }); if (!s?.docs) throw new Error('unreadable: ' + key); Object.assign(out[key.split('/')[1]], s.docs); }));
  return out;
}

/* ---------- Automatic backups of the details. The photo files themselves are kept while any backup mentions them. ---------- */
const mentions = docs => [...new Set(JSON.stringify(docs).match(/"[\w-]{8,64}"/g)?.map(x => x.slice(1, -1)) || [])];
export async function backup(name) { const docs = await everything(), b = box(), n = Object.values(docs).reduce((s, x) => s + Object.keys(x).length, 0); if (!n) return docs; await b.setJSON('br/' + name, mentions(docs)); await b.setJSON('bk/' + name, { at: Date.now(), docs }, { metadata: { at: Date.now(), photos: Object.keys(docs.photos).length } }); return docs; }
export const stamp = (d = new Date()) => d.toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
export async function backups() { const b = box(), { blobs } = await b.list({ prefix: 'bk/' }); return (await Promise.all(blobs.map(async ({ key }) => ({ name: key.slice(3), ...(await b.getMetadata(key))?.metadata })))).sort((a, c) => a.name < c.name ? 1 : -1); }
export async function restore(name) {
  const b = box(), old = await b.get('bk/' + name, { type: 'json' }); if (!old) return false; await backup(stamp() + '_before');
  const want = {}; for (const k in KINDS) { for (let i = 0; i < KINDS[k]; i++) want[`d/${k}/${String(i).padStart(2, '0')}`] = {}; for (const [id, d] of Object.entries(old.docs[k] || {})) want[shardOf(k, id)][id] = d; }
  const { blobs } = await b.list({ prefix: 'd/' }), have = new Set(blobs.map(x => x.key));
  await Promise.all(Object.entries(want).filter(([k, d]) => have.has(k) || Object.keys(d).length).map(([k, d]) => edit(k, () => d))); return true;
}
export async function tidy() {
  const b = box(), now = Date.now(), all = (await backups()), drop = all.slice(3).filter(x => now - (x.at || now) > KEEP_DAYS * 864e5); for (const x of drop) { await b.delete('bk/' + x.name); await b.delete('br/' + x.name); }
  const gone = new Set(drop.map(x => x.name)), keep = new Set(mentions(await everything())); for (const x of all) if (!gone.has(x.name)) { const r = await b.get('br/' + x.name, { type: 'json' }); if (!r) throw new Error('no list for ' + x.name); r.forEach(i => keep.add(i)); }
  const files = (await b.list({ prefix: 'm/' })).blobs.map(x => x.key.slice(2)), spare = files.filter(i => !keep.has(i)), lose = []; for (const i of spare) { const m = await b.get('m/' + i, { type: 'json' }); if (m && now - m.at > 2 * 864e5) lose.push([i, m]); }
  if (lose.length > 50 && lose.length > files.length / 4) { console.warn('Too many unused files to clear safely:', lose.length, 'of', files.length); return { drop: drop.length, lose: 0 }; }   // something looks wrong: leave them
  for (const [i, m] of lose) { await b.delete('m/' + i); for (let n = 0; n < m.parts; n++) await b.delete(`f/${i}/${n}`); }
  for (const { key } of (await b.list({ prefix: 't/' })).blobs) if (key.slice(2, 12) < new Date(now).toISOString().slice(0, 10)) await b.delete(key);
  const cut = new Date(now - KEEP_DAYS * 864e5).toISOString().slice(0, 10); for (const { key } of (await b.list({ prefix: 'h/' })).blobs) if (key.slice(2, 12) < cut) await b.delete(key);
  return { drop: drop.length, lose: lose.length };
}
