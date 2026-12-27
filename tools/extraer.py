#!/usr/bin/env python3
"""Convierte el PDF del cuadernillo en public/laminas.json.

Uso: python3 tools/extraer.py cuadernillo.pdf
Requiere pdftocairo (poppler-utils). Cada zona sale con su número, que se
comprueba contra el color de la página de soluciones.
"""
import json, re, subprocess, sys, tempfile, os

# (página del PDF, mitad izquierda/derecha) -> lámina, en el orden del cuadernillo
LAMINAS = [("hamburguesas", "Hamburguesas", 3, "d"), ("pensandolo", "Pensándolo", 4, "i"),
           ("helados", "Helados", 5, "d"), ("frente-al-mar", "Frente al mar", 6, "i"),
           ("descanso", "Descanso", 7, "d"), ("cabina-1", "Cabina · 1", 8, "i"),
           ("cabina-2", "Cabina · 2", 8, "d"), ("cabina-3", "Cabina · 3", 7, "i"),
           ("cabina-4", "Cabina · 4", 6, "d")]
# Soluciones: página -> títulos por fila y columna
SOLUCIONES = {5: ["hamburguesas", "pensandolo", "helados", "frente-al-mar"],
              4: ["descanso", "cabina-1", "cabina-2", "cabina-3"], 3: ["cabina-4"]}
COLORES = ["#ffffff", "#26222b", "#6b4226", "#f6cfa8", "#efa980", "#d8434e", "#f8c832", "#a9daf0",
           "#2f4272", "#8d939e", "#c58a55", "#f19cbb", "#3c7ac6", "#69bd6a", "#efe3c8", "#f08a36"]
ESCALA = 10  # décimas de punto: enteros en el JSON

rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
def cercano(c):
    d = [(sum((a - b) ** 2 for a, b in zip(c, rgb(h))), i) for i, h in enumerate(COLORES)]
    return min(d)

def leer(pdf, pag):
    with tempfile.TemporaryDirectory() as t:
        f = os.path.join(t, "p.svg")
        subprocess.run(["pdftocairo", "-svg", "-f", str(pag), "-l", str(pag), pdf, f], check=True)
        s = open(f, encoding="utf8").read()
    cuerpo = s[s.rindex("</defs>"):]
    paths, textos = [], []
    for m in re.finditer(r"<path ([^>]*)/>|<g fill=[^>]*>(.*?)</g>", cuerpo, re.S):
        if m[1] is None:
            us = re.findall(r'href="#(glyph-\d+-\d+)" x="([\d.]+)" y="([\d.]+)"', m[2])
            if us: textos.append([(g, float(x), float(y)) for g, x, y in us])
            continue
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', m[1]))
        M = [float(v) for v in re.findall(r"-?[\d.]+", a.get("transform", "matrix(1,0,0,1,0,0)"))]
        cmds = []
        for c, nums in re.findall(r"([MLCZ])([^MLCZ]*)", a["d"]):
            n = [float(v) for v in nums.split()]
            cmds.append((c, [(M[0] * n[i] + M[2] * n[i + 1] + M[4], M[1] * n[i] + M[3] * n[i + 1] + M[5])
                             for i in range(0, len(n), 2)]))
        pts = [p for _, ps in cmds for p in ps]
        if not pts: continue
        xs, ys = zip(*pts)
        col = lambda k: tuple(round(float(v) * 2.55) for v in re.findall(r"([\d.]+)%", a.get(k, "")))
        paths.append(dict(cmds=cmds, bb=(min(xs), min(ys), max(xs), max(ys)), fill=col("fill"),
                          stroke=col("stroke"), lw=float(a.get("stroke-width", 0)), op=a.get("fill")))
    return paths, textos

def dentro(bb, m, e=1.0):
    return bb[0] >= m[0] - e and bb[1] >= m[1] - e and bb[2] <= m[2] + e and bb[3] <= m[3] + e

def d(cmds, m):
    r = []; ant = None
    for c, ps in cmds:
        q = " ".join(f"{round((x - m[0]) * ESCALA)} {round((y - m[1]) * ESCALA)}" for x, y in ps)
        if c == "L" and q == ant: continue
        r.append(c + q); ant = q.split(" ")[-2:] and " ".join(q.split(" ")[-2:])
    return "".join(r).replace(" -", "-")

def poligonos(cmds):
    polis, act = [], []
    for c, ps in cmds:
        if c == "M":
            if len(act) > 2: polis.append(act)
            act = [ps[0]]
        elif c == "L": act.append(ps[0])
        elif c == "C":
            p0 = act[-1]
            for k in range(1, 9):
                t = k / 8; u = 1 - t
                act.append(tuple(u**3*p0[i] + 3*u*u*t*ps[0][i] + 3*u*t*t*ps[1][i] + t**3*ps[2][i] for i in (0, 1)))
    if len(act) > 2: polis.append(act)
    return polis

