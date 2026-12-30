// Drawing, text fitting, picture loading, cropping and background removal.
const SWATCHES = ['#28166f','#3e4095','#ed3237','#000000','#ffffff','#f77f00','#fcbf49','#2a9d8f','#1d6f42','#3346d3','#14213d','#7b2cbf','#d63384','#8d5524'];
const SHAPES = {rect:'Rectangle', circle:'Circle', hexagon:'Hexagon', diamond:'Diamond', star:'Star', heart:'Heart', arch:'Arch'};
const shapeOf = i => i.shape || (i.round ? 'circle' : 'rect');
function shapePath(ctx, shape, x, y, w, h, radius = 0) {
  const P = (px, py) => [x + px * w, y + py * h];
  const poly = pts => pts.forEach((p, n) => ctx[n ? 'lineTo' : 'moveTo'](...P(...p)));
  if (shape === 'circle') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7);
  else if (shape === 'hexagon') poly([[.25,0],[.75,0],[1,.5],[.75,1],[.25,1],[0,.5]]);
  else if (shape === 'diamond') poly([[.5,0],[1,.5],[.5,1],[0,.5]]);
  else if (shape === 'star') poly([...Array(10)].map((_, n) => { const a = n * Math.PI / 5, r = n % 2 ? .22 : .5; return [.5 + r * Math.sin(a) * 1.05, .53 - r * Math.cos(a) * 1.05]; }));
  else if (shape === 'heart') {
    ctx.moveTo(...P(.5, 1)); ctx.bezierCurveTo(...P(.1,.72), ...P(0,.5), ...P(0,.28)); ctx.bezierCurveTo(...P(0,-.07), ...P(.4,-.08), ...P(.5,.2));
    ctx.bezierCurveTo(...P(.6,-.08), ...P(1,-.07), ...P(1,.28)); ctx.bezierCurveTo(...P(1,.5), ...P(.9,.72), ...P(.5,1));
  } else if (shape === 'arch') {
    ctx.moveTo(...P(0, 1)); ctx.lineTo(...P(0, .5)); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, Math.PI, 0); ctx.lineTo(...P(1, 1));
  } else ctx.roundRect(x, y, w, h, Math.min(w, h) * radius / 100);
  ctx.closePath();
}
const cache = new Map();
function image(src) {
  if (!cache.has(src)) cache.set(src, new Promise((ok, no) => {
    const img = new Image(); if (src.startsWith('http')) img.crossOrigin = 'anonymous';
    img.onload = () => { img.ready = true; ok(img); }; img.onerror = () => { cache.delete(src); no(new Error('A picture could not be loaded.')); };
    img.src = src; cache.set(src + '#el', img);
  }));
  return cache.get(src);
}
const fontOf = (t, size) => `${t.italic ? 'italic ' : ''}${t.bold ? 700 : 400} ${size}px "${t.font}", sans-serif`;
async function preload(doc) {
  const jobs = doc.items.filter(i => i.type === 'text').map(i => loadFamily(i.font).then(() => document.fonts.load(fontOf(i, i.size), i.text)).catch(() => {}));
  if (doc.bg) jobs.push(image(doc.bg));
  doc.items.forEach(i => i.src && jobs.push(image(i.src)));
  await Promise.all(jobs);
}
const measure = document.createElement('canvas').getContext('2d');
function wrap(t, value, size) {
  measure.font = fontOf(t, size); const out = [];
  for (const para of value.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const test = line ? line + ' ' + word : word;
      if (measure.measureText(test).width <= t.w) { line = test; continue; }
      if (line) out.push(line); line = '';
      for (const ch of word) { if (line && measure.measureText(line + ch).width > t.w) { out.push(line); line = ''; } line += ch; }
    }
    out.push(line);
  }
  return out;
}
// An answer longer than the sample text shrinks until it fits the same number of lines.
function layout(t, value) {
  let size = t.size, lines = wrap(t, value ?? t.text, size);
  if (value != null) {
    const max = wrap(t, t.text, t.size).length;
    while (lines.length > max && size > 8) { size *= .95; lines = wrap(t, value, size); }
  }
  return {size, lines, h: lines.length * size * t.leading};
}
const heightOf = (i, value) => i.type === 'text' ? layout(i, value).h : i.h;

