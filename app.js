'use strict';
/* Asset Builder — Zombie City + Rotwood. Plain JS, no dependencies. */
(async function () {
const $ = s => document.querySelector(s);
const DPR = Math.min(window.devicePixelRatio || 1, 3);
const c2w = (cx, cy) => [(cx - cy) * 32, (cx + cy) * 16];
const w2c = (wx, wy) => [(wx / 32 + wy / 16) / 2, (wy / 16 - wx / 32) / 2];
const DIRN = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
const CAT_ORDER = ['Ground tiles', 'Upper floor tiles', 'Roof tiles', 'Walls & doors', 'Roofs', 'Structure', 'Interior props', 'Exterior props', 'Nature', 'Vehicles', 'Characters', 'Zombies', 'Survivor layers', 'Corpses', 'Decals', 'FX', 'Lights', 'UI'];
const FINE = new Set(['Vehicles', 'Decals', 'Corpses', 'FX', 'Lights']);
const PACKS = { zc: 'Zombie City', rw: 'Rotwood' };
const LS_MAP = 'rzc-asset-builder-map-v1', LS_AUTO = 'rzc-asset-builder-autosave-v1';

const man = await (await fetch('manifest.json')).json();
const A = man.assets, byId = Object.create(null);
A.forEach(e => { byId[e.id] = e; e.placeable = e.kind !== 'ui'; });

/* ---------- images ---------- */
const imgs = new Map(); const imgErrors = [];
function img(path) {
  let i = imgs.get(path);
  if (!i) { i = new Image(); i.onerror = () => imgErrors.push(path); i.src = path; imgs.set(path, i); }
  return i;
}
const ok = i => i.complete && i.naturalWidth > 0;
const sc = document.createElement('canvas'); sc.width = sc.height = 1;
const scx = sc.getContext('2d', { willReadFrequently: true });
const alphaAt = (im, x, y) => { scx.clearRect(0, 0, 1, 1); scx.drawImage(im, x, y, 1, 1, 0, 0, 1, 1); return scx.getImageData(0, 0, 1, 1).data[3]; };

/* ---------- per-asset state / frames ---------- */
function defAnim(e) { for (const k of ['walk', 'idle', 'play', 'all', 'states', 'still']) if (e.anims[k]) return k; return Object.keys(e.anims)[0]; }
function applyPreset(e, st, key) {
  const p = e.presets[key]; if (!p) return;
  st.sex = p.body === 'body_female' ? 'f' : 'm'; st.outfit = { ...p.outfit }; st.preset = key;
}
function defState(e) {
  const st = { anim: defAnim(e), dir: 2, row: 0, col: 0 };
  if (e.layered) { st.shadow = true; applyPreset(e, st, 'commuter'); }
  return st;
}
const isFrames = e => e.frameMode === 'facing' || e.frameMode === 'state';
const isTile = e => !!e.tile;
const isRoofish = e => e.anchor.type === 'roof' || e.kind === 'roof';

function layerPaths(e, st, anim) {
  const sex = st.sex === 'f' ? 'f' : 'm', out = [];
  const add = n => { const f = n && e.layerFiles[n] && e.layerFiles[n][anim]; if (f) out.push(f); };
  for (const slot of e.drawOrder) {
    if (slot === 'shadow') { if (st.shadow !== false) add(e.shadow[sex === 'f' ? 'female' : 'male']); }
    else if (slot === 'body') add(sex === 'f' ? 'body_female' : 'body_male');
    else {
      const item = st.outfit && st.outfit[slot]; if (!item) continue;
      const v = e.slots[slot].variants.find(v => v.item === item); if (v) add(sex === 'f' ? v.female : v.male);
    }
  }
  return out;
}
function frameSpec(e, st, t) {
  if (e.tile) return { file: e.file, sx: e.region[0], sy: e.region[1], fw: e.region[2], fh: e.region[3], col: 0, row: 0 };
  let an = e.anims[st.anim] || e.anims[defAnim(e)], col, hf = an.hframes || e.hframes;
  if (isFrames(e)) {
    col = st.cycle ? Math.floor(t * (st.fps || 2)) % e.hframes : Math.min(st.col || 0, e.hframes - 1); hf = e.hframes;
  } else {
    const fr = an.frames, fps = st.fps || an.fps || 8; col = fr[Math.floor(t * fps) % fr.length];
  }
  const row = e.dirs8 ? st.dir || 0 : Math.min(st.row || 0, e.vframes - 1);
  const [fw, fh] = e.frame;
  const sp = { file: an.file || e.file, sx: col * fw, sy: row * fh, fw, fh, col, row };
  if (e.layered) sp.files = layerPaths(e, st, st.anim in e.anims ? st.anim : defAnim(e));
  return sp;
}
function drawNode(ctx, e, st, t, nx, ny, z, flip) {
  const sp = frameSpec(e, st, t), dw = sp.fw * z, dh = sp.fh * z;
  let dx = nx + e.offset[0] * z; const dy = Math.round(ny + e.offset[1] * z);
  if (flip) dx = nx - (e.offset[0] + sp.fw) * z;
  dx = Math.round(dx);
  let missing = false;
  for (const f of (sp.files || [sp.file])) {
    const im = img(f); if (!ok(im)) { missing = true; continue; }
    if (flip) { ctx.save(); ctx.translate(dx + dw, dy); ctx.scale(-1, 1); ctx.drawImage(im, sp.sx, sp.sy, sp.fw, sp.fh, 0, 0, dw, dh); ctx.restore(); }
    else ctx.drawImage(im, sp.sx, sp.sy, sp.fw, sp.fh, dx, dy, dw, dh);
  }
  return !missing;
}
/* draw one frame fitted inside a W×H box (device px); returns true if images were ready */
function drawBox(ctx, e, st, t, W, H, pivot) {
  const sp = frameSpec(e, st, t);
  let s = Math.min(W / sp.fw, H / sp.fh) * 0.94; if (s >= 1) s = Math.min(Math.floor(s), 8);
  ctx.imageSmoothingEnabled = s < 1;
  const x0 = (W - sp.fw * s) / 2, y0 = (H - sp.fh * s) / 2;
  const nx = x0 - e.offset[0] * s, ny = y0 - e.offset[1] * s;
  const r = drawNode(ctx, e, st, t, nx, ny, s, false);
  if (pivot) {
    ctx.strokeStyle = '#ff5d73'; ctx.lineWidth = Math.max(1, DPR); ctx.beginPath();
    ctx.moveTo(nx - 7 * DPR, ny); ctx.lineTo(nx + 7 * DPR, ny); ctx.moveTo(nx, ny - 7 * DPR); ctx.lineTo(nx, ny + 7 * DPR); ctx.stroke();
    ctx.strokeStyle = '#ffffff55'; ctx.strokeRect(x0 + .5, y0 + .5, sp.fw * s, sp.fh * s);
  }
  return r;
}

/* ---------- map model ---------- */
let S = { tiles: {}, items: [], uid: 1 };
let ver = 0, cache = null, cacheVer = -1;
const cam = { x: 0, y: 0, z: 2 };
let tool = 'select', pick = null, sel = null, storey = 0, showGrid = true, showRoof = true, night = false;
let hover = null, drag = null, clockT = 0, autosaveT = 0;
const TST = { anim: 'still' };
const hist = [], redo = [];
const snapS = () => JSON.stringify({ t: S.tiles, i: S.items, u: S.uid });
function restoreS(js) { const o = JSON.parse(js); S = { tiles: o.t, items: o.i, uid: o.u }; ver++; if (sel && !S.items.find(i => i.uid === sel)) select(null); }
function pushHist(before) { hist.push(before); if (hist.length > 150) hist.shift(); redo.length = 0; ver++; dirtyAuto(); }
function undo() { if (!hist.length) return; redo.push(snapS()); restoreS(hist.pop()); dirtyAuto(); }
function redoF() { if (!redo.length) return; hist.push(snapS()); restoreS(redo.pop()); dirtyAuto(); }
function dirtyAuto() { autosaveT = performance.now() + 600; }

function nodeW(e, it) {
  let [x, y] = c2w(it.cx, it.cy); const a = e.anchor;
  if (a.type === 'edge') { if (a.edge === 'px') { x += 16; y += 8; } else { x -= 16; y += 8; } }
  else if (a.type === 'roof') y -= 40;
  else { x += a.dx; y += a.dy; }
  return [x, y];
}
function buildDraw() {
  const L = [];
  for (const k in S.tiles) {
    const e = byId[S.tiles[k]]; if (!e) continue; const [l, cx, cy, layer] = k.split('|');
    const [wx, wy] = c2w(+cx, +cy), roof = layer === 'r';
    L.push({ e, st: TST, l: +l, cls: roof ? 3 : 0, sy: wy, sx: wx, nx: wx, ny: wy - 48 * l - (roof ? 40 : 0), tile: true, key: k, roof });
  }
  for (const it of S.items) {
    const e = byId[it.id]; if (!e) continue; const [nx, ny] = nodeW(e, it);
    let cls = 2; if (e.kind === 'decal') cls = 1; else if (e.kind === 'roof') cls = 4; else if (e.kind === 'light') cls = 5;
    L.push({ e, st: it.st, l: it.l, cls, sy: ny, sx: nx, nx, ny: ny - 48 * it.l, it, flip: !!it.f, roof: cls === 4, light: cls === 5 });
  }
  L.sort((a, b) => a.l - b.l || a.cls - b.cls || a.sy - b.sy || a.sx - b.sx || ((a.it && a.it.uid) || 0) - ((b.it && b.it.uid) || 0));
  return L;
}
const getDraw = () => { if (cacheVer !== ver) { cache = buildDraw(); cacheVer = ver; } return cache; };
const dRect = d => {
  const sp = frameSpec(d.e, d.st, clockT), w = sp.fw, h = sp.fh;
  const x = d.flip ? d.nx - d.e.offset[0] - w : d.nx + d.e.offset[0];
  return [x, d.ny + d.e.offset[1], w, h];
};

/* ---------- snapping ---------- */
function variantFor(e, o) {
  if (e.anchor.edge === o) return e;
  for (const id of e.rotateGroup || []) { const v = byId[id]; if (v && v.anchor.type === 'edge' && v.anchor.edge === o) return v; }
  return null;
}
const lvlFor = e => e.levelHint ? Math.max(1, storey) : storey;
function locOf(px, py, e, lvl) { // css px -> level-local world coords for asset e
  return [(px - cam.x) / cam.z, (py - cam.y) / cam.z + 48 * lvl + (e && isRoofish(e) ? 40 : 0)];
}
function placeSnap(e, lx, ly) {
  const [fx, fy] = w2c(lx, ly);
  if (isTile(e)) { const cx = Math.round(fx), cy = Math.round(fy); return { e, cx, cy, key: 't' + cx + ',' + cy }; }
  if (e.anchor.type === 'edge') {
    const c0x = Math.round(fx), c0y = Math.round(fy); let best = null;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const o of ['px', 'py']) {
      const v = variantFor(e, o); if (!v) continue;
      const cx = c0x + dx, cy = c0y + dy, [wx, wy] = c2w(cx, cy), ex = wx + (o === 'px' ? 16 : -16), ey = wy + 8;
      const d = (ex - lx) ** 2 + (ey - ly) ** 2; if (!best || d < best.d) best = { d, e: v, cx, cy, o };
    }
    return { e: best.e, cx: best.cx, cy: best.cy, key: 'e' + best.cx + ',' + best.cy + best.o };
  }
  const step = FINE.has(e.category) ? 2 : 1;
  const cx = Math.round(fx * step) / step, cy = Math.round(fy * step) / step;
  return { e, cx, cy, key: 'c' + cx + ',' + cy };
}
const OVERLAY = /^(boards|switch|window_glow|alarm)/;
function placeItem(res, st, lvl, flip) {
  const e = res.e;
  if (isTile(e)) { S.tiles[`${lvl}|${res.cx}|${res.cy}|${e.kind === 'roof' ? 'r' : 'f'}`] = e.id; ver++; return null; }
  S.items = S.items.filter(o => {
    if (o.l !== lvl || o.cx !== res.cx || o.cy !== res.cy) return true;
    const oe = byId[o.id]; if (!oe) return true;
    if (e.anchor.type === 'edge' && oe.anchor.type === 'edge' && oe.anchor.edge === e.anchor.edge) {
      return OVERLAY.test(e.name) || OVERLAY.test(oe.name) || oe.kind !== e.kind;
    }
    return o.id !== e.id;
  });
  const it = { uid: S.uid++, id: e.id, cx: res.cx, cy: res.cy, l: lvl, f: flip ? 1 : 0, st: JSON.parse(JSON.stringify(st)) };
  S.items.push(it); ver++; return it;
}

/* ---------- hit testing ---------- */
function hitAt(px, py, tiles) {
  const L = getDraw(), z = cam.z;
  for (let i = L.length - 1; i >= 0; i--) {
    const d = L[i]; if (d.light) continue; if (d.roof && !showRoof) continue;
    if (d.tile) {
      if (!tiles) continue;
      const cx = cam.x + d.nx * z, cy = cam.y + d.ny * z;
      if (Math.abs(px - cx) / (32 * z) + Math.abs(py - cy) / (16 * z) <= 1) return d;
      continue;
    }
    const [rx, ry, rw, rh] = dRect(d), sx = cam.x + rx * z, sy = cam.y + ry * z;
    if (px < sx || py < sy || px >= sx + rw * z || py >= sy + rh * z) continue;
    if (d.e.layered) return d;
    const sp = frameSpec(d.e, d.st, clockT); const im = img(sp.file); if (!ok(im)) continue;
    let fx = Math.floor((px - sx) / z); if (d.flip) fx = rw - 1 - fx; const fy = Math.floor((py - sy) / z);
    if (alphaAt(im, sp.sx + fx, sp.sy + fy) > 24) return d;
  }
  return null;
}

/* ---------- rendering ---------- */
function drawGrid(ctx, W, H, c, lvl) {
  const z = c.z, y0 = c.y - 48 * lvl * z;
  const cs = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => w2c((x - c.x) / z, (y - y0) / z));
  const minx = Math.floor(Math.min(...cs.map(a => a[0]))) - 1, maxx = Math.ceil(Math.max(...cs.map(a => a[0]))) + 1;
  const miny = Math.floor(Math.min(...cs.map(a => a[1]))) - 1, maxy = Math.ceil(Math.max(...cs.map(a => a[1]))) + 1;
  if ((maxx - minx) * (maxy - miny) > 9000) return;
  const P = (cx, cy) => { const [wx, wy] = c2w(cx, cy); return [c.x + wx * z, y0 + wy * z]; };
  ctx.beginPath();
  for (let i = minx; i <= maxx; i++) { const a = P(i - .5, miny - .5), b = P(i - .5, maxy + .5); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
  for (let j = miny; j <= maxy; j++) { const a = P(minx - .5, j - .5), b = P(maxx + .5, j - .5); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
  ctx.strokeStyle = 'rgba(255,255,255,.13)'; ctx.lineWidth = Math.max(1, DPR * .8); ctx.stroke();
}
function diamond(ctx, c, cx, cy, lvl, fx, fy, color, fill) {
  const [wx, wy] = c2w(cx, cy), z = c.z, X = c.x + wx * z, Y = c.y + (wy - 48 * lvl) * z;
  ctx.beginPath(); ctx.moveTo(X, Y - 16 * z); ctx.lineTo(X + 32 * z, Y); ctx.lineTo(X, Y + 16 * z); ctx.lineTo(X - 32 * z, Y); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); } ctx.strokeStyle = color; ctx.lineWidth = 2 * DPR; ctx.stroke();
}
/* c = camera in DEVICE px */
function render(ctx, W, H, c, o) {
  const z = c.z; ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (o.bg) { ctx.fillStyle = o.bg; ctx.fillRect(0, 0, W, H); } else ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = false;
  const L = getDraw(), t = clockT;
  for (const d of L) {
    if (d.light || (d.roof && !showRoof)) continue;
    const nx = c.x + d.nx * z, ny = c.y + d.ny * z;
    if (nx < -400 * z || ny < -400 * z || nx > W + 400 * z || ny > H + 400 * z) continue;
    drawNode(ctx, d.e, d.st, t + (d.it ? d.it.uid * .137 : 0), nx, ny, z, d.flip);
  }
  if (night) { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = '#46568c'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; }
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = night ? 1 : .22;
  for (const d of L) if (d.light) drawNode(ctx, d.e, d.st, t, c.x + d.nx * z, c.y + d.ny * z, z, d.flip);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  if (!o.ui) return;
  if (showGrid) drawGrid(ctx, W, H, c, storey);
  const pv = drag || (tool === 'stamp' && pick);
  if (hover && pv) {
    const e = pv.e, lvl = lvlFor(e), [lx, ly] = locOf(hover.x, hover.y, e, lvl), res = placeSnap(e, lx, ly);
    const [rx, ry] = isTile(e) ? c2w(res.cx, res.cy) : nodeW(res.e, res);
    ctx.globalAlpha = .65;
    const pe = res.e, ny = ry - 48 * lvl - (isTile(e) && e.kind === 'roof' ? 40 : 0);
    drawNode(ctx, pe, pv.st, t, c.x + rx * z, c.y + ny * z, z, !!pv.flip);
    ctx.globalAlpha = 1;
    if (pe.anchor.type === 'edge') {
      const [wx, wy] = c2w(res.cx, res.cy);
      ctx.strokeStyle = '#d9a441'; ctx.lineWidth = 3 * DPR;
      const ax = pe.anchor.edge === 'px' ? [[wx, wy - 16], [wx + 32, wy]] : [[wx, wy + 16], [wx - 32, wy]];
      ctx.beginPath(); ctx.moveTo(c.x + ax[0][0] * z, c.y + (ax[0][1] - 48 * lvl) * z); ctx.lineTo(c.x + ax[1][0] * z, c.y + (ax[1][1] - 48 * lvl) * z); ctx.stroke();
    } else {
      const fp = pe.footprint || [1, 1];
      diamond(ctx, c, res.cx, res.cy, lvl + (isTile(e) && e.kind === 'roof' ? 0 : 0), 0, 0, '#d9a441', 'rgba(217,164,65,.12)');
      if (fp[0] * fp[1] > 1 && !isTile(pe) && pe.anchor.dx !== 0) diamond(ctx, c, res.cx + (fp[0] > 1 ? 1 : 0), res.cy + (fp[1] > 1 ? 1 : 0), lvl, 0, 0, 'rgba(217,164,65,.6)', null);
    }
  }
  if (sel) {
    const d = L.find(x => x.it && x.it.uid === sel);
    if (d) { const [rx, ry, rw, rh] = dRect(d); ctx.setLineDash([6 * DPR, 4 * DPR]); ctx.strokeStyle = '#5fb3a1'; ctx.lineWidth = 2 * DPR; ctx.strokeRect(Math.round(c.x + rx * z) + .5, Math.round(c.y + ry * z) + .5, rw * z, rh * z); ctx.setLineDash([]); diamond(ctx, c, d.it.cx, d.it.cy, d.l, 0, 0, '#5fb3a1', null); }
  }
}

