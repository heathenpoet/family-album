/* Packs files into an ordinary .zip, uncompressed, without changing a byte of them */
(function (root) {
  const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = b => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  root.Zip = class {
    constructor() { this.parts = []; this.dir = []; this.at = 0; const d = new Date(); this.t = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1; this.d = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate(); }
    async add(name, data) {
      const blob = data instanceof Blob ? data : new Blob([data]), n = new TextEncoder().encode(name), sum = crc(new Uint8Array(await blob.arrayBuffer()));
      const common = v => { v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint16(4, 0, true); v.setUint16(6, this.t, true); v.setUint16(8, this.d, true); v.setUint32(10, sum, true); v.setUint32(14, blob.size, true); v.setUint32(18, blob.size, true); v.setUint16(22, n.length, true); };
      const h = new Uint8Array(30), c = new Uint8Array(46); new DataView(h.buffer).setUint32(0, 0x04034b50, true); common(new DataView(h.buffer, 4));
      const cv = new DataView(c.buffer); cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(new DataView(c.buffer, 6)); cv.setUint32(42, this.at, true);
      this.parts.push(h, n, blob); this.dir.push(c, n); this.at += 30 + n.length + blob.size; if (this.at > 4e9) throw new Error('too big');
    }
    done() { const size = this.dir.reduce((s, x) => s + x.length, 0), e = new Uint8Array(22), v = new DataView(e.buffer), k = this.dir.length / 2; v.setUint32(0, 0x06054b50, true); v.setUint16(8, k, true); v.setUint16(10, k, true); v.setUint32(12, size, true); v.setUint32(16, this.at, true); return new Blob([...this.parts, ...this.dir, e], { type: 'application/zip' }); }
  };
  // Opens a zip made here, or the same files zipped again by a Mac or PC
  root.Zip.open = async file => {
    const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 66000)).arrayBuffer()), t = new DataView(tail.buffer); let e = tail.length - 22; while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not a zip');
    const size = t.getUint32(e + 12, true), from = t.getUint32(e + 16, true), d = new Uint8Array(await file.slice(from, from + size).arrayBuffer()), v = new DataView(d.buffer), out = new Map();
    for (let p = 0; p + 46 <= d.length && v.getUint32(p, true) === 0x02014b50;) {
      const how = v.getUint16(p + 10, true), sum = v.getUint32(p + 16, true), packed = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(d.subarray(p + 46, p + 46 + n)); p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (name.endsWith('/') || name.startsWith('__MACOSX')) continue;
      out.set(name.normalize('NFC'), async () => {
        const h = new DataView(await file.slice(at, at + 30).arrayBuffer()), s = at + 30 + h.getUint16(26, true) + h.getUint16(28, true); let b = file.slice(s, s + packed);
        if (how === 8) b = await new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob(); else if (how) throw new Error('unknown packing');
        if (crc(new Uint8Array(await b.arrayBuffer())) !== sum) throw new Error('damaged'); return b;
      });
    }
    return out;
  };
})(self);