// A second color turns the fill into a gradient across the item's box.
function paintOf(ctx, i, w, h) {
  if (!i.gradient) return i.color;
  const a = (i.angle ?? 90) * Math.PI / 180, x = Math.cos(a), y = Math.sin(a), r = (Math.abs(x) * w + Math.abs(y) * h) / 2;
  const g = ctx.createLinearGradient(-x * r, -y * r, x * r, y * r);
  g.addColorStop(0, i.color); g.addColorStop(1, i.color2 || '#ed3237'); return g;
}
// Outline and shadow sizes are percentages of the font size, so they stay in proportion.
function drawText(ctx, i, l, tx, y) {
  const each = fn => l.lines.forEach((s, n) => fn(s, tx, y + (n + .5) * l.size * i.leading));
  const shadow = on => {
    ctx.shadowColor = on ? i.shadowColor || '#000000' : 'transparent';
    ctx.shadowBlur = on ? l.size * (i.shadowBlur ?? 12) / 100 : 0;
    ctx.shadowOffsetX = ctx.shadowOffsetY = on ? l.size * (i.shadowOffset ?? 6) / 100 : 0;
  };
  if (i.outline) {
    ctx.lineJoin = 'round'; ctx.lineWidth = l.size * (i.outlineWidth ?? 6) / 50; ctx.strokeStyle = i.outlineColor || '#ffffff';
    if (i.shadow) shadow(true);
    each((...a) => ctx.strokeText(...a)); shadow(false);
  } else if (i.shadow) { shadow(true); each((...a) => ctx.fillText(...a)); shadow(false); }
  each((...a) => ctx.fillText(...a));
}

// values: answers by item id. final: leave out empty inputs and placeholders.
function render(ctx, doc, {values, final} = {}) {
  ctx.clearRect(0, 0, doc.w, doc.h);
  const bg = doc.bg && cache.get(doc.bg + '#el');
  if (bg?.ready) ctx.drawImage(bg, 0, 0, doc.w, doc.h); else { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, doc.w, doc.h); }
  for (const i of doc.items) {
    let value = null, faded = false;
    if (values && i.ask) {
      value = values[i.id] || null;
      if (!value) { if (final) continue; faded = true; }
    }
    const h = heightOf(i, i.type === 'text' ? value : null), x = -i.w / 2, y = -h / 2;
    ctx.save(); ctx.translate(i.x, i.y); ctx.rotate(i.rot * Math.PI / 180); ctx.globalAlpha = i.opacity * (faded ? .45 : 1); ctx.fillStyle = i.color;
    if (i.type === 'text') {
      const l = layout(i, value);
      ctx.font = fontOf(i, l.size); ctx.textBaseline = 'middle'; ctx.textAlign = i.align;
      const tx = i.align === 'left' ? x : i.align === 'right' ? -x : 0;
      ctx.fillStyle = paintOf(ctx, i, i.w, h); drawText(ctx, i, l, tx, y);
    } else {
      ctx.beginPath();
      shapePath(ctx, i.type === 'oval' ? 'circle' : i.type === 'image' ? shapeOf(i) : 'rect', x, y, i.w, h, i.radius || 0);
      if (i.type !== 'image') { ctx.fillStyle = paintOf(ctx, i, i.w, h); ctx.fill(); }
      else {
        const src = value || (faded ? '' : i.src), img = src && cache.get(src + '#el');
        if (img?.ready) {
          ctx.clip(); const s = Math.max(i.w / img.width, h / img.height);
          ctx.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
        } else if (!final) {
          ctx.fillStyle = '#8891a5'; ctx.fill(); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = `${Math.max(12, i.w / 12)}px sans-serif`; ctx.fillText('Picture', 0, 0, i.w * .9);
        }
      }
    }
    ctx.restore();
  }
}