/* ---------- toast ---------- */
let toastTO; function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastTO); toastTO = setTimeout(() => t.hidden = true, 2200); }

/* ---------- catalog ---------- */
const catList = $('#catList'), catSel = $('#catSel');
const f = { q: '', pack: 'all', cat: '', animOnly: false, thumbsPlay: true };
const vis = new Map(); // tile el -> {e,st,cv,cx,done}
let overTile = null;
const io = new IntersectionObserver(es => {
  for (const en of es) {
    const el = en.target;
    if (en.isIntersecting) {
      if (!el._t) {
        const e = byId[el.dataset.id], cv = document.createElement('canvas');
        cv.width = 72 * DPR; cv.height = 72 * DPR; cv.style.width = cv.style.height = '72px'; el.querySelector('.cv').appendChild(cv);
        el._t = { e, st: defState(e), cv, cx: cv.getContext('2d'), done: false };
      }
      vis.set(el, el._t);
    } else vis.delete(el);
  }
}, { root: catList, rootMargin: '120px' });
function pickLabel(e) { return e.name.replace(/^survivor\//, ''); }
function buildCatalog() {
  io.disconnect(); vis.clear(); catList.innerHTML = '';
  const q = f.q.trim().toLowerCase();
  const list = A.filter(e => (f.pack === 'all' || e.pack === f.pack) && (!f.cat || e.category === f.cat) && (!f.animOnly || e.animated) &&
    (!q || e.name.toLowerCase().includes(q) || e.category.toLowerCase().includes(q) || e.id.toLowerCase().includes(q)));
  $('#catCount').textContent = `${list.length} of ${A.length} assets`;
  const groups = {}; list.forEach(e => (groups[e.category] = groups[e.category] || []).push(e));
  const frag = document.createDocumentFragment();
  for (const cat of CAT_ORDER.concat(Object.keys(groups).filter(c => !CAT_ORDER.includes(c)))) {
    const g = groups[cat]; if (!g) continue;
    const h = document.createElement('div'); h.className = 'sec'; h.textContent = `${cat} · ${g.length}`; frag.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'grid';
    g.sort((a, b) => a.name.localeCompare(b.name) || a.pack.localeCompare(b.pack));
    for (const e of g) {
      const d = document.createElement('div'); d.className = 'tile'; d.dataset.id = e.id; d.title = `${e.id}\n${e.frame[0]}×${e.frame[1]} · ${e.frameCount} frame${e.frameCount > 1 ? 's' : ''}`;
      d.innerHTML = `<span class="pk">${e.pack === 'zc' ? 'ZC' : 'RW'}</span>${e.animated ? '<span class="bd">▶</span>' : ''}<div class="cv"></div><div class="nm"></div>`;
      d.querySelector('.nm').textContent = pickLabel(e); grid.appendChild(d);
    }
    frag.appendChild(grid);
  }
  catList.appendChild(frag); catList.scrollTop = 0;
  catList.querySelectorAll('.tile').forEach(t => io.observe(t));
  markPick();
}
function buildCatSelect() {
  catSel.innerHTML = '<option value="">All categories</option>';
  const cnt = {}; A.filter(e => f.pack === 'all' || e.pack === f.pack).forEach(e => cnt[e.category] = (cnt[e.category] || 0) + 1);
  for (const c of CAT_ORDER) if (cnt[c]) { const o = document.createElement('option'); o.value = c; o.textContent = `${c} (${cnt[c]})`; catSel.appendChild(o); }
  catSel.value = cnt[f.cat] ? f.cat : ''; f.cat = catSel.value;
}
function markPick() { catList.querySelectorAll('.tile.on').forEach(t => t.classList.remove('on')); if (pick) { const t = catList.querySelector(`.tile[data-id="${CSS.escape(pick.e.id)}"]`); if (t) t.classList.add('on'); } }
$('#search').addEventListener('input', ev => { f.q = ev.target.value; buildCatalog(); });
$('#packChips').addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; f.pack = b.dataset.pack; [...$('#packChips').children].forEach(x => x.classList.toggle('on', x === b)); buildCatSelect(); buildCatalog(); });
catSel.addEventListener('change', () => { f.cat = catSel.value; buildCatalog(); });
$('#animOnly').addEventListener('change', ev => { f.animOnly = ev.target.checked; buildCatalog(); });
$('#animThumbs').addEventListener('change', ev => { f.thumbsPlay = ev.target.checked; });
catList.addEventListener('pointerover', ev => { overTile = ev.target.closest('.tile'); });
catList.addEventListener('pointerleave', () => { overTile = null; });
function drawThumbs(t) {
  for (const [el, T] of vis) {
    const hov = el === overTile, e = T.e;
    const live = (e.animated && (f.thumbsPlay || hov)) || (hov && e.hframes * e.vframes > 1 && !e.dirs8 && e.vframes === 1);
    if (T.done && !live) continue;
    if (hov && isFrames(e)) { T.st.cycle = true; } else if (T.st.cycle) { T.st.cycle = false; T.done = false; }
    T.cx.setTransform(1, 0, 0, 1, 0, 0); T.cx.clearRect(0, 0, T.cv.width, T.cv.height);
    const r = drawBox(T.cx, e, T.st, t, T.cv.width, T.cv.height, false);
    T.done = r && !live;
  }
}

