"use strict";
const $ = s => document.querySelector(s);
const COLORES = [["Blanco", "#ffffff"], ["Negro", "#26222b"], ["Café oscuro", "#6b4226"], ["Piel", "#f6cfa8"],
  ["Durazno", "#efa980"], ["Rojo", "#d8434e"], ["Amarillo", "#f8c832"], ["Celeste", "#a9daf0"], ["Azul marino", "#2f4272"],
  ["Gris", "#8d939e"], ["Café claro", "#c58a55"], ["Rosa", "#f19cbb"], ["Azul", "#3c7ac6"], ["Verde", "#69bd6a"],
  ["Crema", "#efe3c8"], ["Naranja", "#f08a36"]];
const OSCUROS = new Set([1, 2, 5, 8, 12]);
const LADO = 2600;            // píxeles del lado largo de la pintura guardada
const MAX_UNDO = 160e6;       // bytes de historial

/* ---------- Guardado (IndexedDB) ---------- */
const db = new Promise((ok, mal) => {
  const r = indexedDB.open("nuestros-momentos", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("paginas");
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
});
const tx = async (modo, f) => {
  const s = (await db).transaction("paginas", modo).objectStore("paginas");
  return new Promise((ok, mal) => { const r = f(s); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
};
const leer = id => tx("readonly", s => s.get(id)).catch(() => null);

const ops = Object.assign({ dentro: true, resaltar: true, pen: false, penVisto: false, tam: 22 },
  (() => { try { return JSON.parse(localStorage["momentos-ops"] || "{}"); } catch { return {}; } })());
const guardarOps = () => { try { localStorage["momentos-ops"] = JSON.stringify(ops); } catch {} };

/* ---------- Avisos ---------- */
let tAviso;
function aviso(t) { const a = $("#aviso"); a.textContent = t; a.classList.add("ver"); clearTimeout(tAviso); tAviso = setTimeout(() => a.classList.remove("ver"), 3200); }
function preguntar(texto, si, soloOk) {
  const d = $("#dlg"), [no, ok] = d.querySelectorAll("button");
  d.querySelector("p").textContent = texto; ok.textContent = si; no.hidden = !!soloOk;
  return new Promise(res => {
    no.onclick = () => d.close("no"); ok.onclick = () => d.close("si");
    d.onclose = () => { res(d.returnValue === "si"); d.returnValue = ""; };
    d.showModal();
  });
}

/* ---------- Láminas ---------- */
let laminas = [];
function preparar(l) {
  if (l.z) return l;
  l.z = l.zonas.map(([n, d, x, y, t]) => {
    const p = new Path2D(d + "Z"), v = d.match(/-?\d+/g).map(Number);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < v.length; i += 2) { x0 = Math.min(x0, v[i]); x1 = Math.max(x1, v[i]); y0 = Math.min(y0, v[i + 1]); y1 = Math.max(y1, v[i + 1]); }
    return { n, p, x, y, t, bb: [x0, y0, x1, y1] };
  });
  l.lin = new Path2D(l.lineas);
  return l;
}
const pintables = l => l.libre ? 0 : l.zonas.reduce((s, z) => s + (z[0] !== 0), 0);
const contar = (l, hechas) => l.zonas.reduce((s, z, i) => s + (z[0] !== 0 && hechas.has(i)), 0);
const textoAvance = (l, hechas) => {
  if (l.libre) return "Dibuja lo que quieras";
  const t = pintables(l), n = contar(l, hechas);
  return n === 0 ? `${t} zonas` : n >= t ? "Terminada" : `${n} de ${t} zonas`;
};

function trazarLineas(c, l, esc) {
  if (l.libre) return;
  c.lineJoin = c.lineCap = "round";
  c.strokeStyle = "#a9a9a9"; c.lineWidth = Math.max(4, .7 / esc);
  for (const z of l.z) c.stroke(z.p);
  c.strokeStyle = "#3a3a3a"; c.lineWidth = Math.max(8.5, .9 / esc); c.stroke(l.lin);
  c.strokeRect(0, 0, l.w, l.h);
}

async function galeria() {
  const cont = $("#tarjetas"), nuevas = [];
  for (const l of laminas) {
    preparar(l);
    const g = await leer(l.id), b = document.createElement("button"), c = document.createElement("canvas");
    b.className = "tarjeta"; b.dataset.id = l.id;
    c.width = 480; c.height = Math.round(480 * l.h / l.w);
    const x = c.getContext("2d"), e = 480 / l.w;
    if (g?.img) try { const im = await createImageBitmap(g.img); x.drawImage(im, 0, 0, c.width, c.height); im.close(); } catch {}
    x.scale(e, e); if (g?.lineas !== false) trazarLineas(x, l, e);
    const s = document.createElement("strong"), a = document.createElement("span");
    s.textContent = l.titulo; a.textContent = textoAvance(l, new Set(g?.hechas));
    b.append(c, s, a); b.onclick = () => { history.pushState({ l: l.id }, ""); abrir(l); };
    nuevas.push(b);
  }
  cont.replaceChildren(...nuevas);
}

/* ---------- Taller ---------- */
const cP = $("#pintura"), cD = $("#dibujo"), vp = cP.getContext("2d"), vd = cD.getContext("2d"), caja = $("#lienzo");
const doc = document.createElement("canvas"), dc = doc.getContext("2d");     // la pintura
const base = document.createElement("canvas"), bc = base.getContext("2d");   // copia previa a la acción en curso
let L = null, k = 1, hechas = new Set(), lineasOn = true, color = 1, herr = "pincel";
let V = { s: 1, x: 0, y: 0 }, minS = 1, dpr = 1, pila = [], rehechas = [], sucio = false, abriendo = 0;

async function abrir(l) {
  const turno = ++abriendo;
  await guardando;
  const g = await leer(l.id);
  let im = null;
  if (g?.img) try { im = await createImageBitmap(g.img); } catch { aviso("No se pudo leer lo que habías pintado."); }
  if (turno !== abriendo) { im?.close(); return; }
  L = preparar(l);
  k = LADO / Math.max(l.w, l.h);
  for (const c of [doc, base]) { c.width = Math.round(l.w * k); c.height = Math.round(l.h * k); }
  if (im) { dc.drawImage(im, 0, 0); bc.drawImage(im, 0, 0); im.close(); }
  hechas = new Set(g?.hechas); lineasOn = g?.lineas !== false; pila = []; rehechas = []; sucio = false;
  $("#galeria").hidden = true; $("#taller").hidden = false; $("#menu").hidden = true;
  $("#titulo strong").textContent = l.titulo;
  for (const id of ["#oDentro", "#oResaltar", "#oLineas"]) $(id).parentElement.hidden = !!l.libre;
  $("#oLineas").checked = lineasOn;
  paleta(); medir(true); estado();
  if (!ops.ayuda) { ops.ayuda = 1; guardarOps(); aviso("Usa dos dedos para acercar y mover la lámina."); }
}
async function cerrar() {
  abriendo++;
  if (gesto?.tipo === "trazo") cancelarTrazo();
  gesto = null; dedos.clear();
  await guardar(); L = null;
  await galeria();
  $("#taller").hidden = true; $("#galeria").hidden = false;
}

let guardando = Promise.resolve(), tGuardar;
function marcar() { sucio = true; clearTimeout(tGuardar); tGuardar = setTimeout(guardar, 900); }
function guardar() {
  clearTimeout(tGuardar);
  if (!sucio || !L) return guardando;
  sucio = false;
  const id = L.id, dat = { hechas: [...hechas], lineas: lineasOn };
  // toBlob toma la imagen en el momento de la llamada, aunque termine después
  const blob = new Promise(r => doc.toBlob(r, "image/png"));
  return guardando = guardando.then(async () => {
    const img = await blob;
    if (!img) throw 0;
    await tx("readwrite", s => s.put({ ...dat, img }, id));
  }).catch(() => { sucio = true; aviso("No se pudo guardar. Revisa el espacio libre del dispositivo."); });
}
addEventListener("visibilitychange", () => { if (document.hidden) guardar(); });
addEventListener("pagehide", guardar);

/* Vista */
function medir(encajar) {
  if (!L) return;
  const r = caja.getBoundingClientRect(); if (!r.width || !r.height) return;
  dpr = Math.min(devicePixelRatio || 1, 2.5);
  for (const c of [cP, cD]) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
  const antes = minS;
  minS = Math.min((r.width - 20) / L.w, (r.height - 20) / L.h);
  if (encajar || V.s <= antes * 1.01) V = { s: minS, x: 0, y: 0 };
  limitar(); pedir(true);
}
function limitar() {
  const W = cP.width / dpr, H = cP.height / dpr;
  V.s = Math.min(Math.max(V.s, minS), minS * 14);
  const eje = (v, t, c) => { const a = t * V.s; return a <= c - 20 ? (c - a) / 2 : Math.min(c * .4, Math.max(c * .6 - a, v)); };
  V.x = eje(V.x, L.w, W); V.y = eje(V.y, L.h, H);
}
let pend = 0, pendD = false;
function pedir(dib) { pendD ||= dib; pend ||= requestAnimationFrame(pintar); }
function matriz(c) { const s = V.s * dpr; c.setTransform(s, 0, 0, s, V.x * dpr, V.y * dpr); }
function pintar() {
  pend = 0; if (!L) return;
  vp.setTransform(1, 0, 0, 1, 0, 0); vp.clearRect(0, 0, cP.width, cP.height);
  matriz(vp); vp.fillStyle = "#fff"; vp.fillRect(0, 0, L.w, L.h);
  vp.drawImage(doc, 0, 0, L.w, L.h);
  if (pendD) { pendD = false; dibujar(); }
}
let trama;
function dibujar() {
  const c = vd, s = V.s;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cD.width, cD.height);
  if (L.libre || !lineasOn) return;
  matriz(c);
  const vx0 = -V.x / s, vy0 = -V.y / s, vx1 = vx0 + cD.width / dpr / s, vy1 = vy0 + cD.height / dpr / s;
  const vis = L.z.map((z, i) => [z, i]).filter(([{ bb }]) => bb[2] > vx0 && bb[0] < vx1 && bb[3] > vy0 && bb[1] < vy1);
  if (ops.resaltar && herr !== "borrador") {
    if (!trama) {
      const t = document.createElement("canvas"); t.width = t.height = 12; const q = t.getContext("2d");
      q.fillStyle = "#3c7ac638"; q.fillRect(0, 0, 12, 12);
      q.strokeStyle = "#2f427299"; q.lineWidth = 2; q.beginPath();
      for (const d of [-12, 0, 12]) { q.moveTo(d - 1, 13); q.lineTo(d + 13, -1); } q.stroke();
      trama = c.createPattern(t, "repeat");
    }
    trama.setTransform(new DOMMatrix().scale(1 / (s * dpr)));
    c.fillStyle = trama;
    for (const [z, i] of vis) if (z.n === color && !hechas.has(i)) c.fill(z.p);
  }
  c.lineJoin = c.lineCap = "round";
  c.strokeStyle = "#a0a0a0"; c.lineWidth = Math.max(4, .7 / s);
  for (const [z] of vis) c.stroke(z.p);
  c.strokeStyle = "#3a3a3a"; c.lineWidth = Math.max(8.5, .9 / s); c.stroke(L.lin); c.strokeRect(0, 0, L.w, L.h);
  c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillStyle = "#333";
  let ta = 0;
  for (const [z, i] of vis) {
    if (hechas.has(i) || z.t * s < 3.5) continue;
    if (z.t !== ta) c.font = `400 ${ta = z.t}px Poppins, sans-serif`;
    c.fillText(z.n, z.x, z.y + z.t * .35);
  }
}

/* Zonas */
const p0 = document.createElement("canvas").getContext("2d");
function zonaEn(x, y) {
  if (x < 0 || y < 0 || x > L.w || y > L.h) return -1;
  for (let i = L.z.length - 1; i >= 0; i--) {
    const { bb, p } = L.z[i];
    if (x >= bb[0] && x <= bb[2] && y >= bb[1] && y <= bb[3] && p0.isPointInPath(p, x, y, "evenodd")) return i;
  }
  return -1;
}
function muestras(z) {
  if (z.m) return z.m;
  const [a, b, c, d] = z.bb; z.m = [];
  for (let n = 9; n <= 36 && z.m.length < 14; n *= 2) {
    z.m = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = a + (c - a) * (i + .5) / n, y = b + (d - b) * (j + .5) / n;
      if (p0.isPointInPath(z.p, x, y, "evenodd")) z.m.push([x, y]);
    }
  }
  return z.m;
}
// Una zona cuenta como hecha cuando la pintura cubre casi toda su superficie
function revisar(r) {
  if (L.libre) return;
  const [x0, y0, x1, y1] = r, im = dc.getImageData(x0, y0, x1 - x0, y1 - y0), w = x1 - x0;
  L.z.forEach((z, i) => {
    const b = z.bb;
    if (b[2] * k < x0 || b[0] * k > x1 || b[3] * k < y0 || b[1] * k > y1) return;
    const m = muestras(z); if (!m.length) return;
    // Lo que cae fuera del rectángulo modificado no se leyó: se consulta aparte
    let ok = 0, parcial = null;
    if (b[0] * k < x0 || b[2] * k > x1 || b[1] * k < y0 || b[3] * k > y1) {
      const X = Math.max(0, Math.floor(b[0] * k)), Y = Math.max(0, Math.floor(b[1] * k));
      const W = Math.min(doc.width, Math.ceil(b[2] * k) + 1) - X, H = Math.min(doc.height, Math.ceil(b[3] * k) + 1) - Y;
      parcial = { X, Y, W, d: dc.getImageData(X, Y, W, H).data };
    }
    for (const [x, y] of m) {
      const px = Math.floor(x * k), py = Math.floor(y * k);
      const a = parcial ? parcial.d[((py - parcial.Y) * parcial.W + px - parcial.X) * 4 + 3] : im.data[((py - y0) * w + px - x0) * 4 + 3];
      ok += a > 128;
    }
    ok / m.length >= .88 ? hechas.add(i) : hechas.delete(i);
  });
}

