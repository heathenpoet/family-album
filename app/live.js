/* Connects the archive to its own private storage, and fits the page to who has signed in */
(function () {
  const role = document.documentElement.dataset.role, $ = i => document.getElementById(i), kinds = ['photos', 'pages', 'people', 'links'], PART = 4e6;
  const fail = (code, status) => Object.assign(new Error(code), { code, status }); let out = false;
  async function call(path, opt = {}) {
    let r; try { r = await real(path, { ...opt, headers: { 'x-album': '1', ...opt.headers } }); } catch (e) { throw fail('unavailable'); } if (r.ok) return r;
    const code = (await r.json().catch(() => ({}))).code || 'unavailable'; if (r.status === 401 && !out) { out = true; $('note').replaceChildren('You have been signed out. ', Object.assign(document.createElement('a'), { href: '/', textContent: 'Sign in again' }), '. Copy anything you have just typed first.'); $('note').hidden = false; } throw fail(code, r.status);
  }
  const patient = async f => { for (let n = 0; ; n++) try { return await f(); } catch (e) { if (n > 2 || !(e.code === 'unavailable' || e.code === 'store_unavailable' || e.status >= 500)) throw e; await new Promise(r => setTimeout(r, 800 * 2 ** n)); } };
  // Big files come in pieces, so ask for them in pieces
  const real = window.fetch.bind(window); window.fetch = async (u, o) => {
    if (typeof u !== 'string' || !u.startsWith('/_blob/') || o?.method === 'HEAD') return real(u, o); const bits = []; let at = 0, size = 1, type = '';
    while (at < size) { const r = await patient(async () => { let x; try { x = await real(u, { headers: { range: `bytes=${at}-${at + PART - 1}` } }); if (x.status >= 500) throw 0; return { x, b: x.ok ? await x.arrayBuffer() : null }; } catch (e) { throw fail('unavailable'); } }); if (!r.b) return r.x; type = r.x.headers.get('content-type'); if (r.x.status === 200) return new Response(r.b, { headers: { 'content-type': type } }); size = +r.x.headers.get('content-range').split('/')[1]; if (!r.b.byteLength) throw fail('unavailable'); bits.push(r.b); at += r.b.byteLength; }
    return new Response(new Blob(bits, { type }), { headers: { 'content-type': type } });
  };

  const shards = new Map(), subs = new Map(), known = {}; let ready = false, syncing = null, last = Date.now();
  const docs = k => { const d = []; for (const [key, s] of shards) if (key.startsWith(`d/${k}/`)) for (const id in s.docs) d.push({ id, data: () => structuredClone(s.docs[id]) }); return d; };
  const tell = k => { const f = subs.get(k); if (f && ready) f({ docs: docs(k), metadata: { fromCache: false } }); };
  const sync = () => syncing ||= (async () => {
    try {
      const j = await (await call('/api/sync', { method: 'POST', body: JSON.stringify(known) })).json(), hit = new Set();
      for (const [key, s] of Object.entries(j.shards)) { const have = shards.get(key); if (s.docs && (!have || s.v > have.v)) { shards.set(key, { v: s.v, docs: s.docs }); hit.add(key.split('/')[1]); } const v = shards.get(key)?.v; if (v !== undefined && (s.v === undefined || s.v >= v)) known[key] = [s.e, v]; }
      const first = !ready; ready = true; for (const k of kinds) if (first || hit.has(k)) tell(k); if (lost && !out) { lost = false; $('note').hidden = true; }
    } catch (e) { if (!out) { lost = true; $('note').textContent = ready ? "Can't reach the archive. Check your internet connection. Anything you type now may not be saved." : "The archive can't be reached yet. Still trying."; $('note').hidden = false; } throw e; } finally { syncing = null; }
  })(); let lost = false;
  const write = async (kind, id, method, data) => {
    const j = await patient(async () => (await call(`/api/doc/${kind}/${encodeURIComponent(id)}`, { method, body: data && JSON.stringify(data) })).json()), s = shards.get(j.key) || { v: 0, docs: {} };
    if (j.v >= s.v) { if (j.doc) s.docs[id] = j.doc; else delete s.docs[id]; if (j.v <= s.v + 1) s.v = Math.max(s.v, j.v); else sync().catch(() => {}); shards.set(j.key, s); tell(kind); }
  };
  const db = { doc(p) { const i = p.indexOf('/'), k = p.slice(0, i), id = p.slice(i + 1); return { set: d => write(k, id, 'PUT', d), update: d => write(k, id, 'PATCH', d), delete: () => write(k, id, 'DELETE') }; }, collection: k => ({ onSnapshot(f) { subs.set(k, f); if (ready) queueMicrotask(() => tell(k)); } }) };
  const assets = {
    async upload(b) {
      const type = (b.type || '').split(';')[0]; if (!b.size) throw fail('unsupported_type'); if (b.size > (type.startsWith('image/') ? 18e6 : 300e6)) throw fail('too_large');
      const id = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join(''), parts = Math.ceil(b.size / PART);
      for (let n = 0; n < parts; n++) await patient(() => call(`/_blob/${id}?part=${n}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: b.slice(n * PART, (n + 1) * PART) }));
      await patient(() => call('/_blob/' + id, { method: 'POST', body: JSON.stringify({ type, size: b.size, parts }) }).catch(e => { if (e.code !== 'exists') throw e; })); return { id };
    },
    async delete(id) { if (role === 'admin') await call('/_blob/' + id, { method: 'DELETE' }); }
  };
  const downloads = { async save({ filename, data }) { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } };
  window.claude = { use: async n => n === 'db' ? db : n === 'assets' && role !== 'view' ? assets : n === 'downloads' && role === 'admin' ? downloads : null };
  (async function first() { for (let n = 0; !ready && !out; n++) { try { await sync(); } catch (e) { await new Promise(r => setTimeout(r, Math.min(20000, 2000 * 1.6 ** n))); } } })();
  // Pick up what other people have added, while someone is actually using the page
  for (const e of ['pointerdown', 'keydown', 'scroll']) addEventListener(e, () => { last = Date.now(); }, { passive: true, capture: true });
  setInterval(() => { if (ready && !out && !document.hidden && Date.now() - last < 180000) sync().catch(() => {}); }, 20000); document.addEventListener('visibilitychange', () => { if (!document.hidden && ready && !out) { last = Date.now(); sync().catch(() => {}); } });

  /* ---------- Who is looking ---------- */
  const css = document.createElement('style'); css.textContent = `#account{display:grid;gap:10px;border-top:1px solid var(--line);padding-top:14px;margin-top:14px}#account p{margin:0}#autol{display:grid;gap:8px;max-height:260px;overflow:auto}#autol div{display:flex;gap:10px;justify-content:space-between;align-items:center}#account>button,#account>a{justify-self:start}
html:not([data-role=admin]) :is(#dl,#rs,#bin,#backdel,#prem,.sdel,#autob){display:none!important}html[data-role=view] :is(#navp,#navf,#nava,#vedit,#psec,#famwrap .edit){display:none!important}html[data-role=add][data-back] #backadd{display:none!important}`; document.head.append(css);
  const gate = () => { const h = location.hash.slice(1); return role !== 'view' || !h || /^(album|help(-\d+)?|photo-.+)$/.test(h); };
  if (!gate()) history.replaceState(null, '', '#album'); addEventListener('hashchange', e => { if (!gate()) { e.stopImmediatePropagation(); location.replace('#album'); } });
  if (role === 'view') document.addEventListener('click', e => { const a = e.target.closest?.('a[href^="#person-"],a[href^="#family-"]'); if (!a) return; e.preventDefault(); e.stopPropagation(); $('q').value = a.textContent; location.hash = 'album'; setTimeout(() => $('q').dispatchEvent(new Event('input', { bubbles: true })), 50); }, true);
  // The guide only mentions what this person can do
  const steps = [...document.querySelectorAll('.gstep')], links = [...document.querySelectorAll('#gtoc li')], drop = (i, re) => steps[i].querySelectorAll('p,li').forEach(p => re.test(p.textContent) && p.remove());
  if (role !== 'admin') drop(12, /^Delete this photo/); if (role === 'add') { drop(14, /Download everything|Restore from a backup/); steps[14].querySelector('.gcog')?.parentElement.remove(); }
  const keep = role === 'view' ? [0, 9, 10, 11, 13] : steps.map((_, i) => i); if (role === 'view') { drop(0, /^(Details|People|Add pages) is|You take a picture/); drop(13, /names under/); steps[9].querySelectorAll('p')[1]; }
  let n = 0; steps.forEach((s, i) => { if (keep.includes(i)) { n++; links[i].querySelector('a').href = '#help-' + n; } else { s.remove(); const ol = links[i].parentElement; links[i].remove(); if (!ol.children.length) { ol.previousElementSibling.remove(); ol.remove(); } } });
  let c = 1; document.querySelectorAll('#gtoc ol').forEach(o => { o.start = c; c += o.children.length; }); document.querySelector('#gtoc summary').textContent = `All ${n} steps`;

  /* ---------- Signing out, passwords and automatic backups, in the cog menu ---------- */
  const el = (t, p, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; }, day = s => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  const bye = el('button', { textContent: 'Sign out', onclick: async () => { await call('/auth/logout', { method: 'POST' }).catch(() => {}); location.href = '/'; } }), box = el('div', { id: 'account' });
  if (role === 'admin') {
    const list = el('div', { id: 'autol' }), open = el('button', { textContent: 'Automatic backups' }), say = el('p', { className: 'soft small', textContent: 'Everything written is copied each night and kept for 30 days. Deleted photos can be brought back until then.' });
    open.onclick = async () => { open.disabled = true; try { const all = await (await call('/api/backups')).json(); list.replaceChildren(...(all.length ? all.map(b => { const go = el('button', { textContent: 'Go back to this' }); let sure; go.onclick = async () => { if (!sure) { sure = setTimeout(() => { sure = null; go.textContent = 'Go back to this'; }, 6000); go.textContent = 'Are you sure?'; return; } clearTimeout(sure); go.disabled = true; go.textContent = 'Going back...'; try { await call('/api/backups/' + b.name, { method: 'POST' }); await sync().catch(() => {}); say.textContent = `The archive is back to how it was on ${day(b.at)}. How it was just before is in the list too, in case you change your mind.`; open.click(); } catch (e) { go.disabled = false; go.textContent = 'Go back to this'; say.textContent = "That didn't work. Try again."; } }; return el('div', {}, el('span', { textContent: `${day(b.at)} - ${b.photos} ${b.photos === 1 ? 'photo' : 'photos'}` }), go); }) : [el('p', { className: 'soft small', textContent: 'The first one is made tonight.' })])); } catch (e) { say.textContent = "The backups can't be reached. Try again."; } open.disabled = false; };
    box.append(el('div', { id: 'autob' }, open, say, list), el('a', { href: '/setup', textContent: 'Change the passwords' }));
  }
  box.append(bye); $('setup').append(box);
})();