/* ---------- inspector ---------- */
const insp = { e: null, st: null, item: null, paused: false, freeze: 0, pivot: false, spin: false };
const pvDirOverride = () => insp.spin ? Math.floor(clockT * 3) % 8 : null;
function setInsp(e, st, item) { insp.e = e; insp.st = st; insp.item = item || null; renderInsp(); }
function metaRow(k, v) { return `<tr><td>${k}</td><td>${String(v).replace(/</g, '&lt;')}</td></tr>`; }
function renderInsp() {
  const b = $('#inspBody'), e = insp.e, st = insp.st;
  $('#inspTitle').textContent = e ? e.name : 'Inspector';
  if (!e) { b.innerHTML = '<p class="muted">Pick an asset in the catalog or tap a piece on the map.</p>'; return; }
  const an = e.anims[st.anim] || e.anims[defAnim(e)], keys = Object.keys(e.anims), multi = e.frameCount > 1;
  let h = `<canvas id="pv" class="pv"></canvas><div class="ctl"><button id="pvPlay">${insp.paused ? '▶ Play' : '❚❚ Pause'}</button><label class="chk"><input type="checkbox" id="pvPivot" ${insp.pivot ? 'checked' : ''}> Pivot</label>${e.dirs8 ? `<label class="chk"><input type="checkbox" id="pvSpin" ${insp.spin ? 'checked' : ''}> Spin</label>` : ''}</div>`;
  if (!isFrames(e) && (an.frames.length > 1) ) h += `<div class="ctl"><label>FPS</label><input type="range" id="pvFps" min="1" max="30" step="1" value="${st.fps || an.fps}"><span id="pvFpsV">${st.fps || an.fps}</span></div>`;
  if (keys.length > 1 && !isFrames(e)) h += `<div class="ctl"><label>Anim</label><select id="pvAnim">${keys.map(k => `<option ${k === st.anim ? 'selected' : ''}>${k}</option>`).join('')}</select></div>`;
  if (e.dirs8) h += `<div class="ctl"><label>Facing</label><div class="compass">${[5, 6, 7, 4, -1, 0, 3, 2, 1].map(i => i < 0 ? '<button class="c"></button>' : `<button data-dir="${i}" class="${st.dir === i ? 'on' : ''}">${DIRN[i]}</button>`).join('')}</div></div>`;
  if (isFrames(e)) {
    h += `<div class="ctl"><label>Frame</label><div class="btnrow">${Array.from({ length: e.hframes }, (_, i) => `<button data-col="${i}" class="${!st.cycle && (st.col || 0) === i ? 'on' : ''}" title="${(e.columns && e.columns[i]) || ''}">${i + 1}</button>`).join('')}</div></div>`;
    h += `<div class="ctl"><label class="chk"><input type="checkbox" id="pvCycle" ${st.cycle ? 'checked' : ''}> Cycle all frames</label></div>`;
  }
  if (!e.dirs8 && e.vframes > 1) h += `<div class="ctl"><label>Row</label><select id="pvRow">${Array.from({ length: e.vframes }, (_, i) => `<option value="${i}" ${(st.row || 0) === i ? 'selected' : ''}>${(e.rows && e.rows[i]) || 'row ' + i}</option>`).join('')}</select></div>`;
  if (e.layered) {
    h += `<h4>Outfit layers</h4><div class="layers"><label>Body</label><select id="lySex"><option value="m" ${st.sex !== 'f' ? 'selected' : ''}>male</option><option value="f" ${st.sex === 'f' ? 'selected' : ''}>female</option></select>`;
    h += `<label>Preset</label><select id="lyPre"><option value="">custom</option>${Object.keys(e.presets).map(k => `<option ${st.preset === k ? 'selected' : ''}>${k}</option>`).join('')}</select>`;
    h += `<label><input type="checkbox" id="lySh" ${st.shadow !== false ? 'checked' : ''}> shadow</label><span></span>`;
    for (const slot of e.drawOrder) {
      if (slot === 'shadow' || slot === 'body') continue; const cur = (st.outfit || {})[slot] || '';
      h += `<label>${slot}</label><select data-slot="${slot}"><option value="">— none —</option>${e.slots[slot].variants.map(v => `<option ${v.item === cur ? 'selected' : ''}>${v.item}</option>`).join('')}</select>`;
    }
    h += '</div>';
  }
  h += '<div class="btnrow">';
  if (insp.item) h += '<button data-ia="rot">↻ Rotate</button><button data-ia="mir">⇋ Mirror</button><button data-ia="del" class="danger">Delete</button>';
  else if (e.placeable) h += `<button data-ia="use" class="on">Use on map</button>${e.rotateGroup || e.dirs8 || isFrames(e) ? '<button data-ia="rot">↻ Rotate</button>' : ''}`;
  else h += '<span class="muted">UI art: shown for reference, not placeable.</span>';
  h += '</div><h4>Details</h4><table class="meta">';
  h += metaRow('id', e.id) + metaRow('pack', PACKS[e.pack]) + metaRow('category', `${e.category} (${e.kind})`);
  h += metaRow('file', e.file + (e.tile ? `  [region ${e.region.join(',')}]` : '')) + metaRow('source', e.src || '');
  h += metaRow('frame size', e.frame.join('×')) + metaRow('sheet', `${e.size.join('×')} (${e.hframes}×${e.vframes} grid)`);
  h += metaRow('frames', e.layered ? `${keys.length} anims × 8 dirs` : `${e.frameCount}${an && an.frames && an.frames.length > 1 && !isFrames(e) ? ` (anim ${an.frames.length} @ ${an.fps}fps)` : ''}`);
  h += metaRow('offset', `(${e.offset.join(', ')}) — origin top-left`) + metaRow('anchor', e.anchor.type === 'edge' ? `${e.anchor.edge} edge midpoint (${e.anchor.dx}, ${e.anchor.dy})` : e.anchor.type === 'roof' ? 'roof plane (y −40)' : `cell (${e.anchor.dx}, ${e.anchor.dy})`);
  h += metaRow('footprint', e.footprint.join('×') + ' cells');
  if (e.rotateGroup) h += metaRow('rotates', e.rotateGroup.map(i => i.split(':')[1]).join(' → '));
  if (e.note) h += metaRow('note', e.note);
  h += '</table>'; b.innerHTML = h;
  const pv = $('#pv'); pv.width = pv.clientWidth * DPR; pv.height = pv.clientWidth * DPR;
}
function inspTouch() { dirtyAuto(); ver++; }
$('#inspBody').addEventListener('input', ev => {
  const st = insp.st, e = insp.e, t = ev.target; if (!st) return;
  if (t.id === 'pvFps') { st.fps = +t.value; $('#pvFpsV').textContent = t.value; }
  else if (t.id === 'pvAnim') { st.anim = t.value; st.fps = 0; renderInsp(); }
  else if (t.id === 'pvRow') st.row = +t.value;
  else if (t.id === 'pvPivot') insp.pivot = t.checked;
  else if (t.id === 'pvSpin') insp.spin = t.checked;
  else if (t.id === 'pvCycle') { st.cycle = t.checked; renderInsp(); }
  else if (t.id === 'lySex') st.sex = t.value;
  else if (t.id === 'lySh') st.shadow = t.checked;
  else if (t.id === 'lyPre') { if (t.value) { applyPreset(e, st, t.value); renderInsp(); } else st.preset = ''; }
  else if (t.dataset.slot) { st.outfit = st.outfit || {}; st.outfit[t.dataset.slot] = t.value; st.preset = ''; const p = $('#lyPre'); if (p) p.value = ''; }
  inspTouch();
});
$('#inspBody').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b || !insp.st) return; const st = insp.st;
  if (b.id === 'pvPlay') { insp.paused = !insp.paused; insp.freeze = clockT; b.textContent = insp.paused ? '▶ Play' : '❚❚ Pause'; }
  else if (b.dataset.dir) { st.dir = +b.dataset.dir; insp.spin = false; renderInsp(); inspTouch(); }
  else if (b.dataset.col !== undefined) { st.col = +b.dataset.col; st.cycle = false; renderInsp(); inspTouch(); }
  else if (b.dataset.ia === 'use') { setTool('stamp'); toast('Placing ' + insp.e.name + ' — drag or tap on the map'); }
  else if (b.dataset.ia === 'rot') rotateCur();
  else if (b.dataset.ia === 'mir') mirrorCur();
  else if (b.dataset.ia === 'del') deleteSel();
});
$('#inspClose').onclick = () => document.body.classList.add('noInsp');
function drawPreview(t) {
  const cv = $('#pv'); if (!cv || !insp.e || document.body.classList.contains('noInsp')) return;
  const ctx = cv.getContext('2d'), st = pvDirOverride() === null ? insp.st : { ...insp.st, dir: pvDirOverride() };
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  drawBox(ctx, insp.e, st, insp.paused ? insp.freeze : t, cv.width, cv.height, insp.pivot);
}