/* Historial: cada acción guarda el recorte de antes y de después */
const recorte = (c, [x0, y0, x1, y1]) => {
  const t = document.createElement("canvas"); t.width = x1 - x0; t.height = y1 - y0;
  t.getContext("2d").drawImage(c, -x0, -y0); return t;
};
const poner = (c, t, [x, y]) => { c.clearRect(x, y, t.width, t.height); c.drawImage(t, x, y); };
function rect(x0, y0, x1, y1) {
  const r = [Math.max(0, Math.floor(x0 * k) - 2), Math.max(0, Math.floor(y0 * k) - 2), Math.min(doc.width, Math.ceil(x1 * k) + 2), Math.min(doc.height, Math.ceil(y1 * k) + 2)];
  return r[2] > r[0] && r[3] > r[1] ? r : null;
}
function confirmar(r) {
  if (!r) return;
  const antes = contar(L, hechas), h0 = [...hechas];
  const a = recorte(base, r), d = recorte(doc, r);
  poner(bc, d, r); revisar(r);
  pila.push({ r, a, d, h0, h1: [...hechas], b: a.width * a.height * 8 }); rehechas = [];
  let tot = pila.reduce((s, o) => s + o.b, 0);
  while (pila.length > 1 && (tot > MAX_UNDO || pila.length > 80)) tot -= pila.shift().b;
  marcar(); estado(); pedir(true);
  const t = pintables(L);
  if (t && antes < t && contar(L, hechas) === t) aviso("¡Lámina terminada! Quita las líneas en el menú para verla limpia.");
}
function historia(de, a, cual, h) {
  if (gesto?.tipo === "trazo") return;
  const o = de.pop(); if (!o) return;
  poner(dc, o[cual], o.r); poner(bc, o[cual], o.r);
  hechas = new Set(o[h]); a.push(o); marcar(); estado(); pedir(true);
}
const deshacer = () => historia(pila, rehechas, "a", "h0"), rehacer = () => historia(rehechas, pila, "d", "h1");

