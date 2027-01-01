// Everything else. Nothing but the sign-in page is sent to anyone who hasn't signed in.
import { auth, backup, backups, box, edit, json, KINDS, no, noTicket, ours, reply, restore, ROLES, setPasswords, shardOf, stamp, ticket, who } from '../lib/core.mjs';
import { files } from '../lib/assets.mjs';
const PART = 4e6, TYPES = /^(image\/(jpeg|png|webp|gif)|audio\/[\w.+-]+|video\/(mp4|webm))$/, ID = /^[\w-]{1,140}$/;
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const page = (name, role, status = 200, more = {}) => reply(files[name].body.replace('__ROLE__', role || ''), status, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'permissions-policy': 'microphone=(self), camera=(), geolocation=()', ...more });

export default async (req, context) => {
  try { return await route(req, context); } catch (e) { console.error(req.method, new URL(req.url).pathname, e); return no(503, e?.code || 'store_unavailable'); }
};
async function route(req, context) {
  const url = new URL(req.url), path = url.pathname, m = req.method, read = m === 'GET' || m === 'HEAD', me = await who(req), role = me?.role;
  if (['/font400.woff2', '/font700.woff2', '/title.woff2'].includes(path)) return reply(Buffer.from(files[path.slice(1)].body, 'base64'), 200, { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable' });
  if (!read && !ours(req)) return no(400, 'bad');
  // Setting the passwords: the admin, or the owner of the Netlify account while the site is restricted to them
  const owner = !!context.user; if (path === '/setup' && read) return role === 'admin' || owner ? page('setup.html', (await auth(true)) ? 'change' : 'first') : page('login.html', '', 401);
  if (path === '/auth/setup' && m === 'POST') {
    if (role !== 'admin' && !owner) return no(403, 'not_allowed'); const w = await req.json(), set = {}, now = await auth(true);
    for (const r of ROLES) if (w[r]) { if (typeof w[r] !== 'string' || w[r].length < 10 || w[r].length > 200) return no(400, 'short'); set[r] = w[r]; } if (!now && ROLES.some(r => !set[r])) return no(400, 'all'); if (!Object.keys(set).length) return no(400, 'none');
    if (new Set(Object.values(set)).size < Object.keys(set).length) return no(400, 'same'); if (now) { const { roleFor } = await import('../lib/core.mjs'); for (const r in set) { const x = await roleFor(set[r]); if (x && x !== r && !set[x]) return no(400, 'same'); } }
    await setPasswords(set); return json({ ok: 1 }, 200, { 'set-cookie': await ticket('admin') });
  }
  if (!role) return read && !path.startsWith('/_blob') && !path.startsWith('/api') && !/\.\w+$/.test(path) ? page('login.html', '', 401) : no(401, 'signed_out');
  const can = r => ROLES.indexOf(role) >= ROLES.indexOf(r);
  if (path === '/auth/logout' && m === 'POST') return json({}, 200, { 'set-cookie': noTicket, 'clear-site-data': '"cache"' });
  if (path.startsWith('/_blob/')) return blob(req, path.slice(7), url, m, can);
  if (path === '/api/sync' && m === 'POST') return sync(await req.json(), role, me.stale);
  const d = /^\/api\/doc\/(\w+)\/([^/]+)$/.exec(path); if (d && !read) return change(d[1], decodeURIComponent(d[2]), m, req, role, can);
  if (path.startsWith('/api/backups')) {
    if (!can('admin')) return no(403, 'not_allowed'); if (path === '/api/backups' && read) return json(await backups()); if (path === '/api/backups' && m === 'POST') { await backup(stamp()); return json({}); }
    const r = /^\/api\/backups\/([\w-]+)$/.exec(path); if (r && m === 'POST') return await restore(r[1]) ? json({}) : no(404, 'missing');
  }
  if (!read) return no(404, 'missing'); if (path === '/' || path === '/index.html') return page('index.html', role, 200, me.stale ? { 'set-cookie': await ticket(role) } : {});
  const f = files[path.slice(1)]; if (f && f.type !== 'font') { const tag = `"${f.tag}"`, h = { 'content-type': f.type, etag: tag, 'cache-control': 'private, no-cache' }; return req.headers.get('if-none-match')?.includes(tag) ? reply(null, 304, h) : reply(f.body, 200, h); }
  return new Response(null, { status: 302, headers: { location: '/' } });
}

// What has changed since this browser last looked
async function sync(known, role) {
  const b = box(), { blobs } = await b.list({ prefix: 'd/' }), out = {};
  await Promise.all(blobs.filter(x => known?.[x.key]?.[0] !== x.etag).map(async ({ key }) => { const g = await b.getWithMetadata(key, { type: 'json' }); if (!g?.data?.docs) throw new Error('unreadable: ' + key); out[key] = g.data.v > (known?.[key]?.[1] ?? -1) ? { e: g.etag, v: g.data.v, docs: g.data.docs } : { e: g.etag }; }));
  const text = new TextEncoder().encode(JSON.stringify({ role, shards: out })); return reply(new ReadableStream({ start(c) { for (let i = 0; i < text.length; i += 65536) c.enqueue(text.slice(i, i + 65536)); c.close(); } }), 200, { 'content-type': 'application/json' });
}

async function change(kind, id, m, req, role, can) {
  if (!can('add')) return no(403, 'not_allowed'); if (!KINDS[kind] || !ID.test(id)) return no(400, 'bad'); const admin = can('admin'), text = m === 'DELETE' ? '' : await req.text(); if (text.length > 2e5) return no(413, 'too_large');
  const data = text ? JSON.parse(text) : null; if (m !== 'DELETE' && (!data || typeof data !== 'object' || Array.isArray(data))) return no(400, 'bad'); let stop = null, before = null;
  // Contributors can add and correct, but not take away photos, pages, people, recordings or backs
  const res = await edit(shardOf(kind, id), docs => {
    const old = docs[id]; before = old || null; stop = null;
    if (m === 'DELETE') { if (!old) return null; if (!admin && kind !== 'links') { stop = [403, 'not_allowed']; return null; } delete docs[id]; return docs; }
    if (m === 'PATCH') { if (!old) { stop = [404, 'missing']; return null; } }
    else if (m !== 'PUT') { stop = [405, 'bad']; return null; }
    const next = m === 'PATCH' ? { ...old, ...data } : data;
    if (!admin && old && (kind === 'photos' || kind === 'pages')) { const left = new Set((next.sounds || []).map(s => s.id)); if (m === 'PUT' || next.deleted || kind === 'pages' || next.page !== old.page || old.back && next.back?.img !== old.back.img || (old.sounds || []).some(s => !left.has(s.id))) { stop = [403, 'not_allowed']; return null; } }
    docs[id] = next; return docs;
  });
  if (stop) return no(...stop); if (before) { const t = new Date().toISOString(); await box().setJSON(`h/${t.slice(0, 10)}/${t.slice(11, 23).replace(/\D/g, '')}-${kind}-${id}`, { t, role, m, before }).catch(() => {}); }
  return json({ key: shardOf(kind, id), v: res.v, doc: res.docs[id] || null });
}

/* ---------- Photo and sound files, stored in 4 MB pieces ---------- */
async function blob(req, id, url, m, can) {
  if (!ID.test(id)) return no(404, 'missing'); const b = box();
  if (m === 'PUT') { const n = +url.searchParams.get('part'); if (!can('add')) return no(403, 'not_allowed'); if (!(n >= 0 && n < 100)) return no(400, 'bad'); if (await b.getMetadata('m/' + id)) return no(409, 'exists'); const a = await req.arrayBuffer(); if (!a.byteLength || a.byteLength > PART) return no(413, 'too_large'); await b.set(`f/${id}/${n}`, a, { metadata: { size: a.byteLength } }); return json({}); }
  if (m === 'POST') {
    if (!can('add')) return no(403, 'not_allowed'); const { type, size, parts } = await req.json(), t = String(type).split(';')[0]; if (!TYPES.test(t)) return no(415, 'unsupported_type'); if (!(parts > 0 && parts <= 100)) return no(400, 'bad');
    const got = await Promise.all(Array.from({ length: parts }, (_, n) => b.getMetadata(`f/${id}/${n}`))); if (got.some((g, n) => !g || n < parts - 1 && g.metadata.size !== PART) || got.reduce((s, g) => s + g.metadata.size, 0) !== size) return no(409, 'incomplete');
    const r = await b.setJSON('m/' + id, { type: t, size, parts, at: Date.now() }, { onlyIfNew: true }); return r.modified ? json({ id }) : no(409, 'exists');
  }
  if (m === 'DELETE') return can('admin') ? json({}) : no(403, 'not_allowed');   // the file itself goes once no backup mentions it
  const f = await b.get('m/' + id, { type: 'json' }); if (!f) return no(404, 'missing'); const h = { 'content-type': f.type, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=604800, immutable', vary: 'cookie', 'content-disposition': 'inline', 'content-security-policy': "default-src 'none'; sandbox" };
  const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || '');
  if (r) { const from = +r[1]; if (from >= f.size) return reply(null, 416, { 'content-range': `bytes */${f.size}` }); const n = Math.floor(from / PART), to = Math.min(f.size - 1, r[2] ? +r[2] : Infinity, (n + 1) * PART - 1), got = m === 'HEAD' ? null : await b.get(`f/${id}/${n}`, { type: 'arrayBuffer' }); if (m !== 'HEAD' && !got) return no(404, 'missing'); return reply(got && stream([async () => got.slice(from - n * PART, to - n * PART + 1)]), 206, { ...h, 'content-length': String(to - from + 1), 'content-range': `bytes ${from}-${to}/${f.size}` }); }
  if (m === 'HEAD') return reply(null, 200, { ...h, 'content-length': String(f.size) });
  return reply(stream(Array.from({ length: f.parts }, (_, n) => () => b.get(`f/${id}/${n}`, { type: 'arrayBuffer' }))), 200, { ...h, 'content-length': String(f.size) });
}
const stream = gets => { let i = 0; return new ReadableStream({ async pull(c) { if (i >= gets.length) { c.close(); return; } const a = await gets[i++](); if (!a) { c.error(new Error('missing part')); return; } c.enqueue(new Uint8Array(a)); } }); };

export const config = { path: '/*', excludedPath: ['/auth/login'] };