/* ---------- selection / tools ---------- */
function setPick(e, st) { pick = e ? { e, st: st || defState(e), flip: 0 } : null; markPick(); }
function select(uid) {
  sel = uid; const it = uid && S.items.find(i => i.uid === uid);
  if (it) setInsp(byId[it.id], it.st, it); else if (insp.item) setInsp(pick ? pick.e : null, pick ? pick.st : null, null);
  updateSelbar();
}
function setTool(t) {
  tool = t; document.querySelectorAll('#tools button').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  cv.style.cursor = t === 'pan' ? 'grab' : t === 'select' ? 'default' : 'crosshair'; updateSelbar();
}
function updateSelbar() {
  const bar = $('#selbar'), show = !!sel || (tool === 'stamp' && !!pick);
  bar.hidden = !show; bar.querySelector('[data-sb=del]').hidden = !sel;
}
function rotateCur() {
  const tgt = sel ? S.items.find(i => i.uid === sel) : pick; if (!tgt) return;
  const e = sel ? byId[tgt.id] : tgt.e, st = tgt.st, before = snapS();
  const g = e.rotateGroup;
  if (g && g.length > 1) {
    const edge = e.anchor.type === 'edge', ids = g.filter(i => byId[i] && (!edge || /_(px|py)(?=_|$)/.test(i)));
    const nxt = ids[(ids.indexOf(e.id) + 1) % ids.length]; if (sel) tgt.id = nxt; else tgt.e = byId[nxt];
  } else if (e.dirs8) st.dir = ((st.dir || 0) + 1) % 8;
  else if (isFrames(e)) { st.col = ((st.col || 0) + 1) % e.hframes; st.cycle = false; }
  else if (e.vframes > 1) st.row = ((st.row || 0) + 1) % e.vframes;
  else { toast('This art has a single facing'); return; }
  if (sel) { pushHist(before); setInsp(byId[tgt.id], tgt.st, tgt); } else setInsp(tgt.e, tgt.st, null);
}
function mirrorCur() {
  const tgt = sel ? S.items.find(i => i.uid === sel) : pick; if (!tgt) return; const e = sel ? byId[tgt.id] : tgt.e;
  if (!e.flippable) { toast('No mirror for this piece — use Rotate'); return; }
  if (sel) { const before = snapS(); tgt.f = tgt.f ? 0 : 1; pushHist(before); } else tgt.flip = tgt.flip ? 0 : 1;
}
function deleteSel() { if (!sel) return; const before = snapS(); S.items = S.items.filter(i => i.uid !== sel); pushHist(before); select(null); }
$('#selbar').addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; ({ rot: rotateCur, mir: mirrorCur, del: deleteSel })[b.dataset.sb](); });

