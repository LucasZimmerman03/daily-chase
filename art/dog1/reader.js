// runs the two small nets. Works in a web worker and in Node (for testing)
function dogNN(wasm, bin, J) {
  const X = wasm.exports, U8 = () => new Uint8Array(X.memory.buffer), al = (n) => { const p = X.alloc(n); if (!p) throw new Error('memory'); return p; };
  const base = al(bin.length); U8().set(bin, base); const wide = new Map(), tmp = al(65536);
  const W = (op, rows, n) => { const k = op.w; if (!wide.has(k)) { const s = (n + 7) & ~7, p = al(rows * s * 2); X.widen(base + op.w, p, rows, n, op.zw); wide.set(k, p); } return wide.get(k); };
  for (const n of ['seg', 'breed']) J[n].ops.forEach((o) => { if (o.t === 'c') W(o, o.co, o.k * o.k * o.ci); else if (o.t === 'd') W(o, 9, o.ci); });
  // px: RGB bytes, h x w x 3. Returns the last layer as numbers, plus its size
  return function run(name, px, h, w) {
    const net = J[name], T = {}, m0 = X.mark(), up = (a, b) => Math.ceil(a / b), p = al(px.length); U8().set(px, p); T[net.inp] = [p, h, w, 3]; const left = {}; net.ops.forEach((o, i) => { left[o.i] = i; if (o.j != null) left[o.j] = i; });
    let free = []; const get = (n) => { let b = -1; free.forEach((f, i) => { if (f[1] >= n && (b < 0 || f[1] < free[b][1])) b = i; }); if (b >= 0) return free.splice(b, 1)[0]; return [al(n), n]; }, own = {};
    net.ops.forEach((o, i) => {
      const [ip, ih, iw, ic] = T[o.i]; let oh = ih, ow = iw, oc = ic;
      if (o.t === 'c') { oh = up(ih, o.s); ow = up(iw, o.s); oc = o.co; } else if (o.t === 'd') { oh = up(ih, o.s); ow = up(iw, o.s); } else if (o.t === 'p') oh = ow = 1; else if (o.t === 'k') { const j = T[o.j]; oh = j[1]; ow = j[2]; oc = ic + j[3]; }
      const q = get(oh * ow * oc + 16), op = q[0]; own[o.o] = q; T[o.o] = [op, oh, ow, oc];
      if (o.t === 'c') X.conv(ip, ih, iw, ic, o.zx, op, oh, ow, oc, o.zo, W(o), base + o.b, o.m, o.k, o.s, tmp);
      else if (o.t === 'd') X.dwconv(ip, ih, iw, ic, o.zx, op, oh, ow, o.zo, W(o), base + o.b, o.m, o.s, o.dl);
      else if (o.t === 'a') X.add(ip, o.za, o.ma, T[o.j][0], o.zb, o.mb, op, o.zo, oh * ow * oc);
      else if (o.t === 'p') X.avg(ip, ih * iw, ic, op);
      else { const M = U8(), g = new Uint8Array(ic); for (let c = 0; c < ic; c++) g[c] = Math.min(255, Math.round(M[ip + c] * o.m)); const j = T[o.j]; for (let c = 0; c < oh * ow; c++) { M.set(g, op + c * oc); M.copyWithin(op + c * oc + ic, j[0] + c * j[3], j[0] + (c + 1) * j[3]); } }
      [o.i, o.j].forEach((x) => { if (x != null && left[x] === i && own[x]) { free.push(own[x]); delete own[x]; } });
    });
    const [op, oh, ow, oc] = T[net.out], M = U8(), out = new Float32Array(oh * ow * oc); for (let i = 0; i < out.length; i++) out[i] = (M[op + i] - net.z) * net.s; X.release(m0); return { d: out, h: oh, w: ow, c: oc };
  };
}
// Works out a dog's breed and cuts it out of a photo, entirely on this device. Models: MobileNet v2 and DeepLab v3 by Google (Apache 2.0, see NOTICE.txt).
let run = null, J = null;
const SIMD = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } };
async function big(url, total, say) { const r = await fetch(url); if (!r.ok) throw new Error('download'); if (!r.body || !r.body.getReader) return new Uint8Array(await r.arrayBuffer()); const rd = r.body.getReader(), out = new Uint8Array(total); let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; if (n + value.length > total) throw new Error('download'); out.set(value, n); n += value.length; say(n / total); } if (n !== total) throw new Error('download'); return out; }
async function boot() { if (run) return; const say = (p) => postMessage({ load: p }); say(0); const [w, j] = await Promise.all([fetch(SIMD() ? 'dog-simd.wasm' : 'dog.wasm').then((r) => { if (!r.ok) throw new Error('download'); return r.arrayBuffer(); }), fetch('dog.json').then((r) => { if (!r.ok) throw new Error('download'); return r.json(); })]); const bin = await big('dog.bin', j.bytes, say), m = await WebAssembly.instantiate(w, {}); J = j; run = dogNN(m.instance, bin, J); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// shrink part of an RGBA picture to tw x th RGB (averaging, so small details don't sparkle); outside the picture is grey
function fit(px, w, h, x0, y0, cw, ch, tw, th) { const o = new Uint8Array(tw * th * 3), sx = cw / tw, sy = ch / th, n = Math.min(3, Math.max(1, Math.ceil(Math.max(sx, sy)))); for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { let r = 0, g = 0, b = 0; for (let a = 0; a < n; a++) for (let c = 0; c < n; c++) { const X = Math.floor(x0 + (x + (c + 0.5) / n) * sx), Y = Math.floor(y0 + (y + (a + 0.5) / n) * sy); if (X < 0 || Y < 0 || X >= w || Y >= h) { r += 128; g += 128; b += 128; } else { const i = (Y * w + X) * 4; r += px[i]; g += px[i + 1]; b += px[i + 2]; } } const i = (y * tw + x) * 3, k = n * n; o[i] = r / k; o[i + 1] = g / k; o[i + 2] = b / k; } return o; }
const PET = [12, 8, 17, 13, 10, 3];            // dog first; fluffy dogs sometimes look like a cat, sheep, horse or cow to it
function find(px, w, h) {
  const S = 385, k = S / Math.max(w, h), W = Math.max(33, Math.round(w * k)), H = Math.max(33, Math.round(h * k)), r = run('seg', fit(px, w, h, 0, 0, w, h, W, H), H, W), gw = r.w, gh = r.h, P = new Float32Array(gw * gh), D = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) { let m = -1e9, s = 0; for (let c = 0; c < 21; c++) m = Math.max(m, r.d[i * 21 + c]); for (let c = 0; c < 21; c++) s += Math.exp(r.d[i * 21 + c] - m); PET.forEach((c, n) => { const p = Math.exp(r.d[i * 21 + c] - m) / s; P[i] += n < 5 ? p : p * 0.6; if (!n) D[i] = p; }); }
  // smooth it up to a finer grid, then keep the biggest single animal
  const mw = Math.min(256, w), mh = Math.max(1, Math.round(h * mw / w)), M = new Uint8Array(mw * mh), at = (A, x, y) => { const fx = clamp(x / (mw - 1) * (gw - 1), 0, gw - 1), fy = clamp(y / (mh - 1) * (gh - 1), 0, gh - 1), a = Math.floor(fx), b = Math.floor(fy), c = Math.min(gw - 1, a + 1), d = Math.min(gh - 1, b + 1), u = fx - a, v = fy - b; return (A[b * gw + a] * (1 - u) + A[b * gw + c] * u) * (1 - v) + (A[d * gw + a] * (1 - u) + A[d * gw + c] * u) * v; };
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) M[y * mw + x] = at(P, x, y) > 0.5 ? 1 : 0;
  const seen = new Uint8Array(mw * mh); let best = null; for (let i = 0; i < mw * mh; i++) { if (!M[i] || seen[i]) continue; const st = [i], q = []; seen[i] = 1; while (st.length) { const p = st.pop(); q.push(p); const x = p % mw; [x > 0 ? p - 1 : -1, x < mw - 1 ? p + 1 : -1, p - mw, p + mw].forEach((z) => { if (z >= 0 && z < mw * mh && M[z] && !seen[z]) { seen[z] = 1; st.push(z); } }); } const dogness = q.reduce((t, p) => t + at(D, p % mw, Math.floor(p / mw)), 0), v = q.length * 0.4 + dogness; if (!best || v > best.v) best = { v, q }; }
  if (!best || best.q.length < mw * mh * 0.012) return null; const K = new Uint8Array(mw * mh); let x0 = mw, y0 = mh, x1 = 0, y1 = 0; best.q.forEach((p) => { K[p] = 1; const x = p % mw, y = Math.floor(p / mw); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
  return { K, mw, mh, box: [x0 / mw, y0 / mh, (x1 + 1) / mw, (y1 + 1) / mh] };
}
function breeds(px, w, h, box) {
  const T = new Float32Array(J.names.length), add = (x0, y0, s, k) => { const im = fit(px, w, h, x0, y0, s, s, 224, 224), fl = im.slice(); for (let y = 0; y < 224; y++) for (let x = 0; x < 224; x++) for (let c = 0; c < 3; c++) fl[(y * 224 + x) * 3 + c] = im[(y * 224 + 223 - x) * 3 + c]; [im, fl].forEach((q) => { const o = run('breed', q, 224, 224).d; let m = -1e9, s2 = 0; o.forEach((v) => { m = Math.max(m, v); }); o.forEach((v) => { s2 += Math.exp(v - m); }); o.forEach((v, i) => { T[i] += k * Math.exp(v - m) / s2 / 2; }); }); };
  if (box) { const bw = (box[2] - box[0]) * w, bh = (box[3] - box[1]) * h, cx = (box[0] + box[2]) / 2 * w, cy = (box[1] + box[3]) / 2 * h, s = Math.max(bw, bh); add(cx - s * 0.56, cy - s * 0.56, s * 1.12, 0.6); const t = Math.min(s, Math.min(bw, bh) * 1.25); add(cx - t / 2, box[1] * h - t * 0.04, t, 0.4); }      // the whole dog, then a closer look at the top (usually the head)
  else { const s = Math.min(w, h); add((w - s) / 2, (h - s) / 2, s, 1); }
  return [...T].map((p, i) => ({ i, p })).sort((a, b) => b.p - a.p).slice(0, 12);
}
onmessage = async (e) => {
  const { id, px, w, h, warm } = e.data; try { await boot(); if (warm) { postMessage({ id }); return; } const t = performance.now(), P = new Uint8ClampedArray(px), f = find(P, w, h), top = breeds(P, w, h, f && f.box); if (!f) { postMessage({ id, found: false, top, ms: performance.now() - t }); return; }
    // the cut-out itself, a little inside the edge so the background doesn't bleed in
    const cw = f.mw, ch = f.mh, rgb = fit(P, w, h, 0, 0, w, h, cw, ch), crop = new Uint8ClampedArray(cw * ch * 4), inside = new Uint8Array(cw * ch), R = 2; for (let i = 0; i < cw * ch; i++) { crop[i * 4] = rgb[i * 3]; crop[i * 4 + 1] = rgb[i * 3 + 1]; crop[i * 4 + 2] = rgb[i * 3 + 2]; crop[i * 4 + 3] = 255; const x = i % cw, y = Math.floor(i / cw); inside[i] = f.K[i] && x >= R && y >= R && x < cw - R && y < ch - R && f.K[i - R] && f.K[i + R] && f.K[i - R * cw] && f.K[i + R * cw] ? 1 : 0; }
    postMessage({ id, found: true, box: f.box, top, crop: crop.buffer, inside: inside.buffer, mask: f.K.buffer, cw, ch, ms: performance.now() - t }, [crop.buffer, inside.buffer]);
  } catch (x) { postMessage({ id, err: String(x && x.message || x) }); }
};
