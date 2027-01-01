/* Finds prints on a photographed album page. Classic image processing only:
   blur, gradients, a Hough line search, then rectangles scored by how much edge they have.
   It reads pixels to place boxes; it never writes any. Input is RGBA, about 1000px wide. */
(function (root) {
  const D = Math.PI / 180;

  function box1(src, w, h, r, vertical) {           // running mean along one axis
    const out = new Float32Array(w * h), n = vertical ? h : w, m = vertical ? w : h, step = vertical ? w : 1;
    for (let j = 0; j < m; j++) {
      const o = vertical ? j : j * w; let s = 0, c = 0;
      for (let i = 0; i < Math.min(r, n); i++) { s += src[o + i * step]; c++; }
      for (let i = 0; i < n; i++) {
        if (i + r < n) { s += src[o + (i + r) * step]; c++; }
        if (i - r - 1 >= 0) { s -= src[o + (i - r - 1) * step]; c--; }
        out[o + i * step] = s / c;
      }
    }
    return out;
  }

  // Thin, signed edge strength for lines running along one axis
  function edges(chs, w, h, vertical) {
    const E = new Float32Array(w * h), G = new Float32Array(w * h), d = vertical ? 1 : w;
    for (const [ch, k] of chs) {
      const s = box1(ch, w, h, 5, vertical);
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
        const i = y * w + x, g = k * ((s[i + d] - s[i - d]) + (s[i + 2 * d] - s[i - 2 * d])) / 2;
        if (Math.abs(g) > Math.abs(G[i])) G[i] = g;
      }
    }
    for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
      const i = y * w + x, a = Math.abs(G[i]);
      if (a > 2.2 && a >= Math.abs(G[i - d]) && a > Math.abs(G[i + d])) E[i] = G[i];
    }
    return E;
  }

  // Hough search limited to near-upright lines. Works in (along, across) so both directions share it.
  function lines(E, w, h, vertical, opt) {
    const nA = vertical ? h : w, nC = vertical ? w : h, at = vertical ? (a, c) => a * w + c : (a, c) => c * w + a;
    const pts = [];
    for (let a = 0; a < nA; a++) for (let c = 0; c < nC; c++) { const e = E[at(a, c)]; if (e) pts.push([a, c, Math.min(1, .35 + Math.abs(e) / 14)]); }
    const T = []; for (let t = -opt.tilt; t <= opt.tilt + 1e-6; t += .5) T.push(Math.tan(t * D));
    const off = Math.ceil(nA * T[T.length - 1]) + 2, R = nC + 2 * off, acc = new Float32Array(T.length * R);
    const mid = nA / 2;
    const vote = (p, s) => { for (let k = 0; k < T.length; k++) acc[k * R + Math.round(p[1] - T[k] * (p[0] - mid) + off)] += s * p[2]; };
    for (const p of pts) vote(p, 1);
    const grid = new Map(); pts.forEach((p, i) => grid.set(p[0] * nC + p[1], i));
    const used = new Uint8Array(pts.length), out = [];
    for (let it = 0; it < opt.max; it++) {
      let b = 0, bi = -1; for (let i = 0; i < acc.length; i++) if (acc[i] > b) { b = acc[i]; bi = i; }
      if (b < opt.minLen * .45) break;
      const k = Math.floor(bi / R), m = T[k], c0 = (bi % R) - off - m * 0;
      const hit = [];
      for (let a = 0; a < nA; a++) {
        const c = Math.round(c0 + m * (a - mid)); let f = -1;
        for (const dc of [0, 1, -1, 2, -2]) { const g = grid.get(a * nC + c + dc); if (g !== undefined && !used[g] && c + dc >= 0 && c + dc < nC) { f = g; break; } }
        if (f >= 0) hit.push(f);
      }
      let run = [], any = false;
      const flush = () => {
        if (run.length > 1) {
          const len = pts[run[run.length - 1]][0] - pts[run[0]][0];
          if (len >= opt.minLen && run.length > len * .5) {
            let sa = 0, sc = 0, saa = 0, sac = 0; const n = run.length;
            for (const i of run) { const [a, c] = pts[i]; sa += a; sc += c; saa += a * a; sac += a * c; }
            const mm = (n * sac - sa * sc) / (n * saa - sa * sa), q = (sc - mm * sa) / n;
            out.push({ m: mm, q, a0: pts[run[0]][0], a1: pts[run[run.length - 1]][0] });
            any = true;
          }
          for (const i of run) { used[i] = 1; vote(pts[i], -1); }
        } else for (const i of run) { used[i] = 1; vote(pts[i], -1); }
        run = [];
      };
      for (const i of hit) { if (run.length && pts[i][0] - pts[run[run.length - 1]][0] > opt.gap) flush(); run.push(i); }
      flush();
      if (!hit.length) acc[bi] = 0;
    }
    return out;
  }

  function merge(L) {                                // join pieces that lie on the same line
    L = L.map(l => ({ ...l })); let ch = true;
    while (ch) {
      ch = false;
      for (let i = 0; i < L.length && !ch; i++) for (let j = i + 1; j < L.length && !ch; j++) {
        const p = L[i], q = L[j], c = (Math.max(p.a0, q.a0) + Math.min(p.a1, q.a1)) / 2;
        if (Math.max(p.a0, q.a0) - Math.min(p.a1, q.a1) > 160) continue;
        if (Math.abs(p.m - q.m) > .035 || Math.abs(p.m * c + p.q - q.m * c - q.q) > 2.5) continue;
        const lp = p.a1 - p.a0, lq = q.a1 - q.a0, b = lp >= lq ? p : q;
        const a0 = Math.min(p.a0, q.a0), a1 = Math.max(p.a1, q.a1);
        L[i] = { m: (p.m * lp + q.m * lq) / (lp + lq), a0, a1 };
        const mp = (p.a0 + p.a1) / 2, mq = (q.a0 + q.a1) / 2;
        L[i].q = ((p.m * mp + p.q) * lp + (q.m * mq + q.q) * lq) / (lp + lq) - L[i].m * (mp * lp + mq * lq) / (lp + lq);
        L.splice(j, 1); ch = true;
      }
    }
    return L;
  }

  const area = q => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
  function clip(P, Q) {                              // overlap of two convex shapes
    let out = P;
    for (let i = 0; i < Q.length && out.length; i++) {
      const a = Q[i], b = Q[(i + 1) % Q.length], s = p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]), n = [];
      for (let j = 0; j < out.length; j++) {
        const p = out[j], q = out[(j + 1) % out.length], sp = s(p), sq = s(q);
        if (sp >= 0) n.push(p);
        if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); n.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
      }
      out = n;
    }
    return out;
  }
  const overlap = (P, Q) => { const c = clip(P, Q); if (c.length < 3) return 0; let s = 0; for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };

  function detect(img, debug) {
    const { data, width: w, height: h } = img, N = w * h;
    let L = new Float32Array(N), C = new Float32Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) { L[i] = .3 * data[j] + .59 * data[j + 1] + .11 * data[j + 2]; C[i] = (data[j] + data[j + 1]) / 2 - data[j + 2]; }
    L = box1(box1(L, w, h, 1, false), w, h, 1, true); C = box1(box1(C, w, h, 2, false), w, h, 2, true);
    const ch = [[L, 1], [C, 1]];
    const EV = edges(ch, w, h, true), EH = edges(ch, w, h, false);

    // "ink" = clearly picture, as opposed to blank album page or a white border
    const ink = new Uint8Array(N), Ls = box1(box1(L, w, h, 10, false), w, h, 10, true);
    const sorted = Float32Array.from(L).sort(), paper = sorted[Math.floor(N * .8)];
    for (let i = 0; i < N; i++) ink[i] = (L[i] < paper - 42 || L[i] - Ls[i] < -14) ? 1 : 0;
    const S = new Float64Array((w + 1) * (h + 1)), W1 = w + 1;
    for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += ink[y * w + x]; S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + r; } }
    const inkIn = (x0, y0, x1, y1) => { x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(w, Math.round(x1)); y1 = Math.min(h, Math.round(y1)); if (x1 <= x0 || y1 <= y0) return 0; return (S[y1 * W1 + x1] - S[y0 * W1 + x1] - S[y1 * W1 + x0] + S[y0 * W1 + x0]) / ((x1 - x0) * (y1 - y0)); };

    const S1 = new Float64Array(W1 * (h + 1)), S2 = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) { let p = 0, q = 0; for (let x = 0; x < w; x++) { const v = L[y * w + x]; p += v; q += v * v; S1[(y + 1) * W1 + x + 1] = S1[y * W1 + x + 1] + p; S2[(y + 1) * W1 + x + 1] = S2[y * W1 + x + 1] + q; } }
    const spread = (x0, y0, x1, y1) => { x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(w, Math.round(x1)); y1 = Math.min(h, Math.round(y1)); const n = (x1 - x0) * (y1 - y0), f = A => A[y1 * W1 + x1] - A[y0 * W1 + x1] - A[y1 * W1 + x0] + A[y0 * W1 + x0], m = f(S1) / n; return Math.sqrt(Math.max(0, f(S2) / n - m * m)); };
    const o = { tilt: 9, max: 420, minLen: 28, gap: 9 };
    // For each line, running totals along it: edge found, blank on the low side, blank on the high side
    const profile = (l, E, vertical) => {
      const nA = vertical ? h : w, nC = vertical ? w : h, px = vertical ? (a, c) => a * w + c : (a, c) => c * w + a;
      l.e = new Float32Array(nA + 1); l.lo = new Float32Array(nA + 1); l.hi = new Float32Array(nA + 1); l.st = new Float32Array(nA + 1);
      for (let a = 0; a < nA; a++) {
        const c = Math.round(l.m * a + l.q); let e = 0, g = 0, lo = 1, hi = 1;
        if (c >= 0 && c < nC) {
          for (const d of [0, 1, -1, 2, -2]) if (c + d >= 0 && c + d < nC && E[px(a, c + d)]) { e = 1; g = Math.abs(E[px(a, c + d)]); break; }
          for (const d of [4, 6, 8]) { if (c - d >= 0 && ink[px(a, c - d)]) lo = 0; if (c + d < nC && ink[px(a, c + d)]) hi = 0; }
        } else lo = hi = 0;
        if (l.edge) { e = .75; g = 0; lo = hi = 1; }
        l.e[a + 1] = l.e[a] + e; l.lo[a + 1] = l.lo[a] + lo; l.hi[a + 1] = l.hi[a] + hi; l.st[a + 1] = l.st[a] + Math.min(g, 40) / 40;
      }
      return l;
    };
    const avg = (A, a0, a1) => { a0 = Math.max(0, Math.round(a0)); a1 = Math.min(A.length - 1, Math.round(a1)); return a1 > a0 ? (A[a1] - A[a0]) / (a1 - a0) : 0; };
    const role = (ls, side) => ls.map(l => {
      const n = l.a1 - l.a0, bl = avg(l[side], l.a0, l.a1), st = avg(l.st, l.a0, l.a1);
      return [l, l.edge ? 1e9 : n * (bl * avg(l.e, l.a0, l.a1) + st * .7), bl, st];
    }).filter(r => r[2] > .45 || r[3] > .5).sort((a, b) => b[1] - a[1]).slice(0, 75).map(r => r[0]);
    const prep = (E, vertical) => {
      const nA = vertical ? h : w, nC = vertical ? w : h;
      const ls = merge(lines(E, w, h, vertical, o)).filter(l => l.a1 - l.a0 > 50);
      ls.push({ m: 0, edge: true, q: 0, a0: 0, a1: nA }, { m: 0, edge: true, q: nC - 1, a0: 0, a1: nA });
      return ls.map(l => profile(l, E, vertical));
    };
    const V = prep(EV, true), H = prep(EH, false);
    const LS = role(V, 'lo'), RS = role(V, 'hi'), TS = role(H, 'lo'), BS = role(H, 'hi');

    const at = (l, a) => l.m * a + l.q, minS = 62, cands = [];
    const cover = (l, a0, a1) => (Math.min(l.a1, a1) - Math.max(l.a0, a0)) / (a1 - a0);
    const sideScore = (l, a0, a1, out) => { const e = avg(l.e, a0 + 2, a1 - 2); return e * (.55 + .45 * Math.max(avg(l[out], a0 + 3, a1 - 3), avg(l.st, a0, a1))); };
    for (const l of LS) for (const r of RS) {
      if (l.edge && r.edge || Math.abs(l.m - r.m) > .17) continue;
      const ya = Math.max(l.a0, r.a0), yb = Math.min(l.a1, r.a1); if (yb - ya < 20) continue;
      const ym = (ya + yb) / 2, xl = at(l, ym), xr = at(r, ym); if (xr - xl < minS) continue;
      const pre = (ls, side) => ls.filter(t => cover(t, xl, xr) > .15 && (t.edge || Math.abs((l.m + r.m) / 2 + t.m) < .1)).map(t => ({ t, y: at(t, (xl + xr) / 2), s: sideScore(t, xl, xr, side) })).filter(t => t.s > .15);
      const ts = pre(TS, 'lo'), bs = pre(BS, 'hi');
      for (const T of ts) for (const B of bs) {
        const hh = B.y - T.y, ww = xr - xl; if (hh < minS || ww / hh > 2.3 || hh / ww > 2.3 || T.t.edge && B.t.edge || Math.abs(T.t.m - B.t.m) > .17) continue;
        const sl = sideScore(l, T.y, B.y, 'lo'), sr = sideScore(r, T.y, B.y, 'hi');
        const s = [sl, sr, T.s, B.s], ss = [...s].sort((a, b) => a - b); if (ss[1] < .45 || ss[0] < .12) continue;
        const base = (ss[0] * .8 + ss[1] + ss[2] + ss[3]) / 3.8; if (base < .5) continue;
        const ux = at(l, T.y), lx = at(l, B.y), rx = at(r, T.y), sx = at(r, B.y);
        const x0 = (ux + lx) / 2, x1 = (rx + sx) / 2, fill = inkIn(x0, T.y, x1, B.y); if (fill < .25) continue;
        const ob = [l.edge ? .8 : avg(l.lo, T.y + 3, B.y - 3), r.edge ? .8 : avg(r.hi, T.y + 3, B.y - 3), T.t.edge ? .8 : avg(T.t.lo, xl + 3, xr - 3), B.t.edge ? .8 : avg(B.t.hi, xl + 3, xr - 3)];
        const blank = (ob[0] + ob[1] + ob[2] + ob[3]) / 4; if (blank < .5 || ob.filter(v => v < .35).length > 1 || [l, r, T.t, B.t].filter(z => z.edge).length > 1) continue;
        const clean = Math.min(Math.max(ob[0], avg(l.st, T.y, B.y)), Math.max(ob[1], avg(r.st, T.y, B.y)), Math.max(ob[2], avg(T.t.st, xl, xr)), Math.max(ob[3], avg(B.t.st, xl, xr)));
        if (spread(x0, T.y, x1, B.y) < 24) continue;
        const bx = Math.min(ww, hh) * .2;
        const em = Math.min(inkIn(x0, T.y, x0 + bx, B.y), inkIn(x1 - bx, T.y, x1, B.y), inkIn(x0, T.y, x1, T.y + bx), inkIn(x0, B.y - bx, x1, B.y));
        const score = base + .2 * Math.min(1, fill / .7) + .15 * Math.min(1, em / .4) - .04 * [l, r, T.t, B.t].filter(z => z.edge).length;
        if (score > .85) cands.push({ base, mid: spread(x0 + ww * .2, T.y + hh * .2, x1 - ww * .2, B.y - hh * .2), ne: [l, r, T.t, B.t].filter(z => z.edge).length, obs: [...ob].sort((a, b) => a - b), clean, blank, min: ss[0], ink: fill * ww * hh, l, r, t: T.t, b: B.t, score, s, fill, em, a: ww * hh });
      }
    }
    cands.sort((p, q) => q.score - p.score);
    const cross = (v, t) => { const y = (t.m * v.q + t.q) / (1 - t.m * v.m); return [v.m * y + v.q, y]; };
    const top = [];
    for (const c of cands.slice(0, 60000)) {
      if (top.length >= 900) break;
      c.q = [cross(c.l, c.t), cross(c.r, c.t), cross(c.r, c.b), cross(c.l, c.b)]; c.a = area(c.q);
      if (top.every(t => { const v = overlap(t.q, c.q); return v / (t.a + c.a - v) < .95; })) top.push(c);
    }
    const picked = (top.forEach(c => { c.gut = gutter(c, inkIn); }), choose(top, w, h));
    if (debug) return { picked, V, H, LS, RS, TS, BS, cands: top, total: cands.length, ink };
    // A print sliced off by the left or right side of the shot belongs to the facing page
    const cut = c => { const xs = c.q.map(p => p[0]); return Math.max(...xs) - Math.min(...xs) < w * .3 && ((xs[0] < 4 && xs[3] < 4) || (xs[1] > w - 5 && xs[2] > w - 5)); };
    const out = c => c.q.map(([x, y]) => [Math.min(1, Math.max(0, x / w)), Math.min(1, Math.max(0, y / h))]);
    return { found: picked.filter(c => !cut(c)).map(out), others: top.filter(c => !c.group).sort((a, b) => b.val - a.val).slice(0, 400).map(out) };
  }
  // A blank channel right across a box, with picture on both sides of it, means two prints
  function gutter(c, inkIn) {
    const q = c.q, x0 = (q[0][0] + q[3][0]) / 2 + 6, x1 = (q[1][0] + q[2][0]) / 2 - 6, y0 = (q[0][1] + q[1][1]) / 2 + 6, y1 = (q[2][1] + q[3][1]) / 2 - 6;
    let worst = 0;
    for (let f = .14; f <= .86; f += .012) {
      const y = y0 + f * (y1 - y0), x = x0 + f * (x1 - x0);
      if (inkIn(x0, y - 2, x1, y + 3) < .07) worst = Math.max(worst, Math.min(inkIn(x0, y0, x1, y), inkIn(x0, y, x1, y1)));
      if (inkIn(x - 2, y0, x + 3, y1) < .07) worst = Math.max(worst, Math.min(inkIn(x0, y0, x, y1), inkIn(x, y0, x1, y1)));
    }
    return Math.min(1, worst / .3);
  }
  const PARAM = { base: 1.117, pow: 0.175, gut: 0.446, fill: 0.205, em: 0.03, emf: 0.258, edge: 0.012, ob: 0.012, mid: 21.797, split: 0.144, sgut: 0.331, cov: 0.57, clean: 0.537, grow: 0.022, gmin: 0.889, smin: 0.781, ov: 0.102 };
  function choose(top, w, h, P = PARAM) {
    for (const c of top) {
      c.group = false;
      c.score = c.base + P.fill * Math.min(1, c.fill / .7) + P.em * Math.min(1, c.em / P.emf) - P.edge * c.ne + P.ob * c.obs[1] - (c.mid < P.mid ? .3 : 0) - (c.ne && c.obs[1] < .5 ? .3 : 0);
      c.val = (c.score - P.base - P.gut * c.gut) * Math.pow(c.a / (w * h), P.pow);
    }
    const good = top.filter(c => c.val > 0);
    // A box that is better explained by two or more smaller boxes is a group of prints, not a print
    for (const c of [...good].sort((a, b) => a.a - b.a)) {
      const inside = good.filter(t => t !== c && !t.group && t.a < .75 * c.a && t.min > P.smin && t.clean > P.clean && overlap(t.q, c.q) > .94 * t.a).sort((a, b) => b.val - a.val), set = [];
      for (const t of inside) if (set.every(u => overlap(u.q, t.q) < .12 * Math.min(u.a, t.a))) set.push(t);
      if (set.length < 2) continue;
      const ink = set.reduce((s, t) => s + t.ink, 0), sc = set.reduce((s, t) => s + t.score * t.ink, 0) / ink;
      if (ink > P.cov * c.ink && sc > c.score - P.split - P.sgut * c.gut) c.group = true;
    }
    const left = good.filter(c => !c.group).sort((a, b) => b.val - a.val), out = [];
    while (left.length && out.length < 14) {
      const c = left.shift();
      if (out.every(t => overlap(t.q, c.q) < P.ov * Math.min(t.a, c.a))) out.push(c);
    }
    // Step out from the picture to the edge of its white border, where there is one
    for (let i = 0; i < out.length; i++) {
      let best = out[i]; const s = Math.sqrt(best.a), o = out[i];
      for (const t of top) {
        if (t.a <= best.a || t.a > o.a * 1.45 || t.score < o.score - P.grow || t.min < P.gmin || overlap(t.q, o.q) < .985 * o.a) continue;
        if (t.q.some((p, k) => Math.hypot(p[0] - o.q[k][0], p[1] - o.q[k][1]) > .13 * s)) continue;
        if (t.ink > o.ink * 1.06) continue;
        if (out.some((u, k) => k !== i && overlap(u.q, t.q) > P.ov * Math.min(u.a, t.a))) continue;
        best = t;
      }
      out[i] = best;
    }
    return out;
  }
  root.PARAM = PARAM; root.choose = choose;
  root.PrintFinder = { detect, overlap, area };
})(typeof self !== 'undefined' ? self : globalThis);
if (typeof WorkerGlobalScope !== 'undefined') self.onmessage = e => {
  try { self.postMessage({ id: e.data.id, ...self.PrintFinder.detect(e.data) }); } catch (err) { self.postMessage({ id: e.data.id, found: [], others: [], error: String(err) }); }
};