/* ---------- map canvas + pointer input ---------- */
const cv = $('#map'), mctx = cv.getContext('2d');
const stage = $('#stage');
function resize() { cv.width = Math.round(stage.clientWidth * DPR); cv.height = Math.round(stage.clientHeight * DPR); }
new ResizeObserver(resize).observe(stage);
const ptrs = new Map(); let gest = null, stroke = null, spaceDown = false;
const local = ev => { const r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
function endStrokeCommit() { if (stroke && snapS() !== stroke.before) pushHist(stroke.before); stroke = null; }
function cancelStroke() { if (stroke) { restoreS(stroke.before); stroke = null; } }
function paintAt(p) {
  if (!pick) return; const e = pick.e, lvl = lvlFor(e), [lx, ly] = locOf(p.x, p.y, e, lvl), res = placeSnap(e, lx, ly);
  if (stroke.last === res.key) return; stroke.last = res.key;
  const it = placeItem(res, pick.st, lvl, pick.flip);
  if (it && !stroke.firstUid) stroke.firstUid = it.uid;
}
function eraseAt(p) {
  const d = hitAt(p.x, p.y, true); if (!d) return;
  if (d.tile) { delete S.tiles[d.key]; } else { S.items = S.items.filter(i => i !== d.it); if (sel === d.it.uid) select(null); }
  ver++;
}
function lineSteps(a, b, fn) { const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6)); for (let i = 1; i <= n; i++) fn({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }); }
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', ev => {
  cv.setPointerCapture(ev.pointerId); const p = local(ev); ptrs.set(ev.pointerId, p); hover = p;
  if (ptrs.size === 2) { cancelStroke(); const [a, b] = [...ptrs.values()]; gest = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, camx: cam.x, camy: cam.y }; return; }
  if (ptrs.size > 2) return;
  if (ev.button === 1 || ev.button === 2 || spaceDown || tool === 'pan') { gest = { type: 'pan', sx: p.x, sy: p.y, camx: cam.x, camy: cam.y }; cv.style.cursor = 'grabbing'; return; }
  if (tool === 'select') {
    const d = hitAt(p.x, p.y, false);
    if (d) {
      select(d.it.uid); const e = d.e, [rx, ry] = (() => { const [x, y] = c2w(d.it.cx, d.it.cy); return e.anchor.type === 'edge' ? [x + (e.anchor.edge === 'px' ? 16 : -16), y + 8] : [x, y]; })();
      const [lx, ly] = locOf(p.x, p.y, e, d.it.l); stroke = { before: snapS() };
      gest = { type: 'move', it: d.it, gx: lx - rx, gy: ly - ry };
    } else gest = { type: 'pan', sx: p.x, sy: p.y, camx: cam.x, camy: cam.y, tap: true };
  } else if (tool === 'stamp') {
    if (!pick) { toast('Pick an asset in the catalog first'); return; }
    stroke = { before: snapS() }; gest = { type: 'paint', last: p }; paintAt(p);
  } else if (tool === 'erase') { stroke = { before: snapS() }; gest = { type: 'erase', last: p }; eraseAt(p); }
});
cv.addEventListener('pointermove', ev => {
  const p = local(ev); hover = p; if (ptrs.has(ev.pointerId)) ptrs.set(ev.pointerId, p);
  if (!gest) return;
  if (gest.type === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const nz = Math.min(8, Math.max(.4, gest.z * d / gest.d)), k = nz / gest.z;
    cam.z = nz; cam.x = cx - (gest.cx - gest.camx) * k; cam.y = cy - (gest.cy - gest.camy) * k;
  } else if (gest.type === 'pan') {
    if (Math.hypot(p.x - gest.sx, p.y - gest.sy) > 4) gest.tap = false;
    cam.x = gest.camx + p.x - gest.sx; cam.y = gest.camy + p.y - gest.sy;
  } else if (gest.type === 'move') {
    const it = gest.it, e = byId[it.id], [lx, ly] = locOf(p.x, p.y, e, it.l);
    const [rx, ry] = [lx - gest.gx, ly - gest.gy], res = placeSnap(e, rx, ry);
    if (res.e.id !== it.id || res.cx !== it.cx || res.cy !== it.cy) { it.id = res.e.id; it.cx = res.cx; it.cy = res.cy; ver++; dirtyAuto(); }
  } else if (gest.type === 'paint') { lineSteps(gest.last, p, q => paintAt(q)); gest.last = p; }
  else if (gest.type === 'erase') { lineSteps(gest.last, p, q => eraseAt(q)); gest.last = p; }
});
function pointerEnd(ev) {
  ptrs.delete(ev.pointerId);
  if (gest && gest.type === 'pinch') { if (ptrs.size < 2) gest = null; return; }
  if (gest && gest.tap && gest.type === 'pan') select(null);
  if (gest && gest.type === 'paint' && stroke && stroke.firstUid && tool === 'stamp' && false) select(stroke.firstUid);
  endStrokeCommit(); gest = null; setTool(tool);
}
cv.addEventListener('pointerup', pointerEnd); cv.addEventListener('pointercancel', pointerEnd);
cv.addEventListener('pointerleave', () => { if (!drag) hover = null; });
cv.addEventListener('wheel', ev => {
  ev.preventDefault(); const p = local(ev), nz = Math.min(8, Math.max(.4, cam.z * Math.exp(-ev.deltaY * .0015))), k = nz / cam.z;
  cam.x = p.x - (p.x - cam.x) * k; cam.y = p.y - (p.y - cam.y) * k; cam.z = nz;
}, { passive: false });