// Reads a chosen file, shrinking large pictures so records stay small.
function readPicture(file, max) {
  return new Promise((ok, no) => {
    if (!file || !file.type.startsWith('image/')) return no(new Error('Please choose a picture file.'));
    const r = new FileReader(); r.onerror = no;
    r.onload = async () => {
      try {
        const img = await image(r.result), w = img.naturalWidth || 1000, h = img.naturalHeight || 1000, s = Math.min(1, max / Math.max(w, h));
        const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); cache.delete(r.result); cache.delete(r.result + '#el');
        ok({src: c.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', .9), w: c.width, h: c.height});
      } catch (e) { no(new Error('That picture could not be opened. Try a JPG or PNG.')); }
    };
    r.readAsDataURL(file);
  });
}

// Opens the crop window. ratio (width / height) locks the box shape. Resolves null on cancel.
async function crop(src, ratio, shape = 'rect', radius = 0) {
  const img = await image(src), dlg = document.getElementById('cropper'), cv = document.getElementById('cropCanvas'), ctx = cv.getContext('2d');
  const k = Math.min(1, (innerWidth * .85) / img.width, (innerHeight * .65) / img.height);
  cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
  let w = cv.width, h = cv.height;
  if (ratio) { w = Math.min(cv.width, cv.height * ratio); h = w / ratio; }
  const box = {x: (cv.width - w) / 2, y: (cv.height - h) / 2, w, h};
  const show = () => {
    ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
    ctx.fillStyle = '#0009'; ctx.beginPath(); ctx.rect(0, 0, cv.width, cv.height); shapePath(ctx, shape, box.x, box.y, box.w, box.h, radius); ctx.fill('evenodd');
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); shapePath(ctx, shape, box.x, box.y, box.w, box.h, radius); ctx.stroke();
    ctx.setLineDash([5, 5]); ctx.strokeRect(box.x, box.y, box.w, box.h); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.fillRect(box.x + box.w - 10, box.y + box.h - 10, 20, 20);
  };
  const at = e => { const r = cv.getBoundingClientRect(); return {x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height}; };
  let drag = null;
  cv.onpointerdown = e => {
    const p = at(e), size = Math.hypot(p.x - box.x - box.w, p.y - box.y - box.h) < 30;
    if (size || (p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h)) { drag = {size, p, b: {...box}}; cv.setPointerCapture(e.pointerId); }
  };
  cv.onpointermove = e => {
    if (!drag) return; const p = at(e), dx = p.x - drag.p.x, dy = p.y - drag.p.y, b = drag.b;
    if (!drag.size) { box.x = Math.max(0, Math.min(cv.width - box.w, b.x + dx)); box.y = Math.max(0, Math.min(cv.height - box.h, b.y + dy)); }
    else if (ratio) { box.w = Math.max(Math.min(30, cv.width - b.x), Math.min(b.w + dx, cv.width - b.x, (cv.height - b.y) * ratio)); box.h = box.w / ratio; }
    else { box.w = Math.max(20, Math.min(b.w + dx, cv.width - b.x)); box.h = Math.max(20, Math.min(b.h + dy, cv.height - b.y)); }
    show();
  };
  cv.onpointerup = cv.onpointercancel = () => drag = null;
  const zoom = document.getElementById('zoom'), full = {w:box.w, h:box.h};
  zoom.value = 1;
  zoom.oninput = () => {
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    box.w = full.w / zoom.value; box.h = full.h / zoom.value;
    box.x = Math.max(0, Math.min(cv.width - box.w, cx - box.w / 2)); box.y = Math.max(0, Math.min(cv.height - box.h, cy - box.h / 2)); show();
  };
  show(); dlg.showModal();
  return new Promise(done => {
    const finish = result => { dlg.onclose = null; dlg.close(); done(result); };
    dlg.onclose = () => done(null);
    document.getElementById('cropCancel').onclick = () => finish(null);
    document.getElementById('cropOk').onclick = () => {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(box.w / k)); c.height = Math.max(1, Math.round(box.h / k));
      c.getContext('2d').drawImage(img, box.x / k, box.y / k, box.w / k, box.h / k, 0, 0, c.width, c.height);
      finish({src: c.toDataURL(src.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png', .9), w: c.width, h: c.height});
    };
  });
}

// Background removal runs in the visitor's browser. Graphics chip when there is one, otherwise the small model.
let bgSetup = null;
function bgTools() {
  if (!bgSetup) bgSetup = (async () => {
    const lib = await import('https://esm.sh/@imgly/background-removal@1.7.0?deps=onnxruntime-web@1.21.0');
    let gpu = false;
    try { gpu = !!(await navigator.gpu?.requestAdapter()); } catch (e) {}
    return {lib, gpu};
  })().catch(e => { bgSetup = null; throw e; });
  return bgSetup;
}
const bgConfig = (gpu, onProgress) => ({
  device: gpu ? 'gpu' : 'cpu', model: gpu ? 'isnet_fp16' : 'isnet_quint8', output: {format: 'image/png'},
  progress: (key, done, total) => { if (onProgress && key.startsWith('fetch') && total) onProgress(Math.round(done / total * 100)); }
});
// Starts the download early, while the person is still choosing and positioning the picture.
async function preloadBg() {
  try { const {lib, gpu} = await bgTools(); await lib.preload?.(bgConfig(gpu)); } catch (e) { console.warn(e); }
}
async function shrink(src, max) {
  const img = await image(src), k = max / Math.max(img.width, img.height);
  if (k >= 1) return src;
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/png');
}
async function removeBg(src, onProgress) {
  const {lib, gpu} = await bgTools(), run = lib.removeBackground || lib.default;
  const input = await toBlob(await shrink(src, 1024));
  let blob;
  try { blob = await run(input, bgConfig(gpu, onProgress)); }
  catch (e) { if (!gpu) throw e; console.warn(e); blob = await run(input, bgConfig(false, onProgress)); }
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
}