/* Pintar */
function rellenar(i) {
  const z = L.z[i], b = z.bb;
  dc.save(); dc.setTransform(k, 0, 0, k, 0, 0);
  dc.fillStyle = dc.strokeStyle = COLORES[color][1];
  dc.lineWidth = 3; dc.lineJoin = "round"; dc.fill(z.p, "evenodd"); dc.stroke(z.p);  // el borde tapa la costura entre zonas
  dc.restore(); confirmar(rect(b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2));
}
function empezarTrazo(e) {
  const p = aDoc(e), i = zonaEn(p.x, p.y), borra = herr === "borrador" || !!(e.buttons & 32) || (e.pointerType === "pen" && !!(e.buttons & 2));
  if (herr === "relleno" && !borra) return { tipo: "toque", id: e.pointerId, i, x: e.clientX, y: e.clientY };
  const ceñido = ops.dentro && !L.libre;
  if (ceñido && i < 0) return null;
  dc.save(); dc.setTransform(k, 0, 0, k, 0, 0);
  if (ceñido) dc.clip(L.z[i].p, "evenodd");
  dc.lineCap = dc.lineJoin = "round";
  dc.globalCompositeOperation = borra ? "destination-out" : "source-over";
  dc.strokeStyle = dc.fillStyle = COLORES[color][1];
  const g = { tipo: "trazo", id: e.pointerId, zona: ceñido ? i : -1, u: null, r: [1e9, 1e9, -1e9, -1e9], t0: e.timeStamp };
  punto(g, e, p); return g;
}
function punto(g, e, p) {
  let an = ops.tam / V.s;                       // grosor en pantalla: al acercar, trazo más fino
  if (e.pointerType === "pen" && e.pressure > 0) an *= .35 + 1.1 * e.pressure;
  if (!g.u) { dc.beginPath(); dc.arc(p.x, p.y, an / 2, 0, 7); dc.fill(); g.u = { x: p.x, y: p.y, mx: p.x, my: p.y, an }; }
  else {
    const u = g.u; an = u.an + (an - u.an) * .45;
    const mx = (u.x + p.x) / 2, my = (u.y + p.y) / 2;
    dc.lineWidth = an; dc.beginPath(); dc.moveTo(u.mx, u.my); dc.quadraticCurveTo(u.x, u.y, mx, my); dc.stroke();
    g.u = { x: p.x, y: p.y, mx, my, an };
  }
  const q = g.r, m = an;
  q[0] = Math.min(q[0], p.x - m); q[1] = Math.min(q[1], p.y - m); q[2] = Math.max(q[2], p.x + m); q[3] = Math.max(q[3], p.y + m);
}
function rectTrazo(g) {
  let q = g.r;
  if (g.zona >= 0) { const b = L.z[g.zona].bb; q = [Math.max(q[0], b[0]), Math.max(q[1], b[1]), Math.min(q[2], b[2]), Math.min(q[3], b[3])]; }
  return rect(...q);
}
function acabarTrazo(g) {
  const u = g.u; dc.lineWidth = u.an; dc.beginPath(); dc.moveTo(u.mx, u.my); dc.lineTo(u.x, u.y); dc.stroke();
  dc.restore(); confirmar(rectTrazo(g));
}
function cancelarTrazo() {
  dc.restore(); const r = rectTrazo(gesto); if (r) poner(dc, recorte(base, r), r);
  gesto = null; pedir();
}