/* ---------- drag from catalog ---------- */
let dpend = null;
catList.addEventListener('pointerdown', ev => {
  const el = ev.target.closest('.tile'); if (!el || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
  dpend = { el, id: el.dataset.id, x: ev.clientX, y: ev.clientY, pid: ev.pointerId, moved: false };
});
window.addEventListener('pointermove', ev => {
  if (!dpend || ev.pointerId !== dpend.pid) return;
  if (!dpend.moved && Math.hypot(ev.clientX - dpend.x, ev.clientY - dpend.y) > 8) {
    dpend.moved = true; const e = byId[dpend.id];
    if (isNar()) document.body.classList.add('dragHide');
    if (!e.placeable) { dpend = null; document.body.classList.remove('dragHide'); return; }
    const st = pick && pick.e.id === e.id ? pick.st : defState(e); drag = { e, st, flip: 0 };
    const g = $('#ghost'), gc = g.querySelector('canvas'), gx = gc.getContext('2d'); gx.clearRect(0, 0, 64, 64); drawBox(gx, e, st, clockT, 64, 64, false); g.hidden = false;
  }
  if (drag) {
    const g = $('#ghost'); g.style.left = ev.clientX + 'px'; g.style.top = ev.clientY + 'px';
    const r = cv.getBoundingClientRect(), inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    hover = inside ? { x: ev.clientX - r.left, y: ev.clientY - r.top } : null; g.style.opacity = inside ? .25 : .85;
  }
});
function dragEnd(ev) {
  if (!dpend || ev.pointerId !== dpend.pid) return;
  const d = dpend; dpend = null; const nar = isNar();
  document.body.classList.remove('dragHide');
  if (!d.moved) {
    const e = byId[d.id]; setPick(e); setInsp(e, pick ? pick.st : defState(e), null); if (e.placeable) setTool('stamp'); sel = null; updateSelbar();
    if (nar) { document.body.classList.add('noCat'); toast('Tap or drag on the map to place ' + e.name); } else document.body.classList.remove('noInsp');
    return;
  }
  if (!drag) return; const dr = drag; drag = null; $('#ghost').hidden = true;
  if (hover) {
    const e = dr.e, lvl = lvlFor(e), [lx, ly] = locOf(hover.x, hover.y, e, lvl), res = placeSnap(e, lx, ly), before = snapS();
    const it = placeItem(res, dr.st, lvl, dr.flip); pushHist(before); setPick(e, dr.st);
    if (it) { select(it.uid); if (!nar) document.body.classList.remove('noInsp'); } else setInsp(e, dr.st, null);
    if (nar) document.body.classList.add('noCat');
    toast(`Placed ${e.name} at ${res.cx},${res.cy}`);
  }
  hover = null; updateSelbar();
}
window.addEventListener('pointerup', dragEnd); window.addEventListener('pointercancel', dragEnd);
catList.addEventListener('dragstart', e => e.preventDefault()); catList.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- toolbar / keys ---------- */
$('#tools').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) setTool(b.dataset.tool); });
$('#btnUndo').onclick = undo; $('#btnRedo').onclick = redoF;
const tog = (id, get, set) => { $(id).onclick = () => { set(!get()); $(id).classList.toggle('on', get()); }; };
tog('#btnGrid', () => showGrid, v => showGrid = v); tog('#btnRoof', () => showRoof, v => showRoof = v); tog('#btnNight', () => night, v => night = v);
$('#storey').onchange = ev => storey = +ev.target.value;
const isNar = () => document.body.classList.contains('narrow');
const mqNarrow = matchMedia('(max-width:1100px), (orientation: portrait)');
function applyNarrow() {
  const n = mqNarrow.matches;
  document.body.classList.toggle('narrow', n);
  if (n) document.body.classList.add('noCat', 'noInsp');
  else document.body.classList.remove('noCat');
}
$('#btnCat').onclick = () => { const b = document.body.classList; b.toggle('noCat'); if (isNar() && !b.contains('noCat')) b.add('noInsp'); };
$('#btnInsp').onclick = () => { const b = document.body.classList; b.toggle('noInsp'); if (isNar() && !b.contains('noInsp')) b.add('noCat'); };
$('#catClose').onclick = () => document.body.classList.add('noCat');
$('#scrim').addEventListener('pointerdown', () => document.body.classList.add('noCat', 'noInsp'));
$('#btnFit').onclick = fit;
function focusActors() {
  const pts = S.items.filter(i => { const e = byId[i.id]; return e && (e.category === 'Zombies' || e.category === 'Characters'); }).map(i => c2w(i.cx, i.cy));
  if (!pts.length) return;
  const W = stage.clientWidth, H = stage.clientHeight;
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length - 20;
  cam.z = Math.max(.85, Math.min(cam.z, W < H ? 1.15 : 1.25)); cam.x = W / 2 - mx * cam.z; cam.y = H / 2 - my * cam.z;
}
function bounds() {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const d of getDraw()) { if (d.roof && !showRoof) continue; const [x, y, w, h] = dRect(d); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); }
  return x1 < x0 ? [-200, -100, 400, 300] : [x0, y0, x1 - x0, y1 - y0];
}
function fit() {
  const [x, y, w, h] = bounds(), W = stage.clientWidth, H = stage.clientHeight;
  cam.z = Math.max(.4, Math.min(4, Math.min((W - 40) / w, (H - 40) / h))); cam.x = (W - w * cam.z) / 2 - x * cam.z; cam.y = (H - h * cam.z) / 2 - y * cam.z;
}
window.addEventListener('keydown', ev => {
  if (/INPUT|SELECT|TEXTAREA/.test(ev.target.tagName) && ev.target.type !== 'checkbox') return;
  const k = ev.key.toLowerCase();
  if (k === ' ') { spaceDown = true; ev.preventDefault(); return; }
  if ((ev.ctrlKey || ev.metaKey) && k === 'z') { ev.shiftKey ? redoF() : undo(); ev.preventDefault(); return; }
  if ((ev.ctrlKey || ev.metaKey) && k === 'y') { redoF(); ev.preventDefault(); return; }
  if (ev.ctrlKey || ev.metaKey) return;
  if (k === 'v') setTool('select'); else if (k === 'b') setTool('stamp'); else if (k === 'e') setTool('erase'); else if (k === 'h') setTool('pan'); else if (k === 'k') setTool('poke');
  else if (k === 'r') rotateCur(); else if (k === 'f') mirrorCur(); else if (k === 'g') $('#btnGrid').click(); else if (k === 'n') $('#btnNight').click();
  else if (k === 'c') $('#btnCat').click(); else if (k === 'i') $('#btnInsp').click();
  else if (k === 'delete' || k === 'backspace') deleteSel();
  else if (k === 'escape') { select(null); setPick(null); updateSelbar(); }
  else if (sel && k.startsWith('arrow')) {
    const it = S.items.find(i => i.uid === sel), before = snapS(), d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    it.cx += d[0]; it.cy += d[1]; pushHist(before); ev.preventDefault();
  }
});
window.addEventListener('keyup', ev => { if (ev.key === ' ') spaceDown = false; });

