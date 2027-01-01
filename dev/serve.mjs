// Local stand-in for Netlify, used only for testing
import http from 'node:http'; import { rmSync } from 'node:fs'; import { BlobsServer } from '@netlify/blobs/server';
const dir = '/tmp/blobs'; if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
let q0 = Promise.resolve(); const put = BlobsServer.prototype.put; BlobsServer.prototype.put = function (r) { const x = q0.then(() => put.call(this, r)); q0 = x.catch(() => {}); return x; };   // the stand-in checks then writes; the real store does both in one step
const bs = new BlobsServer({ directory: dir, token: 'x', port: 8901 }); await bs.start();
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ edgeURL: 'http://localhost:8901', uncachedEdgeURL: 'http://localhost:8901', token: 'x', siteID: 'local', primaryRegion: 'us-east-2' })).toString('base64');
const site = (await import('../netlify/functions/site.mjs')).default, login = (await import('../netlify/functions/login.mjs')).default, core = await import('../netlify/lib/core.mjs');
http.createServer(async (q, s) => {
  const bits = []; for await (const c of q) bits.push(c); const u = 'http://localhost:8200' + q.url;
  if (q.url === '/__nightly') { await core.backup(core.stamp()); s.end(JSON.stringify(await core.tidy())); return; }
  const h = new Headers(); for (const [k, v] of Object.entries(q.headers)) h.set(k, v); const req = new Request(u, { method: q.method, headers: h, body: ['GET', 'HEAD'].includes(q.method) ? undefined : Buffer.concat(bits) });
  const r = await (q.url === '/auth/login' ? login : site)(req, { ip: '1.2.3.4', user: q.headers['x-owner'] ? { id: 'matt' } : undefined }); const body = Buffer.from(await r.arrayBuffer()); if (body.length > 20e6) console.log('TOO BIG', q.url); const o = {}; r.headers.forEach((v, k) => { if (k !== 'content-length' || q.method === 'HEAD') o[k] = v; }); s.writeHead(r.status, o); s.end(body);
}).listen(8200, () => console.log('ready'));