def contiene(polis, x, y):
    r = False
    for p in polis:
        for (x1, y1), (x2, y2) in zip(p, p[1:] + p[:1]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: r = not r
    return r

def main(pdf):
    pags = {p: leer(pdf, p) for p in range(3, 9)}
    sol = {}
    for p, ids in SOLUCIONES.items():
        ps = pags[p][0]
        piezas = [q for q in ps if q["lw"] == 0.2]
        marcos = [q["bb"] for q in ps if q["op"] == "none" and q["lw"] == 0.4 and abs(q["stroke"][0] - 153) < 3]
        marcos.sort(key=lambda b: (round(b[1] / 40), b[0]))
        assert len(marcos) == len(ids), (p, marcos)
        for i, b in zip(ids, marcos):
            sol[i] = [q["fill"] for q in piezas if dentro(q["bb"], b)]
    salida = []
    for id_, titulo, p, lado in LAMINAS:
        ps, textos = pags[p]
        marco = next(q["bb"] for q in ps if q["lw"] == 0.9 and (q["bb"][0] < 396) == (lado == "i"))
        zonas = [q for q in ps if q["lw"] == 0.4 and q["op"] != "none" and dentro(q["bb"], marco)]
        lineas = [q for q in ps if q["lw"] == 0.85 and dentro(q["bb"], marco)]
        assert len(zonas) == len(sol[id_]), (id_, len(zonas), len(sol[id_]))
        nums = [t for t in textos if marco[0] < t[0][1] < marco[2] and marco[1] < t[0][2] < marco[3] + .5]
        res, sin, peor, votos = [], 0, 0, {}
        for z, c in zip(zonas, sol[id_]):
            dist, n = cercano(c); peor = max(peor, dist)
            z["n"] = n; z["pol"] = poligonos(z["cmds"]); z["t"] = []
        for t in nums:
            # centro aproximado del número; el cuerpo de letra se deduce de los glifos
            fam = t[0][0].split("-")[1]
            tam = CUERPO[p][fam]
            x = (t[0][1] + t[-1][1] + tam * .6) / 2; y = t[0][2] - tam * .35
            z = [z for z in zonas if z["bb"][0] <= x <= z["bb"][2] and contiene(z["pol"], x, y)]
            if not z: print("  número suelto", id_, t); continue
            z[-1]["t"].append((x, y, tam))
            votos.setdefault(tuple(g.split("-")[2] + "/" + g.split("-")[1] for g, _, _ in t), set()).add(z[-1]["n"])
        for z in zonas:
            sin += not z["t"]
            e = [v for x, y, tam in z["t"][:1] for v in (round((x - marco[0]) * ESCALA), round((y - marco[1]) * ESCALA), round(tam * ESCALA))]
            res.append([z["n"], d(z["cmds"], marco), *e])
        malos = {k: v for k, v in votos.items() if len(v) > 1}
        print(f"{titulo:15} zonas {len(zonas)} números {len(nums)} sin número {sin} dobles {sum(len(z['t'])>1 for z in zonas)} error color {peor} contradicciones {malos}")
        salida.append(dict(id=id_, titulo=titulo, w=round((marco[2] - marco[0]) * ESCALA), h=round((marco[3] - marco[1]) * ESCALA),
                           zonas=res, lineas="".join(d(q["cmds"], marco) for q in lineas)))
    out = os.path.join(os.path.dirname(__file__), "..", "public", "laminas.json")
    json.dump(salida, open(out, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print("laminas.json", os.path.getsize(out) // 1024, "KB")

class _Cuerpos(dict):
    """Cuerpo de letra por página y familia de glifos, medido por la altura de los glifos."""
    def __missing__(self, p):
        with tempfile.TemporaryDirectory() as t:
            f = os.path.join(t, "p.svg")
            subprocess.run(["pdftocairo", "-svg", "-f", str(p), "-l", str(p), PDF, f], check=True)
            s = open(f, encoding="utf8").read()
        alt = {}
        for fam, dd in re.findall(r'<g id="glyph-(\d+)-\d+">\s*<path d="([^"]*)"', s):
            ys = [float(v) for v in re.findall(r"-?[\d.]+ (-?[\d.]+)", dd)]
            if ys: alt[fam] = max(alt.get(fam, 0), -min(ys))
        self[p] = {k: v / .7 for k, v in alt.items()}
        return self[p]

if __name__ == "__main__":
    PDF = sys.argv[1]
    CUERPO = _Cuerpos()
    main(PDF)