/* ---------- save / load / export ---------- */
function toJSON() {
  return { app: 'rotwood-zombie-city-asset-builder', v: 1, storey, uid: S.uid, tiles: Object.entries(S.tiles).map(([k, id]) => { const [l, x, y, ly] = k.split('|'); return [+l, +x, +y, ly, id]; }), items: S.items };
}
function fromJSON(o) {
  if (!o || !Array.isArray(o.items) || !Array.isArray(o.tiles)) throw new Error('not a map file');
  S = { tiles: {}, items: o.items.filter(i => byId[i.id]), uid: o.uid || 1 };
  for (const [l, x, y, ly, id] of o.tiles) if (byId[id]) S.tiles[`${l}|${x}|${y}|${ly}`] = id;
  S.uid = Math.max(S.uid, ...S.items.map(i => i.uid + 1), 1); ver++; select(null); hist.length = redo.length = 0;
}
function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }
function exportPng() {
  const [x, y, w, h] = bounds(), pad = 24; let z = 2; while ((w * z + pad * 2) > 4096 || (h * z + pad * 2) > 4096) z -= .25;
  const c = document.createElement('canvas'); c.width = Math.ceil(w * z + pad * 2); c.height = Math.ceil(h * z + pad * 2);
  render(c.getContext('2d'), c.width, c.height, { x: pad - x * z, y: pad - y * z, z }, { bg: '#15181d', ui: false });
  c.toBlob(b => download('rotwood-zombie-city-map.png', b));
}
const fileMenu = $('#fileMenu');
$('#btnFile').onclick = ev => { fileMenu.hidden = !fileMenu.hidden; ev.stopPropagation(); };
document.addEventListener('pointerdown', ev => { if (!fileMenu.hidden && !ev.target.closest('#fileMenu,#btnFile')) fileMenu.hidden = true; });
fileMenu.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b || !b.dataset.act) return; fileMenu.hidden = true; const a = b.dataset.act, before = snapS();
  if (a === 'save') { localStorage.setItem(LS_MAP, JSON.stringify(toJSON())); toast('Saved to this browser'); }
  else if (a === 'load') { const s = localStorage.getItem(LS_MAP); if (!s) return toast('No saved map yet'); fromJSON(JSON.parse(s)); hist.push(before); toast('Loaded'); }
  else if (a === 'exportJson') download('rotwood-zombie-city-map.json', new Blob([JSON.stringify(toJSON(), null, 1)], { type: 'application/json' }));
  else if (a === 'importJson') $('#fileIn').click();
  else if (a === 'exportPng') exportPng();
  else if (a === 'demo') { demo(); hist.push(before); fit(); if (isNar()) focusActors(); }
  else if (a === 'clear') { S = { tiles: {}, items: [], uid: 1 }; ver++; hist.push(before); select(null); }
  dirtyAuto();
});
$('#fileIn').addEventListener('change', async ev => {
  const fl = ev.target.files[0]; if (!fl) return;
  try { const before = snapS(); fromJSON(JSON.parse(await fl.text())); hist.push(before); toast('Imported ' + fl.name); fit(); } catch (e) { toast('Import failed: ' + e.message); }
  ev.target.value = '';
});