/* Punteros: S Pen, dedo y ratón */
let gesto = null, ultPen = -1e9;
const dedos = new Map();
const local = e => { const r = caja.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const aDoc = e => { const p = local(e); return { x: (p.x - V.x) / V.s, y: (p.y - V.y) / V.s }; };
function pinza() {
  const [a, b] = [...dedos.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
}
caja.addEventListener("pointerdown", e => {
  if (!L) return; e.preventDefault(); $("#menu").hidden = true; $("#menuBtn").ariaExpanded = "false";
  try { caja.setPointerCapture(e.pointerId); } catch {}
  if (e.pointerType === "pen") {
    ultPen = e.timeStamp;
    if (!ops.penVisto) { ops.penVisto = ops.pen = true; $("#oPen").checked = true; guardarOps(); aviso("S Pen detectado: la mano ya no pinta. Puedes cambiarlo en el menú."); }
    if (gesto?.tipo === "trazo") cancelarTrazo();
    dedos.clear(); gesto = empezarTrazo(e); pedir(); return;
  }
  if (e.pointerType === "mouse") { if (e.button === 0) { gesto = empezarTrazo(e); pedir(); } return; }
  // Con el lápiz apoyado o recién usado, lo que toca es la palma
  if (gesto?.pen || (gesto && !dedos.has(gesto.id) && gesto.tipo !== "pinza") || e.timeStamp - ultPen < 400) return;
  dedos.set(e.pointerId, local(e));
  if (dedos.size === 2) {
    if (gesto?.tipo === "trazo") {
      if (e.timeStamp - gesto.t0 > 350) { dedos.delete(e.pointerId); return; }  // ya estaba pintando: otro dedo no corta el trazo
      cancelarTrazo();
    }
    gesto = { tipo: "pinza", ...pinza(), v: { ...V } };
  } else if (dedos.size === 1 && !ops.pen) { gesto = empezarTrazo(e); pedir(); }
});
caja.addEventListener("pointermove", e => {
  if (!L) return;
  if (e.pointerType === "pen") ultPen = e.timeStamp;
  if (dedos.has(e.pointerId)) dedos.set(e.pointerId, local(e));
  if (!gesto) return;
  if (gesto.tipo === "pinza") {
    if (dedos.size < 2 || !dedos.has(e.pointerId)) return;
    const q = pinza(), v = gesto.v;
    V.s = Math.min(Math.max(v.s * q.d / gesto.d, minS), minS * 14);
    V.x = q.x - (gesto.x - v.x) * V.s / v.s; V.y = q.y - (gesto.y - v.y) * V.s / v.s;
    limitar(); pedir(true);
  } else if (gesto.tipo === "trazo" && gesto.id === e.pointerId) {
    const l = e.getCoalescedEvents?.() || []; for (const c of l.length ? l : [e]) punto(gesto, c, aDoc(c));
    pedir();
  }
});
function soltar(e) {
  if (e.pointerType === "pen") ultPen = e.timeStamp;
  dedos.delete(e.pointerId);
  if (!L || !gesto) return;
  if (gesto.tipo === "pinza") { if (dedos.size < 2) gesto = null; return; }
  if (gesto.id !== e.pointerId) return;
  if (gesto.tipo === "toque") {
    const g = gesto; gesto = null;
    if (e.type === "pointerup" && g.i >= 0 && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 14) rellenar(g.i);
  } else if (e.type === "pointercancel") cancelarTrazo();
  else { const g = gesto; gesto = null; acabarTrazo(g); }
}
caja.addEventListener("pointerup", soltar); caja.addEventListener("pointercancel", soltar);
caja.addEventListener("contextmenu", e => e.preventDefault());
caja.addEventListener("touchstart", e => e.preventDefault(), { passive: false });
caja.addEventListener("wheel", e => {
  if (!L || gesto) return; e.preventDefault();
  const p = local(e), s = Math.min(Math.max(V.s * Math.exp(-e.deltaY * .0016), minS), minS * 14);
  V.x = p.x - (p.x - V.x) * s / V.s; V.y = p.y - (p.y - V.y) * s / V.s; V.s = s; limitar(); pedir(true);
}, { passive: false });

/* Panel */
function paleta() {
  const usados = L.libre ? COLORES.map((_, i) => i) : [...new Set(L.zonas.map(z => z[0]))].sort((a, b) => a - b);
  if (!usados.includes(color)) color = usados[1];
  $("#paleta").replaceChildren(...usados.map(n => {
    const b = document.createElement("button"), i = document.createElement("i");
    b.className = "color"; b.dataset.n = n; b.title = COLORES[n][0]; b.setAttribute("aria-label", `${n}, ${COLORES[n][0]}`);
    b.style.setProperty("--c", COLORES[n][1]); b.style.setProperty("--n", OSCUROS.has(n) ? "#fff" : "#26222b");
    i.textContent = n; b.append(i);
    b.onclick = () => { color = n; if (herr === "borrador") herr = "pincel"; estado(); pedir(true); };
    return b;
  }));
}
function estado() {
  $("#titulo span").textContent = textoAvance(L, hechas);
  $("#deshacer").disabled = !pila.length; $("#rehacer").disabled = !rehechas.length;
  for (const b of document.querySelectorAll("[data-h]")) b.setAttribute("aria-pressed", b.dataset.h === herr);
  const faltan = new Set(L.libre ? COLORES.keys() : L.zonas.filter((z, i) => !hechas.has(i)).map(z => z[0]));
  for (const b of document.querySelectorAll(".color")) {
    b.setAttribute("aria-pressed", +b.dataset.n === color && herr !== "borrador"); b.classList.toggle("listo", !faltan.has(+b.dataset.n));
  }
  const g = $("#grosor .punto").style; g.setProperty("--t", Math.min(40, ops.tam) + "px"); g.setProperty("--c", herr === "borrador" ? "#fff" : COLORES[color][1]);
}
for (const b of document.querySelectorAll("[data-h]")) b.onclick = () => { herr = b.dataset.h; estado(); pedir(true); };
$("#tam").value = ops.tam; $("#tam").oninput = e => { ops.tam = +e.target.value; guardarOps(); estado(); };
$("#deshacer").onclick = deshacer; $("#rehacer").onclick = rehacer;
$("#ajustar").onclick = () => medir(true);
$("#volver").onclick = () => history.back();
$("#menuBtn").onclick = e => { const m = $("#menu"); m.hidden = !m.hidden; e.currentTarget.ariaExpanded = String(!m.hidden); };
for (const [id, o] of [["#oDentro", "dentro"], ["#oResaltar", "resaltar"], ["#oPen", "pen"]]) {
  $(id).checked = ops[o]; $(id).onchange = e => { ops[o] = e.target.checked; guardarOps(); if (L) pedir(true); };
}
$("#oLineas").onchange = e => { lineasOn = e.target.checked; marcar(); pedir(true); };
$("#reiniciar").onclick = async () => {
  $("#menu").hidden = true;
  if (!await preguntar("¿Borrar todo lo pintado en esta lámina?", "Borrar")) return;
  dc.clearRect(0, 0, doc.width, doc.height); confirmar([0, 0, doc.width, doc.height]);
};
$("#guardarImg").onclick = async () => {
  $("#menu").hidden = true;
  const c = document.createElement("canvas"); c.width = doc.width; c.height = doc.height;
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(doc, 0, 0);
  if (lineasOn) { x.scale(k, k); trazarLineas(x, L, k); }
  const nombre = L.id + ".png", blob = await new Promise(r => c.toBlob(r, "image/png")), f = new File([blob], nombre, { type: "image/png" });
  if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000);
};
addEventListener("keydown", e => {
  if (!L || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
  e.preventDefault(); e.shiftKey ? rehacer() : deshacer();
});
addEventListener("popstate", () => { if (L || !$("#taller").hidden) cerrar(); });
new ResizeObserver(() => { if (gesto?.tipo === "trazo") cancelarTrazo(); medir(); }).observe(caja);

/* Instalar y compartir */
let instalador = null;
const instalada = matchMedia("(display-mode:standalone)").matches || navigator.standalone;
if (instalada) $("#instalar").hidden = true;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); instalador = e; });
addEventListener("appinstalled", () => { $("#instalar").hidden = true; aviso("Listo, ya está en tu pantalla de inicio."); });
$("#instalar").onclick = async () => {
  if (instalador) { const i = instalador; instalador = null; return void i.prompt(); }
  const ios = /iPad|iPhone/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  preguntar(ios ? "En Safari, toca Compartir y luego «Agregar a inicio»."
    : "Abre el menú de tu navegador y elige «Instalar app» o «Agregar a pantalla de inicio».", "Entendido", true);
};
$("#compartirApp").onclick = async () => {
  const url = location.origin + location.pathname;
  if (navigator.share) { try { await navigator.share({ title: "Nuestros momentos", url }); return; } catch (e) { if (e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); aviso("Link copiado."); } catch { preguntar(url, "Cerrar", true); }
};

(async () => {
  history.replaceState(null, "");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
  try {
    const r = await fetch("laminas.json"); if (!r.ok) throw 0; laminas = await r.json();
  } catch { $("#tarjetas").textContent = "No se pudieron cargar las láminas. Revisa tu conexión y vuelve a abrir la app."; return; }
  laminas.push({ id: "libre", titulo: "Página libre", w: 2400, h: 2700, libre: true, zonas: [[0, "M0 0L2400 0L2400 2700L0 2700", 0, 0, 0]], lineas: "" });
  document.fonts?.load("400 20px Poppins", "0").then(() => pedir(true)).catch(() => {});
  await galeria();
})();