/* ---------- demo street ---------- */
function demo() {
  S = { tiles: {}, items: [], uid: 1 };
  const T = (n, x, y, l = 0, k = 'ground') => { const id = `zc:tile:${k}:${n}`; if (!byId[id]) return console.warn('missing', id); S.tiles[`${l}|${x}|${y}|${k === 'roof' ? 'r' : 'f'}`] = id; };
  const P = (n, cx, cy, st = {}, l = 0, f = 0) => { const e = byId['zc:' + n] || byId['rw:' + n] || byId[n]; if (!e) return console.warn('missing', n); S.items.push({ uid: S.uid++, id: e.id, cx, cy, l, f, st: { ...defState(e), ...st } }); };
  for (let x = 0; x < 16; x++) for (let y = 0; y < 14; y++) T((x * 7 + y * 13) % 9 ? 'grass' : ((x + y) % 2 ? 'grass2' : 'grass_flowers'), x, y);
  for (let x = 0; x < 16; x++) { T('sidewalk_curb_py', x, 7); T('road', x, 8); T(x % 3 ? 'road_line_x' : 'road', x, 9); T('road', x, 10); T('sidewalk_curb_my', x, 11); }
  for (let y = 8; y <= 10; y++) T('crosswalk_x', 4, y); T('road_manhole', 12, 9); T('road_cracked', 9, 8);
  for (let x = 3; x <= 8; x++) for (let y = 1; y <= 5; y++) T(x < 6 ? 'wood' : 'kitchen', x, y);
  for (let y = 6; y <= 6; y++) T('dirt', 5, y);
  for (let x = 12; x <= 13; x++) for (let y = 2; y <= 3; y++) { T('concrete_floor', x, y); T('shingle_grey', x, y, 0, 'roof'); }
  for (let x = 3; x <= 8; x++) P(x === 5 || x === 7 ? 'wall_py_window' : 'wall_py', x, 0);
  for (let y = 1; y <= 5; y++) P(y === 2 || y === 4 ? 'wall_px_window' : 'wall_px', 2, y);
  for (let x = 3; x <= 8; x++) P(x === 5 ? 'door_py_open' : 'wall_py_cut', x, 5);
  for (let y = 1; y <= 5; y++) P('wall_px_cut', 8, y);
  for (let x = 12; x <= 13; x++) { P('wall_brick_py', x, 1); P('wall_brick_py_cut', x, 3); }
  for (let y = 2; y <= 3; y++) { P('wall_brick_px', 11, y); P('wall_brick_px_cut', 13, y); }
  [['fridge_px', 7, 2], ['stove_px', 7, 3], ['sink_px', 7, 4], ['table_px', 5, 3], ['chair_px', 4, 3], ['bookshelf_py', 4, 1], ['tv_px', 4, 4]].forEach(a => P(...a));
  [['tree', 1, 3], ['tree_pine', 1, 6], ['bush', 10, 3], ['mailbox_py', 6, 6], ['hydrant_py', 2, 7], ['trash_can_px', 10, 6], ['bench_py', 13, 6], ['fence_px', 10, 1], ['fence_px', 10, 2], ['dumpster_py', 15, 11], ['crate_px', 15, 4], ['tree', 14, 12], ['tree_dead', 7, 13]].forEach(a => P(...a));
  P('streetlight', 9, 7, { col: 1 }); P('streetlight_glow', 9, 7, { col: 1 }); P('streetlight', 13, 11, { col: 3 });
  P('car_red', 10, 8, { col: 0 }); P('car_blue', 12, 10, { col: 2 }); P('car_beige', 6.5, 9.5, { col: 0 });
  P('generator_px_run', 14, 7); P('tall_grass_a_rustle', 1, 10); P('tall_grass_b_rustle', 2, 11); P('tall_grass_c', 3, 12);
  P('survivor_layered', 6, 7, { anim: 'walk', dir: 2 }); P('survivor_commuter', 5, 6, { anim: 'idle', dir: 3 }); P('survivor_worker', 7, 6, { anim: 'swing_2h', dir: 1 });
  P('zombie_office_walk', 9, 9, { anim: 'walk', dir: 5 }); P('zombie_flannel_walk', 3, 9, { anim: 'walk', dir: 7 }); P('zombie_nurse_walk', 7, 10, { anim: 'walk', dir: 4 });
  P('corpse_player', 8, 10, { col: 0 }); P('blood_pool_medium', 9.5, 10.5); P('blood_pool_small', 5.5, 7.5);
  ver++;
}

/* ---------- main loop ---------- */
let last = 0, frameN = 0;
function loop(ts) {
  clockT = ts / 1000; frameN++;
  if (ts - last > 30) {
    last = ts;
    render(mctx, cv.width, cv.height, { x: cam.x * DPR, y: cam.y * DPR, z: cam.z * DPR }, { bg: '#15181d', ui: true });
    drawThumbs(clockT); drawPreview(clockT);
    if (autosaveT && ts > autosaveT) { autosaveT = 0; try { localStorage.setItem(LS_AUTO, JSON.stringify(toJSON())); } catch (e) {} }
    if (frameN % 6 === 0) {
      let s = `${tool}`; if (hover) { const [fx, fy] = w2c((hover.x - cam.x) / cam.z, (hover.y - cam.y) / cam.z + 48 * storey); s += ` · cell ${Math.round(fx)},${Math.round(fy)}`; }
      $('#status').textContent = `${s} · ${cam.z.toFixed(1)}× · ${S.items.length} pieces, ${Object.keys(S.tiles).length} tiles${pick ? ' · placing ' + pick.e.name : ''}`;
    }
  }
  requestAnimationFrame(loop);
}
buildCatSelect(); buildCatalog();
let loaded = false; try { const s = localStorage.getItem(LS_AUTO); if (s) { fromJSON(JSON.parse(s)); loaded = true; } } catch (e) {}
if (!loaded) demo();
applyNarrow(); mqNarrow.addEventListener('change', () => { applyNarrow(); resize(); });
resize(); fit(); if (isNar()) focusActors(); setTool('select'); renderInsp();
const hint = $('#hint'); hint.textContent = isNar() ? '☰ opens the asset catalog · drag people to move them · double-tap a piece to poke it' : 'Drag assets from the catalog onto the grid · drag people to move them · wheel/pinch to zoom';
hint.classList.add('show'); setTimeout(() => hint.classList.remove('show'), 6500);
window.AB = { manifest: man, get state() { return S; }, cam, byId, placeSnap, c2w, cellToScreen: (cx, cy, l = 0) => { const [x, y] = c2w(cx, cy), r = cv.getBoundingClientRect(); return { x: r.left + cam.x + x * cam.z, y: r.top + cam.y + (y - 48 * l) * cam.z }; }, imgErrors, get clock() { return clockT; }, demo, setTool, frameSpec, snapS, isNar, applyNarrow, ver: 'map-builder-ui-v2' };
requestAnimationFrame(loop);
})();
