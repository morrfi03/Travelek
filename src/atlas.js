import { globeFit, wrapLon } from "./globe-camera.js?v=136";
import { Network } from "./route-network.js?v=136";
import { seams } from "./atlas-seams.js?v=136";
import { ATLAS_G as G } from "../geo/atlas-data.js?v=136";
import { countriesToPaint, regionMatches } from "./visit.js?v=136";
var api = (function () {
    var PI = Math.PI, D2R = PI / 18000; // координаты хранятся в сотых долях градуса
    var $ = function (id) { return document.getElementById(id); };
    var root = document.getElementById("map");
    var countryList = null;
    if (!root || !G)
        return {};
    var hooks = { click: null, move: null, afterView: null, paint: null };
    var markC = {}, markR = {}, skipR = {}, markRev = 0, washIso = {}, nameIso = {}, visitTone = "past";
    function fillCountry(strong) {
        if (visitTone === "future")
            return strong ? "rgba(147,197,253,.78)" : "rgba(119,163,227,.38)";
        return strong ? "rgba(214,168,72,.78)" : "rgba(214,168,72,.62)";
    }
    function fillRegion() {
        return visitTone === "future" ? "rgba(40,98,218,.50)" : "rgba(197,102,45,.58)";
    }
    function fillDot() {
        return visitTone === "future" ? "rgba(29,78,216,.9)" : "rgba(214,168,72,.96)";
    }
    function countryRings(iso) {
        var list = countryList, i, item, out = [], poly, ring;
        if (!list)
            return out;
        for (i = 0; i < list.length; i++)
            if (list[i].i === iso) {
                item = list[i];
                break;
            }
        if (!item || !item.p)
            return out;
        item.p.forEach(function (poly) {
            ring = (poly[0] && typeof poly[0][0] !== "number") ? poly[0] : poly;
            if (ring && ring.length > 2)
                out.push(ring);
        });
        return out;
    }
    function traceFlat(ctx, iso) {
        var rings = countryRings(iso), r, i, p, ring;
        if (!rings.length)
            return false;
        ctx.beginPath();
        for (r = 0; r < rings.length; r++) {
            ring = rings[r];
            p = flatXY(ring[0][0] * PI / 180, ring[0][1] * PI / 180);
            ctx.moveTo(p[0], p[1]);
            for (i = 1; i < ring.length; i++) {
                p = flatXY(ring[i][0] * PI / 180, ring[i][1] * PI / 180);
                ctx.lineTo(p[0], p[1]);
            }
            ctx.closePath();
        }
        return true;
    }
    (function mountAtlas() {
        var css = document.createElement("style");
        css.textContent = "#map{transition:background-color .5s ease}#flatBox,#globeBox{position:absolute;inset:0;overflow:hidden;transition:opacity .5s ease}#flatBox{background:#66abcf}#globeBox{background:#16324a;opacity:0;pointer-events:none}#cvF,#cvG,#cvGgl{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab}#cvGgl{visibility:hidden;opacity:0;pointer-events:none;z-index:0}#cvG{z-index:1;background:transparent}#cvF.drag,#cvG.drag{cursor:grabbing}#tipF,#tipG{position:absolute;z-index:4;pointer-events:none;background:var(--glass,#162438ed);color:var(--text,#fff);padding:8px 12px;border:1px solid var(--edge,#ffffff38);border-radius:14px;box-shadow:0 6px 22px #0e294528;font:600 13px/1.3 sans-serif;opacity:0;max-width:min(280px,80vw);overflow-wrap:anywhere;width:max-content}#tipF small,#tipG small{display:block;opacity:.7;font-size:11px;font-weight:500}#atlas-html{position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden;transition:opacity .35s ease}@media (prefers-reduced-motion:reduce){#map,#flatBox,#globeBox,#atlas-html{transition:none}}";
        document.head.appendChild(css);
        function box(id) { var d = document.createElement("div"); d.id = id; return d; }
        var fb = box("flatBox"), cv = document.createElement("canvas");
        cv.id = "cvF";
        fb.appendChild(cv);
        var tip = document.createElement("div");
        tip.id = "tipF";
        fb.appendChild(tip);
        root.appendChild(fb);
        var gb = box("globeBox");
        var cv2 = document.createElement("canvas");
        cv2.id = "cvG";
        gb.appendChild(cv2);
        var tip2 = document.createElement("div");
        tip2.id = "tipG";
        gb.appendChild(tip2);
        root.appendChild(gb);
        var htmlPane = document.createElement("div");
        htmlPane.id = "atlas-html";
        root.appendChild(htmlPane);
        root.style.background = "#66abcf";
    })();
    // ===================== общая распаковка =====================
    function reader(b64) {
        var s = atob(b64), u = new Uint8Array(s.length), p = 0;
        for (var i = 0; i < s.length; i++)
            u[i] = s.charCodeAt(i);
        return { more: function () { return p < u.length; }, next: function () { var z = 0, sh = 0, b; do {
                b = u[p++];
                z |= (b & 127) << sh;
                sh += 7;
            } while (b & 128); return (z >>> 1) ^ -(z & 1); } };
    }
    // проекция Natural Earth (плоская карта)
    var WID = 4000, XMAX = PI * 0.8707;
    function ne(lo, la) { var p2 = la * la, p4 = p2 * p2; return [lo * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4))), la * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)))]; }
    var S0 = WID / (2 * XMAX), YTOP = ne(0, 84 * PI / 180)[1], YBOT = ne(0, -58 * PI / 180)[1], HF = (YTOP - YBOT) * S0;
    function flatXY(lo, la) { var p = ne(lo, la); return [p[0] * S0 + WID / 2, (YTOP - p[1]) * S0]; }
    function unflat(fx, fy) {
        var X = (fx - WID / 2) / S0, Y = YTOP - fy / S0, phi = Y / 1.007226;
        for (var i = 0; i < 8; i++) {
            var p2 = phi * phi, p4 = p2 * p2, f = phi * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4))) - Y, df = 1.007226 + 3 * 0.015085 * p2 + p4 * (-0.044475 * 9 + 0.028874 * 11 * p2 - 0.005916 * 13 * p4);
            phi -= f / df;
        }
        var p2b = phi * phi, p4b = p2b * p2b, lam = X / (0.8707 - 0.131979 * p2b + p4b * (-0.013791 + p4b * (0.003971 * p2b - 0.001529 * p4b)));
        return Math.abs(lam) > PI ? null : [lam / D2R, phi / D2R]; // в сотых долях градуса
    }
    // ---------- полигоны ----------
    var lx = [], ly = [], rStart = [], rLen = [], rHole = [], rCx = [], rCy = [], rCz = [], rSin = [], rbx0 = [], rby0 = [], rbx1 = [], rby1 = [];
    var ents = [], byLayer = { W: [], R: [], C: [], G: [], B: [] };
    ["W", "R", "C", "G", "B"].forEach(function (L) {
        var rd = reader(G["d" + L]), idx = 0;
        while (rd.more()) {
            var info = G.n[L] ? G.n[L][idx] : null, e = { L: L, r0: rStart.length, bb: [1e9, 1e9, -1e9, -1e9], nb: 0, name: "", sub: "" };
            if (L === "W") {
                e.name = info[0];
                e.nb = info[1];
            }
            else if (L === "G") {
                e.name = info[0];
                e.sub = G.c[info[1]];
            }
            else if (L === "R") {
                e.name = info;
                e.sub = "Россия";
            }
            else if (L === "C") {
                e.name = info;
                e.sub = "Китай";
            }
            var nr = rd.next();
            for (var r = 0; r < nr; r++) {
                var n = rd.next(), x = rd.next(), y = rd.next(), sx = 0, sy = 0, sz = 0, pts = [], fx0 = 1e9, fy0 = 1e9, fx1 = -1e9, fy1 = -1e9;
                rStart.push(lx.length);
                for (var i = 0; i < n; i++) {
                    if (i) {
                        x += rd.next();
                        y += rd.next();
                    }
                    lx.push(x);
                    ly.push(y);
                    var la = y * D2R, lo = x * D2R, c = Math.cos(la), X = c * Math.sin(lo), Y = Math.sin(la), Z = c * Math.cos(lo);
                    pts.push(X, Y, Z);
                    sx += X;
                    sy += Y;
                    sz += Z;
                    var f = flatXY(lo, la);
                    if (f[0] < fx0)
                        fx0 = f[0];
                    if (f[0] > fx1)
                        fx1 = f[0];
                    if (f[1] < fy0)
                        fy0 = f[1];
                    if (f[1] > fy1)
                        fy1 = f[1];
                    if (x < e.bb[0])
                        e.bb[0] = x;
                    if (y < e.bb[1])
                        e.bb[1] = y;
                    if (x > e.bb[2])
                        e.bb[2] = x;
                    if (y > e.bb[3])
                        e.bb[3] = y;
                }
                var m = Math.hypot(sx, sy, sz) || 1;
                sx /= m;
                sy /= m;
                sz /= m;
                var cmin = 1;
                for (var k = 0; k < pts.length; k += 3) {
                    var dt = pts[k] * sx + pts[k + 1] * sy + pts[k + 2] * sz;
                    if (dt < cmin)
                        cmin = dt;
                }
                rLen.push(n);
                rHole.push(0);
                rCx.push(sx);
                rCy.push(sy);
                rCz.push(sz);
                rSin.push(Math.sin(Math.acos(Math.max(-1, Math.min(1, cmin)))));
                rbx0.push(fx0);
                rby0.push(fy0);
                rbx1.push(fx1);
                rby1.push(fy1);
            }
            e.r1 = rStart.length;
            ents.push(e);
            byLayer[L].push(ents.length - 1);
            idx++;
        }
    });
    var NV = lx.length, LX = Int32Array.from(lx), LY = Int32Array.from(ly), VX = new Float32Array(NV), VY = new Float32Array(NV), VZ = new Float32Array(NV), FXv = new Float32Array(NV), FYv = new Float32Array(NV);
    for (var i = 0; i < NV; i++) {
        var la = LY[i] * D2R, lo = LX[i] * D2R, c = Math.cos(la);
        VX[i] = c * Math.sin(lo);
        VY[i] = Math.sin(la);
        VZ[i] = c * Math.cos(lo);
        var f = flatXY(lo, la);
        FXv[i] = f[0];
        FYv[i] = f[1];
    }
    function ringContains(r, x, y) {
        var s = rStart[r], n = rLen[r], c = false, i, j = n - 1, xi, yi, xj, yj;
        for (i = 0; i < n; i++) {
            xi = lx[s + i];
            yi = ly[s + i];
            xj = lx[s + j];
            yj = ly[s + j];
            if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi)
                c = !c;
            j = i;
        }
        return c;
    }
    (function markHoles() {
        var ei, e, r, i, s, n, a, x, y, px, py, areas, bestA, sign, cx, cy, o;
        for (ei = 0; ei < ents.length; ei++) {
            e = ents[ei];
            if (e.r1 - e.r0 < 2)
                continue;
            areas = [];
            bestA = 0;
            for (r = e.r0; r < e.r1; r++) {
                s = rStart[r];
                n = rLen[r];
                a = 0;
                px = lx[s];
                py = ly[s];
                for (i = 1; i < n; i++) {
                    x = lx[s + i];
                    y = ly[s + i];
                    a += px * y - x * py;
                    px = x;
                    py = y;
                }
                a += px * ly[s] - lx[s] * py;
                areas[r] = a;
                if (Math.abs(a) > Math.abs(bestA))
                    bestA = a;
            }
            if (!bestA)
                continue;
            sign = bestA > 0 ? 1 : -1;
            for (r = e.r0; r < e.r1; r++) {
                if ((areas[r] || 0) * sign >= 0)
                    continue;
                s = rStart[r];
                n = rLen[r];
                cx = 0;
                cy = 0;
                for (i = 0; i < n; i++) {
                    cx += lx[s + i];
                    cy += ly[s + i];
                }
                cx /= n;
                cy /= n;
                for (o = e.r0; o < e.r1; o++) {
                    if (o === r || (areas[o] || 0) * sign <= 0)
                        continue;
                    if (ringContains(o, cx, cy)) {
                        rHole[r] = 1;
                        break;
                    }
                }
            }
        }
    })();
    lx = ly = null;
    var rSkip = new Uint8Array(rStart.length);
    ents.forEach(function (e) {
        if (e.name !== "Армения" && e.name !== "Азербайджан")
            return;
        for (var r = e.r0; r < e.r1; r++)
            if (rLen[r] < 4)
                rSkip[r] = 1;
    });
    var NR = rStart.length;
    // ---------- общее состояние ----------
    var hoverEnt = -1, selEnt = -1, mode = "flat", views = {};
    function inside(e, lo, la) {
        var bb = e.bb;
        if (lo < bb[0] || lo > bb[2] || la < bb[1] || la > bb[3])
            return false;
        var c = false;
        for (var r = e.r0; r < e.r1; r++) {
            if (rSkip[r])
                continue;
            var s = rStart[r], n = rLen[r];
            for (var i = 0, j = n - 1; i < n; j = i++) {
                var xi = LX[s + i], yi = LY[s + i], xj = LX[s + j], yj = LY[s + j];
                if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi)
                    c = !c;
            }
        }
        return c;
    }
    function geoCovers(lo, la) {
        var rings = countryRings("UA");
        if (!rings.length)
            return true;
        var x = lo / 100, y = la / 100, r, i, j, ring, inn;
        for (r = 0; r < rings.length; r++) {
            ring = rings[r];
            inn = false;
            j = ring.length - 1;
            for (i = 0; i < ring.length; i++) {
                var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
                if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)
                    inn = !inn;
                j = i;
            }
            if (inn)
                return true;
        }
        return false;
    }
    function segDist2(px, py, ax, ay, bx, by) {
        var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t;
        if (!l2) {
            dx = px - ax;
            dy = py - ay;
            return dx * dx + dy * dy;
        }
        t = ((px - ax) * dx + (py - ay) * dy) / l2;
        if (t < 0)
            t = 0;
        else if (t > 1)
            t = 1;
        dx = px - (ax + t * dx);
        dy = py - (ay + t * dy);
        return dx * dx + dy * dy;
    }
    function nearestRegion(list, lo, la) {
        var best = -1, bestD = 1e18, i, e, r, s, n, j, d, pad = 250;
        for (i = 0; i < list.length; i++) {
            e = ents[list[i]];
            if (lo < e.bb[0] - pad || lo > e.bb[2] + pad || la < e.bb[1] - pad || la > e.bb[3] + pad)
                continue;
            for (r = e.r0; r < e.r1; r++) {
                s = rStart[r];
                n = rLen[r];
                if (n < 2)
                    continue;
                for (j = 1; j < n; j++) {
                    d = segDist2(lo, la, LX[s + j - 1], LY[s + j - 1], LX[s + j], LY[s + j]);
                    if (d < bestD) {
                        bestD = d;
                        best = list[i];
                    }
                }
            }
        }
        if (bestD > 250 * 250)
            return -1;
        return best;
    }
    function pickLL(lo, la) {
        var country = -1, i, L = byLayer.W;
        for (i = 0; i < L.length; i++)
            if (inside(ents[L[i]], lo, la)) {
                country = L[i];
                break;
            }
        if (country >= 0 && ents[country].name === "Украина" && !geoCovers(lo, la))
            country = -1;
        var host = country >= 0 ? ents[country] : null;
        var list = regionsOf(host ? entityIso(host) : "");
        var best = -1, bestA = Infinity, r, area;
        for (i = 0; i < list.length; i++) {
            r = ents[list[i]];
            if (!inside(r, lo, la))
                continue;
            area = Math.max(0, r.bb[2] - r.bb[0]) * Math.max(0, r.bb[3] - r.bb[1]);
            if (area < bestA) {
                bestA = area;
                best = list[i];
            }
        }
        if (best >= 0) {
            if (hoverEnt >= 0 && hoverEnt !== best) {
                var prev = ents[hoverEnt];
                if (prev && prev.L !== "W") {
                    var pad = 22, bb = prev.bb;
                    if (lo >= bb[0] - pad && lo <= bb[2] + pad && la >= bb[1] - pad && la <= bb[3] + pad) {
                        var pArea = Math.max(1, bb[2] - bb[0]) * Math.max(1, bb[3] - bb[1]);
                        var bArea = Math.max(1, ents[best].bb[2] - ents[best].bb[0]) * Math.max(1, ents[best].bb[3] - ents[best].bb[1]);
                        if (pArea < bArea * 0.45)
                            return hoverEnt;
                    }
                }
            }
            return best;
        }
        if (list.length) {
            var near = nearestRegion(list, lo, la);
            if (near >= 0)
                return near;
        }
        if (country < 0) {
            var order = ["R", "C", "G"], k;
            for (k = 0; k < order.length; k++) {
                L = byLayer[order[k]] || [];
                for (i = 0; i < L.length; i++) {
                    r = ents[L[i]];
                    if (!inside(r, lo, la))
                        continue;
                    area = Math.max(0, r.bb[2] - r.bb[0]) * Math.max(0, r.bb[3] - r.bb[1]);
                    if (area < bestA) {
                        bestA = area;
                        best = L[i];
                    }
                }
            }
        }
        return best >= 0 ? best : country;
    }
    function entityIso(e) {
        if (!e)
            return "";
        if (e.L === "R" || e.sub === "Россия")
            return "RU";
        if (e.L === "C" || e.sub === "Китай")
            return "CN";
        var sub = String(e.L === "W" ? (e.name || "") : (e.sub || ""));
        var n = sub.toLowerCase().replace(/ё/g, "е");
        if (n === "беларусь" || n === "белоруссия")
            return "BY";
        if (e.iso)
            return e.iso;
        return isoOfName(sub || e.name || "");
    }
    var regsByIso = null;
    function regionsOf(iso) {
        if (!iso)
            return [];
        if (!regsByIso) {
            stampIso();
            regsByIso = {};
            ["R", "C", "G"].forEach(function (L) {
                (byLayer[L] || []).forEach(function (idx) {
                    var id = entityIso(ents[idx]);
                    if (!id)
                        return;
                    (regsByIso[id] = regsByIso[id] || []).push(idx);
                });
            });
        }
        return regsByIso[iso] || [];
    }
    function regionLayerOpen(e) {
        if (!e || e.L === "W")
            return false;
        var iso = entityIso(e);
        if (!iso)
            return false;
        return !!(markC[iso] || washIso[iso]);
    }
    function countryHasMarkedRegions(iso) {
        var list = regionsOf(iso), i;
        if (!iso || !list.length)
            return false;
        for (i = 0; i < list.length; i++)
            if (regionMarked(ents[list[i]]))
                return true;
        return false;
    }
    function showTip(tip, box, e, i) {
        if (i < 0) {
            tip.style.opacity = 0;
            return;
        }
        var r = box.getBoundingClientRect(), en = ents[i];
        if (tip.dataset.entity !== String(i)) {
            tip.dataset.entity = String(i);
            tip.textContent = en.name;
            if (en.sub) {
                var s = document.createElement("small");
                s.textContent = en.sub;
                tip.appendChild(s);
            }
        }
        var x = e.clientX - r.left, y = e.clientY - r.top;
        var w = tip.offsetWidth, h = tip.offsetHeight;
        tip.style.left = Math.max(4, x + 16 + w > r.width ? x - w - 12 : x + 12) + "px";
        tip.style.top = Math.max(4, y + 16 + h > r.height ? y - h - 12 : y + 12) + "px";
        tip.style.opacity = 1;
    }
    function setSelected(i) {
        selEnt = (i === selEnt) ? -1 : i;
        var t = "";
        if (selEnt >= 0) {
            var en = ents[selEnt];
            t = en.sub ? en.name + " — " + en.sub : en.name;
            // Хук для вашего кода: window.addEventListener("mapselect", function (ev) { ev.detail.name })
            window.dispatchEvent(new CustomEvent("mapselect", { detail: { name: en.name, country: en.sub || en.name } }));
        }
        $("stF") && ($("stF").textContent = t);
        $("stG") && ($("stG").textContent = t);
    }
    function pinchDist(a, b) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
    function hostEntities(e) {
        var iso = entityIso(e), out = [], seen = {}, i, w, id, wiso, sub;
        if (!e)
            return out;
        if (e.L === "R" || iso === "RU") {
            for (i = 0; i < byLayer.R.length; i++)
                out.push(ents[byLayer.R[i]]);
            return out;
        }
        sub = e.L === "W" ? (e.name || "") : (e.sub || "");
        for (i = 0; i < byLayer.W.length; i++) {
            id = byLayer.W[i];
            if (seen[id])
                continue;
            w = ents[id];
            wiso = w.iso || entityIso(w);
            if (w === e || (iso && wiso === iso) || (sub && w.name === sub)) {
                seen[id] = 1;
                out.push(w);
            }
        }
        if (!out.length && e.L !== "W")
            out.push(e);
        return out;
    }
    // ===================== ПЛОСКАЯ КАРТА =====================
    views.flat = (function () {
        var box = $("flatBox"), cv = $("cvF"), ctx = cv.getContext("2d"), tip = $("tipF");
        var cw = 800, ch = 350, dpr = 1, k = 1, tx = 0, ty = 0, KMAX = 170, raf = 0;
        function kMin() { var need = HF / WID * cw; return Math.max(0.4, Math.min(1, ch / Math.max(1, need))); }
        // Terrain supplies colour only. Coastlines and visited areas share the
        // same projected atlas vertices, including small offshore islands.
        const texture = new Image();
        texture.decoding = "async";
        texture.onload = () => { bkey = ""; schedule(); };
        texture.src = "geo/atlas-tf.jpg?v=94";
        const landIds = byLayer.W.concat(byLayer.R);
        // A seam can take a tint only if every touching polygon has that tint.
        // These display paths never participate in picking, statistics or exports.
        const patches = seams.map(row => {
            const split = row.indexOf(-1), path = new Path2D();
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (let j = split + 1; j < row.length; j += 2) {
                const [x, y] = flatXY(row[j] * PI / 18000000, row[j + 1] * PI / 18000000);
                x0 = Math.min(x, x0);
                x1 = Math.max(x, x1);
                y0 = Math.min(y, y0);
                y1 = Math.max(y, y1);
                if (j === split + 1)
                    path.moveTo(x, y);
                else
                    path.lineTo(x, y);
            }
            path.closePath();
            return { ids: row.slice(0, split), path, x0, x1, y0, y1 };
        });
        let countryPatches = [], regionPatches = [];
        const paths = new Map();
        function polygon(r) {
            let path = paths.get(r);
            if (path)
                return path;
            path = new Path2D();
            const start = rStart[r], end = start + rLen[r];
            // Consistent winding lets adjacent polygons share a single fill.
            let area = 0;
            for (let j = start, prev = end - 1; j < end; prev = j++)
                area += FXv[prev] * FYv[j] - FXv[j] * FYv[prev];
            const reverse = (area < 0) !== !!rHole[r];
            for (let j = start; j < end; j++) {
                const i = reverse ? end - 1 - (j - start) : j;
                if (j === start)
                    path.moveTo(FXv[i], FYv[i]);
                else
                    path.lineTo(FXv[i], FYv[i]);
            }
            path.closePath();
            paths.set(r, path);
            return path;
        }
        function visiblePath(ids, bridges, x0, y0, x1, y1) {
            const path = new Path2D();
            for (const id of ids) {
                const e = ents[id];
                for (let r = e.r0; r < e.r1; r++) {
                    if (rSkip[r] || rbx1[r] < x0 || rbx0[r] > x1 || rby1[r] < y0 || rby0[r] > y1)
                        continue;
                    path.addPath(polygon(r));
                }
            }
            for (const p of bridges) {
                if (p.x1 >= x0 && p.x0 <= x1 && p.y1 >= y0 && p.y0 <= y1)
                    path.addPath(p.path);
            }
            return path;
        }
        var show = { rd: false, rl: false, rv: true };
        var LAYERS = [];
        function addTiers(key, arr, ths, style) {
            if (!arr || !arr.length)
                return;
            arr.forEach(function (b, i) { LAYERS.push({ key: key, b64: b, th: ths[i], style: style, ready: false, rank: i }); });
        }
        addTiers("rv", G.rv, [0.75, 2.6, 4.5, 7], { c: "#348fb4", w: 1, a: 0.56 });
        LAYERS.forEach(function (L) {
            if (L.key !== "rv")
                return;
            L.style = { c: "#348fb4", w: [1.05, 0.9, 0.75, 0.6][L.rank] || 1, a: 0.56 };
        });
        function load(L) {
            var rd = reader(L.b64), n = rd.next(), ps = new Int32Array(n), pl = new Int32Array(n), bx = new Float32Array(n * 4), px = [], py = [], gx = [], gy = [];
            for (var i = 0; i < n; i++) {
                var m = rd.next(), x = rd.next(), y = rd.next();
                ps[i] = px.length;
                pl[i] = m;
                var a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9;
                for (var j = 0; j < m; j++) {
                    if (j) {
                        x += rd.next();
                        y += rd.next();
                    }
                    var f = flatXY(x * D2R, y * D2R);
                    px.push(f[0]);
                    py.push(f[1]);
                    gx.push(x / 100);
                    gy.push(y / 100);
                    if (f[0] < a0)
                        a0 = f[0];
                    if (f[0] > a1)
                        a1 = f[0];
                    if (f[1] < b0)
                        b0 = f[1];
                    if (f[1] > b1)
                        b1 = f[1];
                }
                bx[i * 4] = a0;
                bx[i * 4 + 1] = b0;
                bx[i * 4 + 2] = a1;
                bx[i * 4 + 3] = b1;
            }
            L.n = n;
            L.ps = ps;
            L.pl = pl;
            L.bx = bx;
            L.px = Float32Array.from(px);
            L.py = Float32Array.from(py);
            L.gx = Float32Array.from(gx);
            L.gy = Float32Array.from(gy);
            L.ready = true;
            L.b64 = null;
        }
        function resize() {
            var r = box.getBoundingClientRect();
            var nw = Math.max(200, r.width), nh = Math.max(100, r.height), nd = (window.devicePixelRatio || 1);
            nd = nw * nh > 900000 ? Math.min(nd, 1.25) : Math.min(nd, 1.5);
            var pw = Math.round(nw * nd), ph = Math.round(nh * nd);
            if (cw === nw && ch === nh && dpr === nd && cv.width === pw && cv.height === ph)
                return false;
            cw = nw;
            ch = nh;
            dpr = nd;
            clamp();
            return true;
        }
        function clamp() {
            k = Math.max(kMin(), Math.min(KMAX, k));
            var kk = cw / WID * k, w = WID * kk, h = HF * kk;
            tx = w <= cw ? (cw - w) / 2 : Math.min(0, Math.max(cw - w, tx));
            ty = h <= ch ? (ch - h) / 2 : Math.min(0, Math.max(ch - h, ty));
        }
        function ringPath(c, r) {
            if (rSkip[r])
                return;
            const start = rStart[r], end = start + rLen[r];
            c.moveTo(FXv[start], FYv[start]);
            for (let i = start + 1; i < end; i++)
                c.lineTo(FXv[i], FYv[i]);
            c.closePath();
        }
        function entPathFull(c, e) { for (var r = e.r0; r < e.r1; r++)
            ringPath(c, r); }
        const bc = document.createElement("canvas"), bctx = bc.getContext("2d", { alpha: false });
        let bkey = "", hold = 0, zoomIdle = 0;
        let countries = [], regions = [], stamp = "";
        const world = document.createElement("canvas");
        let worldKey = "";
        function surface(c, x0, y0, x1, y1) {
            c.save();
            c.clip(visiblePath(landIds, patches, x0, y0, x1, y1));
            c.fillStyle = "#e4edda";
            c.fillRect(x0, y0, x1 - x0, y1 - y0);
            if (texture.naturalWidth) {
                c.globalAlpha = .36;
                c.drawImage(texture, 0, 0, WID, HF);
                c.globalAlpha = 1;
            }
            c.fillStyle = fillCountry();
            c.fill(visiblePath(countries, countryPatches, x0, y0, x1, y1));
            c.fillStyle = fillRegion();
            c.fill(visiblePath(regions, regionPatches, x0, y0, x1, y1));
            c.restore();
        }
        function base(k, tx, ty, moving) {
            const kk = cw / WID * k, x0 = -tx / kk, y0 = -ty / kk, x1 = (cw - tx) / kk, y1 = (ch - ty) / kk;
            stampIso();
            const revision = markRev + "|" + isoEpoch;
            if (stamp !== revision) {
                countries = byLayer.W.filter(i => litCountry(ents[i]));
                if (washIso.RU || markC.RU)
                    countries.push(...byLayer.R.filter(i => !regionSkipped(ents[i])));
                regions = byLayer.R.concat(byLayer.C, byLayer.G).filter(i => regionMarked(ents[i]));
                const filled = new Set(countries), highlighted = new Set(regions);
                countryPatches = patches.filter(p => p.ids.every(id => filled.has(id)));
                regionPatches = patches.filter(p => p.ids.every(id => highlighted.has(id)));
                stamp = revision;
            }
            const c = bctx;
            c.setTransform(dpr, 0, 0, dpr, 0, 0);
            const ocean = c.createLinearGradient(0, ty, 0, ty + HF * kk);
            ocean.addColorStop(0, "#91c6e4");
            ocean.addColorStop(1, "#69abd4");
            c.fillStyle = ocean;
            c.fillRect(0, 0, cw, ch);
            c.save();
            c.translate(tx, ty);
            c.scale(kk, kk);
            if (kk * dpr < .8 || (moving && kk < 1.6)) {
                // Cache the entire world, never a cropped screenshot of the old viewport.
                const cacheKey = stamp + "|" + texture.naturalWidth;
                if (worldKey !== cacheKey) {
                    world.width = 3200;
                    world.height = Math.ceil(HF * .8);
                    const g = world.getContext("2d");
                    g.scale(.8, .8);
                    surface(g, 0, 0, WID, HF);
                    worldKey = cacheKey;
                }
                c.drawImage(world, 0, 0, WID, world.height / .8);
            }
            else
                surface(c, x0, y0, x1, y1);
            (function paintFlatOverlays() {
                var ids = Object.keys(washIso), k, iso, rings, ring, i, p, minx, miny, maxx, maxy, sw, sh;
                for (k in markC)
                    if (ids.indexOf(k) < 0)
                        ids.push(k);
                for (k = 0; k < ids.length; k++) {
                    iso = ids[k];
                    if (!overlayWanted(iso))
                        continue;
                    if (!traceFlat(c, iso))
                        continue;
                    c.fillStyle = fillCountry(true);
                    c.fill("nonzero");
                    rings = countryRings(iso);
                    if (!rings.length || !rings[0].length)
                        continue;
                    ring = rings[0];
                    minx = 1e9;
                    miny = 1e9;
                    maxx = -1e9;
                    maxy = -1e9;
                    for (i = 0; i < ring.length; i++) {
                        p = flatXY(ring[i][0] * PI / 180, ring[i][1] * PI / 180);
                        if (p[0] < minx)
                            minx = p[0];
                        if (p[0] > maxx)
                            maxx = p[0];
                        if (p[1] < miny)
                            miny = p[1];
                        if (p[1] > maxy)
                            maxy = p[1];
                    }
                    sw = (maxx - minx) * kk;
                    sh = (maxy - miny) * kk;
                    if (sw < 13 && sh < 13) {
                        c.beginPath();
                        c.arc((minx + maxx) / 2, (miny + maxy) / 2, 7 / kk, 0, 2 * PI);
                        c.fillStyle = fillDot();
                        c.fill();
                        c.lineWidth = 1.2 / kk;
                        c.strokeStyle = "rgba(255,255,255,.96)";
                        c.stroke();
                    }
                }
            })();
            c.restore();
            paintNets(bctx, k, tx, ty, moving);
        }
        function paintNets(target, k, tx, ty, moving) {
            var kk = cw / WID * k, vx0 = -tx / kk, vx1 = (cw - tx) / kk, vy0 = -ty / kk, vy1 = (ch - ty) / kk, any = false;
            const detail = k * cw / WID;
            const visible = L => k >= L.th && (show[L.key] || (L.key === "rd" && detail > 2 + L.rank * 2));
            LAYERS.forEach(L => { if (visible(L))
                any = true; });
            if (!any)
                return;
            target.setTransform(dpr, 0, 0, dpr, 0, 0);
            target.save();
            target.translate(tx, ty);
            target.scale(kk, kk);
            target.lineJoin = "round";
            target.lineCap = "round";
            LAYERS.forEach(function (L) {
                if (!visible(L))
                    return;
                if (!L.ready)
                    load(L);
                target.beginPath();
                const secondary = L.key === "rd" && !show.rd;
                for (var i = 0; i < L.n; i++) {
                    var b = i * 4;
                    if (L.bx[b + 2] < vx0 || L.bx[b] > vx1 || L.bx[b + 3] < vy0 || L.bx[b + 1] > vy1)
                        continue;
                    var s = L.ps[i], m = L.pl[i], j;
                    target.moveTo(L.px[s], L.py[s]);
                    // Soften only the decorative network. Route and territory points stay exact.
                    for (j = 1; j < m; j++) {
                        const t = s + j, x = L.px[t], y = L.py[t];
                        if (moving || j === m - 1 || (!secondary && L.key !== "rv") || kk < 1) {
                            target.lineTo(x, y);
                            continue;
                        }
                        const a = Math.min(.18, 3 / (kk * (Math.hypot(L.px[t - 1] - x, L.py[t - 1] - y) || 1)));
                        const b = Math.min(.18, 3 / (kk * (Math.hypot(L.px[t + 1] - x, L.py[t + 1] - y) || 1)));
                        target.lineTo(x + (L.px[t - 1] - x) * a, y + (L.py[t - 1] - y) * a);
                        target.quadraticCurveTo(x, y, x + (L.px[t + 1] - x) * b, y + (L.py[t + 1] - y) * b);
                    }
                }
                target.strokeStyle = secondary ? "#fffcef" : L.style.c;
                target.globalAlpha = secondary ? Math.min(.48, (detail - 2 - L.rank * 2) * .12) : L.style.a;
                target.lineWidth = (secondary ? 1.55 - L.rank * .22 : L.style.w) / kk;
                target.setLineDash(L.style.dash ? L.style.dash.map(function (d) { return d / kk; }) : []);
                target.stroke();
            });
            target.setLineDash([]);
            target.globalAlpha = 1;
            target.restore();
        }
        // During gestures reuse a wider view only while it covers every pixel.
        // Markers and routes are always projected against the current camera.
        let cachedK = 1, cachedX = 0, cachedY = 0;
        function draw() {
            const pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
            const moving = !!hold || cv.classList.contains("drag");
            const key = [cw, ch, dpr, moving, show.rd, show.rl, show.rv, markRev, isoEpoch, texture.naturalWidth].join("|");
            if (bc.width !== pw || bc.height !== ph) {
                bc.width = pw;
                bc.height = ph;
                bkey = "";
            }
            let scale = k / cachedK, dx = tx - cachedX * scale, dy = ty - cachedY * scale;
            const covered = scale <= 2.65 && dx <= 0 && dy <= 0 && dx + cw * scale >= cw && dy + ch * scale >= ch;
            const exact = scale === 1 && dx === 0 && dy === 0;
            if (key !== bkey || !(moving ? covered : exact)) {
                scale = moving ? 1.55 : 1;
                dx = cw * (1 - scale) / 2;
                dy = ch * (1 - scale) / 2;
                cachedK = k / scale;
                cachedX = (tx - dx) / scale;
                cachedY = (ty - dy) / scale;
                base(cachedK, cachedX, cachedY, moving);
                bkey = key;
            }
            if (cv.width !== pw || cv.height !== ph) {
                cv.width = pw;
                cv.height = ph;
            }
            ctx.setTransform(scale, 0, 0, scale, dx * pw / cw, dy * ph / ch);
            ctx.drawImage(bc, 0, 0);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            if (moving) {
                if (hooks.paint)
                    hooks.paint(ctx, true);
                return;
            }
            var kk = cw / WID * k;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.save();
            ctx.translate(tx, ty);
            ctx.scale(kk, kk);
            ctx.lineJoin = "round";
            [[hoverEnt, "rgba(255,255,255,.36)"], [selEnt, "rgba(255,206,117,.58)"]].forEach(function (h) {
                if (h[0] < 0)
                    return;
                var e = ents[h[0]], hi, host;
                var hosts = hostEntities(e);
                for (hi = 0; hi < hosts.length; hi++) {
                    host = hosts[hi];
                    if (e.L !== "W" && host === e)
                        continue;
                    ctx.beginPath();
                    entPathFull(ctx, host);
                    ctx.fillStyle = e.L === "W" ? h[1] : "rgba(125,198,255,.46)";
                    ctx.fill("evenodd");
                }
                if (e.L === "W")
                    return;
                ctx.beginPath();
                entPathFull(ctx, e);
                ctx.fillStyle = h[1];
                ctx.fill("evenodd");
            });
            ctx.restore();
            if (hooks.paint)
                hooks.paint(ctx);
        }
        function schedule() { if (!raf)
            raf = requestAnimationFrame(function () { raf = 0; if (mode === "flat")
                draw(); }); }
        let zoomFrame = 0, remaining = 0, anchorX = 0, anchorY = 0;
        function stepZoom(px, py, f) {
            const next = Math.max(kMin(), Math.min(KMAX, k * f));
            tx = px - (px - tx) * next / k;
            ty = py - (py - ty) * next / k;
            k = next;
            clamp();
            hold = 1;
            tip.style.opacity = 0;
            hoverEnt = -1;
            if (zoomIdle)
                clearTimeout(zoomIdle);
            zoomIdle = setTimeout(() => { hold = 0; schedule(); if (hooks.afterView)
                hooks.afterView(); }, 90);
        }
        function stopZoom() {
            cancelAnimationFrame(zoomFrame);
            zoomFrame = 0;
            remaining = 0;
        }
        function animateZoom() {
            zoomFrame = 0;
            if (mode !== "flat") {
                remaining = 0;
                return;
            }
            const delta = Math.abs(remaining) < .012 ? remaining : remaining * .4;
            remaining -= delta;
            stepZoom(anchorX, anchorY, Math.exp(delta));
            if (raf)
                cancelAnimationFrame(raf);
            raf = 0;
            draw();
            if (remaining)
                zoomFrame = requestAnimationFrame(animateZoom);
        }
        function zoomAt(px, py, f) {
            if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
                stepZoom(px, py, f);
                schedule();
                return;
            }
            anchorX = px;
            anchorY = py;
            remaining = Math.log(Math.max(kMin(), Math.min(KMAX, k * Math.exp(remaining) * f)) / k);
            if (!zoomFrame)
                zoomFrame = requestAnimationFrame(animateZoom);
        }
        function local(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
        function llAt(px, py) { var kk = cw / WID * k; return unflat((px - tx) / kk, (py - ty) / kk); }
        function pickAt(px, py) { var q = llAt(px, py); return q ? pickLL(q[0], q[1]) : -1; }
        var ptrs = {}, last = null, moved = 0, pinch = 0;
        cv.addEventListener("pointerdown", function (e) { stopZoom(); ptrs[e.pointerId] = e; moved = 0; cv.setPointerCapture(e.pointerId); last = { x: e.clientX, y: e.clientY }; var ids = Object.keys(ptrs); if (ids.length === 2)
            pinch = pinchDist(ptrs[ids[0]], ptrs[ids[1]]); });
        cv.addEventListener("pointermove", function (e) {
            if (!ptrs[e.pointerId]) {
                hover(e);
                return;
            }
            ptrs[e.pointerId] = e;
            var ids = Object.keys(ptrs);
            if (ids.length === 2) {
                var a = ptrs[ids[0]], b = ptrs[ids[1]], d = pinchDist(a, b);
                if (pinch) {
                    var p = local({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
                    if (d > 0) {
                        stepZoom(p.x, p.y, d / pinch);
                        schedule();
                    }
                }
                pinch = d;
                moved = 99;
                return;
            }
            var dx = e.clientX - last.x, dy = e.clientY - last.y;
            moved += Math.abs(dx) + Math.abs(dy);
            if (moved > 5) {
                cv.classList.add("drag");
                tip.style.opacity = 0;
            }
            tx += dx;
            ty += dy;
            last = { x: e.clientX, y: e.clientY };
            clamp();
            schedule();
            if (hooks.move)
                hooks.move();
        });
        function end(e) { delete ptrs[e.pointerId]; pinch = 0; cv.classList.remove("drag"); var ids = Object.keys(ptrs); if (ids.length === 1)
            last = { x: ptrs[ids[0]].clientX, y: ptrs[ids[0]].clientY }; }
        var lastTap = 0, lastTapPt = null, tapTimer = 0;
        cv.addEventListener("pointerup", function (e) {
            var click = moved <= 5, p = local(e);
            end(e);
            if (click) {
                var now = Date.now();
                var near = lastTapPt && Math.abs(p.x - lastTapPt.x) < 32 && Math.abs(p.y - lastTapPt.y) < 32;
                if (near && now - lastTap < 320) {
                    clearTimeout(tapTimer);
                    lastTap = 0;
                    lastTapPt = null;
                    zoomAt(p.x, p.y, 2);
                    return;
                }
                lastTap = now;
                lastTapPt = p;
                clearTimeout(tapTimer);
                tapTimer = setTimeout(function () {
                    var q = llAt(p.x, p.y);
                    if (q && hooks.click)
                        hooks.click({ lat: q[1] / 100, lng: q[0] / 100, x: p.x, y: p.y });
                }, 280);
            }
            schedule();
            if (hooks.afterView)
                hooks.afterView();
        });
        cv.addEventListener("pointercancel", e => { end(e); schedule(); if (hooks.afterView)
            hooks.afterView(); });
        cv.addEventListener("pointerleave", function () { tip.style.opacity = 0; if (hoverEnt >= 0) {
            hoverEnt = -1;
            schedule();
        } });
        cv.addEventListener("wheel", function (e) { e.preventDefault(); var p = local(e); zoomAt(p.x, p.y, Math.exp(-Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? ch : 1))) * .00223)); }, { passive: false });
        function hover(e) {
            if (hold || e.pointerType === "touch")
                return;
            var p = local(e), i = pickAt(p.x, p.y);
            if (i !== hoverEnt) {
                hoverEnt = i;
                schedule();
            }
            showTip(tip, box, e, i);
        }
        const graphs = new Map();
        function traceKey(key, lat1, lng1, lat2, lng2) {
            let graph = graphs.get(key);
            if (!graph) {
                const layers = LAYERS.filter(l => l.key === key);
                if (!layers.length)
                    return null;
                graph = new Network();
                for (const layer of layers) {
                    if (!layer.ready)
                        load(layer);
                    for (let i = 0; i < layer.n; i++) {
                        let prev;
                        for (let j = layer.ps[i], end = j + layer.pl[i]; j < end; j++)
                            prev = graph.add(layer.gy[j], layer.gx[j], prev);
                    }
                }
                graphs.set(key, graph);
            }
            return graph.trace([lat1, lng1], [lat2, lng2]);
        }
        return {
            resize: resize, draw: schedule, drawNow: draw, paintRoutes: schedule, paintColors: function () { draw(); }, zoomAt: zoomAt, kMin: kMin,
            getK: function () { return k; },
            pose: function () { return { k: k, tx: tx, ty: ty }; },
            poseSet: function (p) { k = p.k; tx = p.tx; ty = p.ty; bkey = ""; schedule(); },
            getSize: function () { return { x: cw, y: ch }; },
            projectLL: function (lat, lng) { var f = flatXY(lng * PI / 180, lat * PI / 180), kk = cw / WID * k; return { x: f[0] * kk + tx, y: f[1] * kk + ty }; },
            flatOf: function (lat, lng) { return flatXY(lng * PI / 180, lat * PI / 180); },
            unproject: function (px, py) { var q = llAt(px, py); return q ? { lat: q[1] / 100, lng: q[0] / 100 } : null; },
            getCenter: function () { var q = llAt(cw / 2, ch / 2); return q ? { lon: q[0] / 100, lat: q[1] / 100, z: k } : { lon: 40, lat: 48, z: k }; },
            setCenter: function (lon, lat, z) { stopZoom(); var f = flatXY(lon * PI / 180, lat * PI / 180); k = Math.max(kMin(), Math.min(KMAX, z)); var kk = cw / WID * k; tx = cw / 2 - f[0] * kk; ty = ch / 2 - f[1] * kk; clamp(); schedule(); },
            glance: function (lon, lat) { var f = flatXY(lon * PI / 180, lat * PI / 180), kk = cw / WID * k; tx = cw / 2 - f[0] * kk; ty = ch / 2 - f[1] * kk; clamp(); hold = 1; schedule(); if (zoomIdle)
                clearTimeout(zoomIdle); zoomIdle = setTimeout(function () { zoomIdle = 0; hold = 0; bkey = ""; schedule(); }, 240); },
            setCenterFromFlat: function (fx, fy, nk) { stopZoom(); k = Math.max(kMin(), Math.min(KMAX, nk)); var kk = cw / WID * k; tx = cw / 2 - fx * kk; ty = ch / 2 - fy * kk; clamp(); schedule(); },
            netLayers: function () { return LAYERS; },
            netOn: function (key) { return !!show[key]; },
            ensure: function (L) { if (L && !L.ready && L.b64)
                load(L); },
            setShow: function (key, on) { show[key] = !!on; bkey = ""; schedule(); },
            hasKey: function (key) { for (var i = 0; i < LAYERS.length; i++)
                if (LAYERS[i].key === key)
                    return true; return false; },
            addNet: function (key, arr) {
                if (!arr || !arr.length || this.hasKey(key))
                    return;
                if (key === "rd")
                    addTiers("rd", arr, [1.05, 6, 16, 32], { c: "#c08a4b", w: 0.8, a: 0.9 });
                else if (key === "rl")
                    addTiers("rl", arr, [1.05, 5, 14], { c: "#54606a", w: 1, a: 0.95, dash: [5, 3] });
                bkey = "";
            },
            warm: function (key) {
                var i, L = null;
                for (i = 0; i < LAYERS.length; i++)
                    if (LAYERS[i].key === key && (LAYERS[i].rank || 0) === 0)
                        L = LAYERS[i];
                if (L && !L.ready && L.b64)
                    load(L);
            },
            trace: function (key, lat1, lng1, lat2, lng2) { return traceKey(key, lat1, lng1, lat2, lng2); }
        };
    })();
    // ===================== ГЛОБУС =====================
    views.globe = (function () {
        var box = $("globeBox"), cv = $("cvG"), ctx = cv.getContext("2d", { alpha: true }), tip = $("tipG");
        var glcv = document.createElement("canvas");
        glcv.id = "cvGgl";
        glcv.style.opacity = "0";
        glcv.style.visibility = "hidden";
        glcv.style.pointerEvents = "none";
        box.insertBefore(glcv, cv);
        var tex = null, TW = 0, TH = 0, rbuf = document.createElement("canvas"), rctx = rbuf.getContext("2d"), rimg = null, gimg = new Image(), gready = false;
        var gl = null, glProg = null, glBuf = null, glTex = null, uLoc = null, sphereMode = "";
        gimg.onload = function () { gready = true; if (mode === "globe") {
            schedule();
        } };
        function startGlobe() { if (!gimg.getAttribute("src"))
            gimg.src = "geo/atlas-tg.jpg?v=94"; }
        if (typeof requestIdleCallback === "function")
            requestIdleCallback(startGlobe, { timeout: 4000 });
        else
            setTimeout(startGlobe, 2500);
        function bootGL() {
            if (sphereMode)
                return sphereMode === "webgl";
            var opts = { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false };
            var g = glcv.getContext("webgl2", opts) || glcv.getContext("webgl", opts) || glcv.getContext("experimental-webgl", opts);
            if (!g) {
                sphereMode = "cpu";
                return false;
            }
            function sh(type, src) {
                var s = g.createShader(type);
                g.shaderSource(s, src);
                g.compileShader(s);
                if (!g.getShaderParameter(s, g.COMPILE_STATUS)) {
                    sphereMode = "cpu";
                    return null;
                }
                return s;
            }
            var vs = sh(g.VERTEX_SHADER, "attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.0,1.0);}");
            var fs = sh(g.FRAGMENT_SHADER, "precision highp float;varying vec2 v;uniform sampler2D uTex;uniform float uLon,uLat,uR,uCx,uCy,uW,uH,uHas;const float PI=3.14159265;void main(){float px=(v.x*.5+.5)*uW;float py=(.5-v.y*.5)*uH;float nx=(px-uCx)/uR;float ny=(uCy-py)/uR;float r2=nx*nx+ny*ny;if(r2>=1.0){gl_FragColor=vec4(0.0);return;}float nz=sqrt(1.0-r2);float cp=cos(uLat),sp=sin(uLat),cl=cos(uLon),sl=sin(uLon);float Y=ny*cp+nz*sp;float z1=-ny*sp+nz*cp;float X=nx*cl+z1*sl;float Z=-nx*sl+z1*cl;float u=atan(X,Z)/(2.0*PI)+.5;float vv=.5+asin(clamp(Y,-1.0,1.0))/PI;vec3 col=uHas>.5?texture2D(uTex,vec2(u,vv),abs(u-.5)>.49?-14.0:0.0).rgb:vec3(.55,.70,.80);float limb=pow(nz,.55);col*=.86+.14*limb;float atmos=pow(1.0-nz,2.6);col=mix(col,vec3(.62,.82,.98),atmos*.42);gl_FragColor=vec4(col,1.0);}");
            if (!vs || !fs) {
                sphereMode = "cpu";
                return false;
            }
            var p = g.createProgram();
            g.attachShader(p, vs);
            g.attachShader(p, fs);
            g.bindAttribLocation(p, 0, "a");
            g.linkProgram(p);
            if (!g.getProgramParameter(p, g.LINK_STATUS)) {
                sphereMode = "cpu";
                return false;
            }
            gl = g;
            glProg = p;
            glBuf = g.createBuffer();
            g.bindBuffer(g.ARRAY_BUFFER, glBuf);
            g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
            uLoc = { lon: g.getUniformLocation(p, "uLon"), lat: g.getUniformLocation(p, "uLat"), R: g.getUniformLocation(p, "uR"), cx: g.getUniformLocation(p, "uCx"), cy: g.getUniformLocation(p, "uCy"), w: g.getUniformLocation(p, "uW"), h: g.getUniformLocation(p, "uH"), has: g.getUniformLocation(p, "uHas") };
            g.useProgram(p);
            g.uniform1i(g.getUniformLocation(p, "uTex"), 0);
            sphereMode = "webgl";
            return true;
        }
        // Project the whole painted surface at once. No straight polygon closures
        // across the horizon and no seams between adjoining visited regions.
        const surface = document.createElement("canvas");
        let surfaceKey = "", land;
        function mask(ids) {
            const path = new Path2D(), included = new Set(ids);
            for (const id of ids) {
                const e = ents[id];
                for (let r = e.r0; r < e.r1; r++) {
                    if (rSkip[r])
                        continue;
                    const start = rStart[r], end = start + rLen[r];
                    let area = 0;
                    for (let j = start, p = end - 1; j < end; p = j++)
                        area += LX[p] * LY[j] - LX[j] * LY[p];
                    const reverse = (area > 0) !== !!rHole[r];
                    for (let j = start; j < end; j++) {
                        const i = reverse ? end - 1 - (j - start) : j;
                        const x = 18000 + LX[i], y = 9000 - LY[i];
                        if (j === start)
                            path.moveTo(x, y);
                        else
                            path.lineTo(x, y);
                    }
                    path.closePath();
                }
            }
            for (const row of seams) {
                const split = row.indexOf(-1);
                if (!row.slice(0, split).every(i => included.has(i)))
                    continue;
                for (let j = split + 1; j < row.length; j += 2) {
                    const x = 18000 + row[j] / 1000, y = 9000 - row[j + 1] / 1000;
                    if (j === split + 1)
                        path.moveTo(x, y);
                    else
                        path.lineTo(x, y);
                }
                path.closePath();
            }
            return path;
        }
        function prepareSurface() {
            stampIso();
            const key = [markRev, isoEpoch, gready, bootGL()].join("/");
            if (key === surfaceKey)
                return;
            const width = bootGL() ? Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)) : 3600;
            if (surface.width !== width) {
                surface.width = width;
                surface.height = width / 2;
            }
            const c = surface.getContext("2d", { alpha: false });
            c.setTransform(width / 36000, 0, 0, width / 36000, 0, 0);
            const sea = c.createLinearGradient(0, 0, 0, 18000);
            sea.addColorStop(0, "#a3d8e9");
            sea.addColorStop(.52, "#559ed1");
            sea.addColorStop(1, "#86c6df");
            c.fillStyle = sea;
            c.fillRect(0, 0, 36000, 18000);
            land ??= mask(byLayer.W.concat(byLayer.R));
            c.save();
            c.clip(land);
            c.fillStyle = "#e4edda";
            c.fillRect(0, 0, 36000, 18000);
            if (gready) {
                c.globalAlpha = .42;
                c.drawImage(gimg, 0, 0, 36000, 18000);
                c.globalAlpha = 1;
            }
            const countries = byLayer.W.filter(i => litCountry(ents[i]));
            if (washIso.RU || markC.RU)
                countries.push(...byLayer.R.filter(i => !regionSkipped(ents[i])));
            c.fillStyle = fillCountry();
            c.fill(mask(countries));
            c.fillStyle = fillRegion();
            c.fill(mask(byLayer.R.concat(byLayer.C, byLayer.G).filter(i => regionMarked(ents[i]))));
            c.restore();
            surfaceKey = key;
            tex = null;
            if (glTex) {
                gl.deleteTexture(glTex);
                glTex = null;
            }
        }
        glcv.addEventListener("webglcontextlost", e => {
            e.preventDefault();
            sphereMode = "cpu";
            glTex = null;
            schedule();
        });
        glcv.addEventListener("webglcontextrestored", () => { sphereMode = ""; schedule(); });
        function uploadSphere() {
            if (glTex)
                return;
            const src = surface;
            var t = gl.createTexture();
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, t);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            var webgl2b = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
            var potOk = src.width && !(src.width & (src.width - 1)) && !(src.height & (src.height - 1));
            if (webgl2b || potOk) {
                try {
                    gl.generateMipmap(gl.TEXTURE_2D);
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
                }
                catch (e) { }
            }
            glTex = t;
        }
        function paintSphere() {
            if (bootGL()) {
                uploadSphere();
                if (glcv.width !== cv.width || glcv.height !== cv.height) {
                    glcv.width = cv.width;
                    glcv.height = cv.height;
                }
                gl.viewport(0, 0, glcv.width, glcv.height);
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
                gl.useProgram(glProg);
                gl.bindBuffer(gl.ARRAY_BUFFER, glBuf);
                gl.enableVertexAttribArray(0);
                gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
                gl.uniform1f(uLoc.lon, lon0 * PI / 180);
                gl.uniform1f(uLoc.lat, lat0 * PI / 180);
                gl.uniform1f(uLoc.R, R);
                gl.uniform1f(uLoc.cx, cx);
                gl.uniform1f(uLoc.cy, cy);
                gl.uniform1f(uLoc.w, cw);
                gl.uniform1f(uLoc.h, ch);
                gl.uniform1f(uLoc.has, glTex ? 1 : 0);
                if (glTex) {
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, glTex);
                }
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                return;
            }
        }
        function initTex() {
            if (tex)
                return;
            TW = surface.width;
            TH = surface.height;
            tex = surface.getContext("2d").getImageData(0, 0, TW, TH).data;
        }
        var SX = new Float32Array(NV), SY = new Float32Array(NV), ZV = new Uint8Array(NV), RVg = new Uint8Array(NR);
        var lon0 = 60, lat0 = 25, zoom = 1, cw = 600, ch = 600, dpr = 1, spinning = false, moving = 0, raf = 0, idle = 0, cl, sl, cp, sp, R, cx, cy;
        function setCam() { var a = lon0 * PI / 180, b = lat0 * PI / 180; cl = Math.cos(a); sl = Math.sin(a); cp = Math.cos(b); sp = Math.sin(b); R = Math.min(cw, ch) / 2 * 0.9 * zoom; cx = cw / 2; cy = ch / 2; }
        var gBase = document.createElement("canvas"), gbx = gBase.getContext("2d"), gBaseOk = false;
        function resize() {
            var r = box.getBoundingClientRect();
            var nw = Math.max(200, r.width), nh = Math.max(200, r.height), nd = (window.devicePixelRatio || 1);
            nd = nw * nh > 900000 ? Math.min(nd, 1.25) : Math.min(nd, 1.5);
            var pw = Math.round(nw * nd), ph = Math.round(nh * nd);
            if (cw === nw && ch === nh && dpr === nd && cv.width === pw && cv.height === ph)
                return false;
            cw = nw;
            ch = nh;
            dpr = nd;
            return true;
        }
        function hq() { return Math.min(1, 960 / Math.max(cw, ch)); }
        function relief(q, fast) {
            var rw = Math.max(2, Math.round(cw * q)), rh = Math.max(2, Math.round(ch * q)), kq = 1 / q;
            if (rbuf.width !== rw || rbuf.height !== rh) {
                rbuf.width = rw;
                rbuf.height = rh;
                rimg = rctx.createImageData(rw, rh);
            }
            var d = rimg.data, t = tex, TH1 = TH - 1;
            for (var y = 0; y < rh; y++) {
                var ny = (cy - (y + 0.5) * kq) / R, ny2 = ny * ny;
                for (var x = 0; x < rw; x++) {
                    var o = (y * rw + x) * 4, nx = ((x + 0.5) * kq - cx) / R, r2 = nx * nx + ny2;
                    if (r2 >= 1) {
                        d[o + 3] = 0;
                        continue;
                    }
                    var nz = Math.sqrt(1 - r2), Y = ny * cp + nz * sp, z1 = -ny * sp + nz * cp, X = nx * cl + z1 * sl, Z = -nx * sl + z1 * cl;
                    var u = (Math.atan2(X, Z) / (2 * PI) + 0.5) * TW - 0.5, v = (0.5 - Math.asin(Y) / PI) * TH - 0.5;
                    if (v < 0)
                        v = 0;
                    else if (v > TH1)
                        v = TH1;
                    if (fast) {
                        var uf = ((Math.round(u) % TW) + TW) % TW, vf = Math.round(v), p = (vf * TW + uf) * 4;
                        d[o] = t[p];
                        d[o + 1] = t[p + 1];
                        d[o + 2] = t[p + 2];
                        d[o + 3] = 255;
                        continue;
                    }
                    var u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0, v1 = v0 < TH1 ? v0 + 1 : v0, ua = ((u0 % TW) + TW) % TW, ub = (ua + 1) % TW;
                    var a = (v0 * TW + ua) * 4, b = (v0 * TW + ub) * 4, c = (v1 * TW + ua) * 4, e = (v1 * TW + ub) * 4, w1 = (1 - fu) * (1 - fv), w2 = fu * (1 - fv), w3 = (1 - fu) * fv, w4 = fu * fv;
                    d[o] = t[a] * w1 + t[b] * w2 + t[c] * w3 + t[e] * w4;
                    d[o + 1] = t[a + 1] * w1 + t[b + 1] * w2 + t[c + 1] * w3 + t[e + 1] * w4;
                    d[o + 2] = t[a + 2] * w1 + t[b + 2] * w2 + t[c + 2] * w3 + t[e + 2] * w4;
                    d[o + 3] = 255;
                }
            }
            rctx.putImageData(rimg, 0, 0);
        }
        function projectFull(e) {
            for (var r = e.r0; r < e.r1; r++) {
                var s0 = rStart[r], n = rLen[r], j, idx, X, Y, Z, x1, zz, y2, z, any = 0;
                for (j = 0; j < n; j++) {
                    idx = s0 + j;
                    X = VX[idx];
                    Y = VY[idx];
                    Z = VZ[idx];
                    x1 = X * cl - Z * sl;
                    zz = X * sl + Z * cl;
                    y2 = Y * cp - zz * sp;
                    z = Y * sp + zz * cp;
                    if (z > 0.02) {
                        ZV[idx] = 1;
                        SX[idx] = cx + R * x1;
                        SY[idx] = cy - R * y2;
                        any = 1;
                    }
                    else
                        ZV[idx] = 0;
                }
                if (any)
                    RVg[r] = 1;
            }
        }
        function limbXY(i, j) {
            function xyz(idx) {
                var X = VX[idx], Y = VY[idx], Z = VZ[idx];
                var x1 = X * cl - Z * sl, zz = X * sl + Z * cl, y2 = Y * cp - zz * sp, z = Y * sp + zz * cp;
                return [cx + R * x1, cy - R * y2, z];
            }
            var a = xyz(i), b = xyz(j), t = (0.025 - a[2]) / ((b[2] - a[2]) || 1e-6);
            if (t < 0)
                t = 0;
            else if (t > 1)
                t = 1;
            return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        }
        function fillRings(e) {
            for (var r = e.r0; r < e.r1; r++) {
                if (rSkip[r] || !RVg[r])
                    continue;
                var s = rStart[r], n = rLen[r];
                if (n < 3)
                    continue;
                var started = false;
                for (var i = 0; i < n; i++) {
                    var j = s + i, jn = s + ((i + 1) % n), a = ZV[j], b = ZV[jn], p;
                    if (!a && !b)
                        continue;
                    if (!started) {
                        if (a)
                            ctx.moveTo(SX[j], SY[j]);
                        else {
                            p = limbXY(j, jn);
                            ctx.moveTo(p[0], p[1]);
                        }
                        started = true;
                    }
                    else if (a)
                        ctx.lineTo(SX[j], SY[j]);
                    else {
                        p = limbXY(j, jn);
                        ctx.lineTo(p[0], p[1]);
                    }
                    if (a && b)
                        ctx.lineTo(SX[jn], SY[jn]);
                    else if (a && !b) {
                        p = limbXY(j, jn);
                        ctx.lineTo(p[0], p[1]);
                    }
                }
                if (started)
                    ctx.closePath();
            }
        }
        function fillGeo(iso) {
            var rings = countryRings(iso), r, i, n, lo, la, X, Y, Z, x1, zz, y2, zc, pts, a, b, p, started;
            if (!rings.length)
                return false;
            function proj(pt) {
                lo = pt[0] * PI / 180;
                la = pt[1] * PI / 180;
                X = Math.cos(la) * Math.sin(lo);
                Y = Math.sin(la);
                Z = Math.cos(la) * Math.cos(lo);
                x1 = X * cl - Z * sl;
                zz = X * sl + Z * cl;
                y2 = Y * cp - zz * sp;
                zc = Y * sp + zz * cp;
                return { x: cx + R * x1, y: cy - R * y2, z: zc };
            }
            function mid(u, v) {
                var t = (0.025 - u.z) / ((v.z - u.z) || 1e-6);
                if (t < 0)
                    t = 0;
                else if (t > 1)
                    t = 1;
                return { x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t };
            }
            ctx.beginPath();
            for (r = 0; r < rings.length; r++) {
                n = rings[r].length;
                if (n < 3)
                    continue;
                pts = [];
                for (i = 0; i < n; i++)
                    pts.push(proj(rings[r][i]));
                started = false;
                for (i = 0; i < n; i++) {
                    a = pts[i];
                    b = pts[(i + 1) % n];
                    if (a.z <= 0.025 && b.z <= 0.025)
                        continue;
                    if (!started) {
                        p = a.z > 0.025 ? a : mid(a, b);
                        ctx.moveTo(p.x, p.y);
                        started = true;
                    }
                    else if (a.z > 0.025)
                        ctx.lineTo(a.x, a.y);
                    else {
                        p = mid(a, b);
                        ctx.lineTo(p.x, p.y);
                    }
                    if (a.z > 0.025 && b.z > 0.025)
                        ctx.lineTo(b.x, b.y);
                    else if (a.z > 0.025 && b.z <= 0.025) {
                        p = mid(a, b);
                        ctx.lineTo(p.x, p.y);
                    }
                }
                if (started)
                    ctx.closePath();
            }
            return true;
        }
        function countryScreen(iso) {
            var rings = countryRings(iso), ring, i, lo, la, X, Y, Z, x1, zz, y2, zc, sx, sy;
            var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9, sx0 = 0, sy0 = 0, nFront = 0;
            if (!rings.length)
                return null;
            ring = rings[0];
            for (i = 0; i < ring.length; i++) {
                lo = ring[i][0] * PI / 180;
                la = ring[i][1] * PI / 180;
                X = Math.cos(la) * Math.sin(lo);
                Y = Math.sin(la);
                Z = Math.cos(la) * Math.cos(lo);
                x1 = X * cl - Z * sl;
                zz = X * sl + Z * cl;
                y2 = Y * cp - zz * sp;
                zc = Y * sp + zz * cp;
                if (zc <= 0.02)
                    continue;
                sx = cx + R * x1;
                sy = cy - R * y2;
                nFront++;
                if (sx < minx)
                    minx = sx;
                if (sx > maxx)
                    maxx = sx;
                if (sy < miny)
                    miny = sy;
                if (sy > maxy)
                    maxy = sy;
                sx0 += sx;
                sy0 += sy;
            }
            if (!nFront)
                return null;
            return { x: sx0 / nFront, y: sy0 / nFront, small: (maxx - minx) < 14 && (maxy - miny) < 14 };
        }
        function paintGlobeOverlays() {
            var ids = Object.keys(washIso), k;
            for (k in markC)
                if (ids.indexOf(k) < 0)
                    ids.push(k);
            ids.forEach(function (iso) {
                if (!overlayWanted(iso))
                    return;
                if (!fillGeo(iso))
                    return;
                ctx.fillStyle = fillCountry(true);
                ctx.fill("nonzero");
                var dot = countryScreen(iso);
                if (dot && dot.small) {
                    ctx.beginPath();
                    ctx.arc(dot.x, dot.y, 6.5, 0, 2 * PI);
                    ctx.fillStyle = fillDot();
                    ctx.fill();
                    ctx.strokeStyle = "rgba(255,255,255,.96)";
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }
            });
        }
        // Keep GPU and 2D layers separate. No per-frame WebGL readback.
        const sky = document.createElement("canvas");
        sky.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
        box.insertBefore(sky, glcv);
        function backdrop() {
            if (sky.width === cv.width && sky.height === cv.height)
                return;
            sky.width = cv.width;
            sky.height = cv.height;
            const c = sky.getContext("2d");
            c.scale(dpr, dpr);
            const bg = c.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(cx, cy));
            bg.addColorStop(0, "#204e75");
            bg.addColorStop(.58, "#102d50");
            bg.addColorStop(1, "#07152c");
            c.fillStyle = bg;
            c.fillRect(0, 0, cw, ch);
            let seed = 127;
            const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
            for (let i = 0; i < cw * ch / 2800; i++) {
                c.fillStyle = "rgba(210,238,255," + (.15 + random() * .55) + ")";
                c.beginPath();
                c.arc(random() * cw, random() * ch, .28 + random() ** 3 * .85, 0, 2 * PI);
                c.fill();
            }
        }
        function draw(q, fast) {
            if (mode !== "globe")
                return;
            const pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
            if (cv.width !== pw || cv.height !== ph) {
                cv.width = pw;
                cv.height = ph;
            }
            setCam();
            startGlobe();
            prepareSurface();
            backdrop();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, cw, ch);
            const gpu = bootGL();
            glcv.style.visibility = gpu ? "visible" : "hidden";
            glcv.style.opacity = gpu ? "1" : "0";
            if (gpu)
                paintSphere();
            else {
                initTex();
                relief(fast ? Math.min(.65, 560 / Math.max(cw, ch)) : (q || hq()), !!fast);
                ctx.drawImage(rbuf, 0, 0, cw, ch);
            }
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, R, 0, 2 * PI);
            ctx.clip();
            [[hoverEnt, "rgba(255,255,255,.36)"], [selEnt, "rgba(255,206,117,.58)"]].forEach(function (h) {
                if (h[0] < 0)
                    return;
                var e = ents[h[0]], hi, host, hosts = hostEntities(e);
                for (hi = 0; hi < hosts.length; hi++) {
                    host = hosts[hi];
                    if (e.L !== "W" && host === e)
                        continue;
                    if (host.name === "Украина" && fillGeo("UA")) {
                        ctx.fillStyle = e.L === "W" ? h[1] : "rgba(125,198,255,.48)";
                        ctx.fill("evenodd");
                        continue;
                    }
                    projectFull(host);
                    ctx.beginPath();
                    fillRings(host);
                    ctx.fillStyle = e.L === "W" ? h[1] : "rgba(125,198,255,.48)";
                    ctx.fill("evenodd");
                }
                if (e.L === "W")
                    return;
                if (e.name === "Украина" && fillGeo("UA")) {
                    ctx.fillStyle = h[1];
                    ctx.fill("evenodd");
                    return;
                }
                projectFull(e);
                ctx.beginPath();
                fillRings(e);
                ctx.fillStyle = h[1];
                ctx.fill("evenodd");
            });
            paintGlobeOverlays();
            (function strokeNets() {
                var layers = views.flat.netLayers();
                if (!layers)
                    return;
                layers.forEach(function (L) {
                    if (!views.flat.netOn(L.key))
                        return;
                    var need = (L.key === "rv" ? [0.8, 1.8, 2.8, 4.3] : [1.05, 1.7, 2.6, 3.8])[L.rank || 0] || 4;
                    if (zoom < need)
                        return;
                    views.flat.ensure(L);
                    if (!L.gx)
                        return;
                    // Project cached unit vectors, skipping polylines outside the view cone.
                    if (!L.xyz) {
                        L.xyz = new Float32Array(L.gx.length * 3);
                        L.balls = new Float32Array(L.n * 4);
                        for (let i = 0; i < L.n; i++) {
                            const start = L.ps[i] * 3, end = start + L.pl[i] * 3;
                            let radius2 = 0;
                            for (let j = start; j < end; j += 3) {
                                const lat = L.gy[j / 3] * PI / 180, lon = L.gx[j / 3] * PI / 180;
                                L.xyz[j] = Math.cos(lat) * Math.sin(lon);
                                L.xyz[j + 1] = Math.sin(lat);
                                L.xyz[j + 2] = Math.cos(lat) * Math.cos(lon);
                                radius2 = Math.max(radius2, (L.xyz[j] - L.xyz[start]) ** 2 +
                                    (L.xyz[j + 1] - L.xyz[start + 1]) ** 2 + (L.xyz[j + 2] - L.xyz[start + 2]) ** 2);
                            }
                            L.balls.set([L.xyz[start], L.xyz[start + 1], L.xyz[start + 2], Math.sqrt(radius2)], 4 * i);
                        }
                    }
                    ctx.beginPath();
                    ctx.lineCap = "round";
                    ctx.lineJoin = "round";
                    for (var i = 0; i < L.n; i++) {
                        const k = i * 4, bx = L.balls[k], by = L.balls[k + 1], bz = L.balls[k + 2], radius = L.balls[k + 3], depth = bx * sl + bz * cl;
                        if (by * sp + depth * cp < -radius || Math.abs(bx * cl - bz * sl) > cx / R + radius + .004 ||
                            Math.abs(by * cp - depth * sp) > cy / R + radius + .004)
                            continue;
                        var s = L.ps[i], m = L.pl[i], prev = null, j, X, Y, Z, x1, zz, y2, zc, cur, t;
                        for (j = 0; j < m; j++) {
                            const v = (s + j) * 3;
                            X = L.xyz[v];
                            Y = L.xyz[v + 1];
                            Z = L.xyz[v + 2];
                            x1 = X * cl - Z * sl;
                            zz = X * sl + Z * cl;
                            y2 = Y * cp - zz * sp;
                            zc = Y * sp + zz * cp;
                            cur = { x: cx + R * x1, y: cy - R * y2, z: zc };
                            if (!prev) {
                                prev = cur;
                                if (cur.z > 0.03)
                                    ctx.moveTo(cur.x, cur.y);
                                continue;
                            }
                            if (prev.z > 0.03 && cur.z > 0.03) {
                                ctx.lineTo(cur.x, cur.y);
                            }
                            else if (prev.z > 0.03 || cur.z > 0.03) {
                                t = (0.03 - prev.z) / ((cur.z - prev.z) || 1e-6);
                                if (t < 0)
                                    t = 0;
                                else if (t > 1)
                                    t = 1;
                                var px = prev.x + (cur.x - prev.x) * t, py = prev.y + (cur.y - prev.y) * t;
                                if (prev.z > 0.03)
                                    ctx.lineTo(px, py);
                                else {
                                    ctx.moveTo(px, py);
                                    if (cur.z > 0.03)
                                        ctx.lineTo(cur.x, cur.y);
                                }
                            }
                            prev = cur;
                        }
                    }
                    ctx.strokeStyle = L.style.c;
                    ctx.globalAlpha = L.style.a * 0.9;
                    ctx.lineWidth = (L.style.w || 0.8) + Math.min(zoom * 0.08, 0.55);
                    ctx.setLineDash([]);
                    ctx.stroke();
                    ctx.globalAlpha = 1;
                });
            })();
            var sh = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.15, cx, cy, R);
            sh.addColorStop(0, "rgba(255,255,255,.06)");
            sh.addColorStop(0.65, "rgba(0,0,0,0)");
            sh.addColorStop(1, "rgba(10,55,106,.22)");
            ctx.fillStyle = sh;
            ctx.beginPath();
            ctx.arc(cx, cy, R, 0, 2 * PI);
            ctx.fill();
            ctx.restore();
            const haze = ctx.createRadialGradient(cx, cy, R * .91, cx, cy, R * 1.12);
            haze.addColorStop(0, "rgba(127,203,255,0)");
            haze.addColorStop(.4, "rgba(157,222,255,.33)");
            haze.addColorStop(.43, "rgba(207,244,255,.8)");
            haze.addColorStop(.49, "rgba(72,174,255,.4)");
            haze.addColorStop(1, "rgba(57,158,255,0)");
            ctx.fillStyle = haze;
            ctx.fillRect(0, 0, cw, ch);
            if (!fast) {
                if (gBase.width !== cv.width || gBase.height !== cv.height) {
                    gBase.width = cv.width;
                    gBase.height = cv.height;
                }
                gbx.setTransform(1, 0, 0, 1, 0, 0);
                gbx.clearRect(0, 0, pw, ph);
                gbx.drawImage(cv, 0, 0);
                gBaseOk = true;
            }
            if (hooks.paint) {
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                hooks.paint(ctx, !!moving);
            }
        }
        function paintRoutes() {
            if (mode !== "globe")
                return;
            if (moving || spinning) {
                schedule();
                return;
            }
            if (!gBaseOk || gBase.width !== cv.width || gBase.height !== cv.height) {
                draw(hq(), false);
                return;
            }
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, cv.width, cv.height);
            ctx.drawImage(gBase, 0, 0);
            if (hooks.paint) {
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                hooks.paint(ctx, !!moving);
            }
        }
        function paintColors() {
            if (mode !== "globe")
                return;
            draw(hq(), false);
        }
        function redraw() { if (mode === "globe")
            draw(hq(), false); }
        function schedule() { if (raf)
            return; raf = requestAnimationFrame(function () { raf = 0; if (mode !== "globe")
            return; var drag = moving || spinning; draw(drag ? 0.28 : hq(), drag); if (spinning) {
            lon0 += 0.25;
            schedule();
        } }); }
        function settle() { clearTimeout(idle); idle = setTimeout(function () { moving = 0; if (!spinning)
            redraw(); if (mode === "globe" && hooks.afterView)
            hooks.afterView(); }, 140); }
        function pick(px, py) {
            setCam();
            var nx = (px - cx) / R, ny = (cy - py) / R, r2 = nx * nx + ny * ny;
            if (r2 >= 1)
                return -1;
            var nz = Math.sqrt(1 - r2), Y = ny * cp + nz * sp, z1 = -ny * sp + nz * cp, X = nx * cl + z1 * sl, Z = -nx * sl + z1 * cl;
            return pickLL(Math.atan2(X, Z) / D2R, Math.asin(Y) / D2R);
        }
        function local(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
        function stopSpin() { spinning = false; }
        function llFromPx(px, py) {
            setCam();
            var nx = (px - cx) / R, ny = (cy - py) / R, r2 = nx * nx + ny * ny;
            if (r2 >= 1)
                return null;
            var nz = Math.sqrt(1 - r2), Y = ny * cp + nz * sp, z1 = -ny * sp + nz * cp, X = nx * cl + z1 * sl, Z = -nx * sl + z1 * cl;
            return { lat: Math.asin(Math.max(-1, Math.min(1, Y))) * 180 / PI, lng: Math.atan2(X, Z) * 180 / PI };
        }
        function zoomAtPointer(p, factor) {
            const anchor = llFromPx(p.x, p.y);
            const next = Math.max(1, Math.min(6, zoom * factor));
            if (next === zoom)
                return;
            zoom = next;
            if (!anchor)
                return;
            setCam();
            const x = (p.x - cx) / R, y = (cy - p.y) / R, z2 = 1 - x * x - y * y;
            if (z2 < .001)
                return;
            const lat = anchor.lat * PI / 180;
            if (Math.abs(x) >= Math.cos(lat))
                return;
            const delta = Math.asin(x / Math.cos(lat));
            const tilt = Math.atan2(Math.sin(lat), Math.cos(lat) * Math.cos(delta)) - Math.atan2(y, Math.sqrt(z2));
            const lon = wrapLon(anchor.lng - delta * 180 / PI);
            if (Math.abs(wrapLon(lon - lon0)) > 40)
                return;
            lon0 = lon;
            lat0 = Math.max(-85, Math.min(85, tilt * 180 / PI));
        }
        var ptrs = {}, last = null, moved = 0, pinch = 0;
        cv.addEventListener("pointerdown", function (e) { stopFly(); hoverEnt = -1; ptrs[e.pointerId] = e; moved = 0; cv.setPointerCapture(e.pointerId); last = { x: e.clientX, y: e.clientY }; var ids = Object.keys(ptrs); if (ids.length === 2)
            pinch = pinchDist(ptrs[ids[0]], ptrs[ids[1]]); });
        cv.addEventListener("pointermove", function (e) {
            if (!ptrs[e.pointerId]) {
                hover(e);
                return;
            }
            ptrs[e.pointerId] = e;
            var ids = Object.keys(ptrs);
            stopSpin();
            if (ids.length === 2) {
                var d = pinchDist(ptrs[ids[0]], ptrs[ids[1]]);
                if (pinch) {
                    const a = local(ptrs[ids[0]]), b = local(ptrs[ids[1]]);
                    zoomAtPointer({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d / pinch);
                }
                pinch = d;
                moved = 99;
                moving = 1;
                schedule();
                settle();
                return;
            }
            var dx = e.clientX - last.x, dy = e.clientY - last.y;
            moved += Math.abs(dx) + Math.abs(dy);
            if (moved > 4) {
                cv.classList.add("drag");
                tip.style.opacity = 0;
            }
            var kq = 57.3 / R;
            lon0 = wrapLon(lon0 - dx * kq / Math.max(.45, cp));
            lat0 = Math.max(-85, Math.min(85, lat0 + dy * kq));
            last = { x: e.clientX, y: e.clientY };
            moving = 1;
            schedule();
            settle();
            if (hooks.move)
                hooks.move();
        });
        function end(e) { delete ptrs[e.pointerId]; pinch = 0; cv.classList.remove("drag"); var ids = Object.keys(ptrs); if (ids.length === 1)
            last = { x: ptrs[ids[0]].clientX, y: ptrs[ids[0]].clientY }; if (!ids.length) {
            moving = 0;
            redraw();
        } }
        var gLastTap = 0, gLastPt = null, gTapTimer = 0;
        cv.addEventListener("pointerup", function (e) {
            var click = moved <= 4, p = local(e);
            end(e);
            if (click) {
                var now = Date.now();
                var near = gLastPt && Math.abs(p.x - gLastPt.x) < 32 && Math.abs(p.y - gLastPt.y) < 32;
                if (near && now - gLastTap < 320) {
                    clearTimeout(gTapTimer);
                    gLastTap = 0;
                    gLastPt = null;
                    zoomAtPointer(p, 1.7);
                    moving = 1;
                    schedule();
                    settle();
                    return;
                }
                gLastTap = now;
                gLastPt = p;
                clearTimeout(gTapTimer);
                gTapTimer = setTimeout(function () {
                    var q = llFromPx(p.x, p.y);
                    if (q && hooks.click)
                        hooks.click({ lat: q.lat, lng: q.lng, x: p.x, y: p.y });
                    redraw();
                }, 280);
            }
            if (hooks.afterView)
                hooks.afterView();
        });
        cv.addEventListener("pointercancel", end);
        cv.addEventListener("pointerleave", function () { tip.style.opacity = 0; if (hoverEnt >= 0) {
            hoverEnt = -1;
            redraw();
        } });
        cv.addEventListener("wheel", function (e) { e.preventDefault(); stopFly(); hoverEnt = -1; zoomAtPointer(local(e), Math.exp(-e.deltaY * 0.0015)); moving = 1; schedule(); settle(); }, { passive: false });
        function hover(e) {
            if (e.pointerType === "touch")
                return;
            var p = local(e), i = pick(p.x, p.y);
            if (i !== hoverEnt) {
                hoverEnt = i;
                schedule();
            }
            showTip(tip, box, e, i);
        }
        var fly = 0;
        function flyTo(lo, la, z) {
            cancelAnimationFrame(fly);
            stopSpin();
            var a = { lon: lon0, lat: lat0, z: zoom }, t0 = performance.now(), dl = wrapLon(lo - a.lon);
            (function step(now) {
                var t = Math.min(1, (now - t0) / 700), e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
                lon0 = a.lon + dl * e;
                lat0 = a.lat + (la - a.lat) * e;
                zoom = a.z + (z - a.z) * e;
                draw(t < 1 ? 0.4 : hq(), t < 1);
                if (t < 1)
                    fly = requestAnimationFrame(step);
                else {
                    fly = 0;
                    lon0 = wrapLon(lon0);
                    hooks.afterView?.();
                }
            })(t0);
        }
        function stopFly() { cancelAnimationFrame(fly); fly = 0; }
        return {
            resize: resize, draw: redraw, drawNow: function () { draw(hq(), false); }, paintRoutes: paintRoutes, paintColors: paintColors, flyTo: flyTo, stopFly: stopFly,
            zoomBy: function (f) { stopFly(); zoom = Math.max(1, Math.min(6, zoom * f)); redraw(); if (hooks.afterView)
                hooks.afterView(); },
            projectLL: function (lat, lng) {
                setCam();
                var lo = lng * PI / 180, la = lat * PI / 180, X = Math.cos(la) * Math.sin(lo), Y = Math.sin(la), Z = Math.cos(la) * Math.cos(lo);
                var x1 = X * cl - Z * sl, zz = X * sl + Z * cl, y2 = Y * cp - zz * sp, z = Y * sp + zz * cp;
                if (z <= 0.02)
                    return null;
                return { x: cx + R * x1, y: cy - R * y2 };
            },
            getSize: function () { return { x: cw, y: ch }; },
            getCenter: function () { return { lon: lon0, lat: lat0, z: zoom }; },
            unproject: llFromPx,
            pose: function () { return { lon: lon0, lat: lat0, z: zoom }; },
            poseSet: function (p) { stopFly(); lon0 = p.lon; lat0 = p.lat; zoom = p.z; redraw(); },
            setCenter: function (lon, lat, z) { stopFly(); lon0 = wrapLon(lon); lat0 = Math.max(-85, Math.min(85, lat)); zoom = Math.max(1, Math.min(6, z || 1)); },
            glance: function (lon, lat) { stopFly(); lon0 = wrapLon(lon); lat0 = Math.max(-70, Math.min(70, lat)); moving = 1; schedule(); settle(); }
        };
    })();
    // ===================== переключение режимов =====================
    function flatSpan(k) { return (2 * XMAX * 180 / PI) / Math.max(0.05, k); }
    function globeSpan(z) { var s = Math.min(1, 1 / (0.9 * Math.max(0.2, z))); return 2 * Math.asin(s) * 180 / PI; }
    function globeZoomForSpan(deg) {
        var half = Math.min(89.5, Math.max(1, deg) / 2) * PI / 180, s = Math.sin(half);
        if (s < 0.08)
            return 6;
        return Math.max(1, Math.min(6, 1 / (0.9 * s)));
    }
    function flatKForSpan(deg) { return (2 * XMAX * 180 / PI) / Math.max(8, deg); }
    var camHold = { flat: null, globe: null };
    var modeFade = 0;
    function readFlatCam() {
        var c = views.flat.getCenter();
        return { lon: c.lon, lat: c.lat, k: views.flat.getK(), span: visibleFlatSpan() };
    }
    function visibleFlatSpan() {
        var flat = views.flat, s, c, p, up, dn, dy, dlat;
        if (!flat || !flat.getSize || !flat.unproject || !flat.getCenter || !flat.projectLL)
            return null;
        s = flat.getSize();
        if (!s || s.y < 40)
            return null;
        c = flat.getCenter();
        p = flat.projectLL(c.lat, c.lon);
        if (!p)
            return null;
        dy = Math.max(24, Math.min(80, s.y / 6));
        up = flat.unproject(p.x, p.y - dy);
        dn = flat.unproject(p.x, p.y + dy);
        if (!up || !dn)
            return null;
        dlat = Math.abs(up.lat - dn.lat);
        if (!(dlat > 0))
            return null;
        return dlat / (2 * dy) * s.y;
    }
    function visibleFlatWidth() {
        var flat = views.flat, s, c, p, left, right, dx, dlon;
        if (!flat || !flat.getSize || !flat.unproject || !flat.getCenter || !flat.projectLL)
            return null;
        s = flat.getSize();
        if (!s || s.x < 40)
            return null;
        c = flat.getCenter();
        p = flat.projectLL(c.lat, c.lon);
        if (!p)
            return null;
        dx = Math.max(24, Math.min(80, s.x / 6));
        left = flat.unproject(p.x - dx, p.y);
        right = flat.unproject(p.x + dx, p.y);
        if (!left || !right)
            return null;
        dlon = Math.abs(right.lng - left.lng);
        if (dlon > 180)
            dlon = 360 - dlon;
        return dlon > 0 ? dlon / (2 * dx) * s.x : null;
    }
    function zoomAlong(spanDeg, pixels, minSide) {
        var half = Math.min(89, Math.max(0.5, spanDeg) / 2) * PI / 180;
        var s = Math.sin(half);
        if (!(s > 0.02) || !(pixels > 0) || !(minSide > 0))
            return 1;
        return Math.max(1, Math.min(6, pixels / (minSide * 0.9 * s)));
    }
    function focusCam(m, from) {
        var to = views[m];
        if (!to || !from || from === m)
            return;
        if (views.globe && views.globe.stopFly)
            views.globe.stopFly();
        if (m === "globe") {
            var src = readFlatCam();
            var span = src.span || flatSpan(src.k) * 0.45;
            var wide = visibleFlatWidth();
            var gs = views.globe.getSize ? views.globe.getSize() : { x: 800, y: 600 };
            var minSide = Math.max(40, Math.min(gs.x || 800, gs.y || 600));
            var zH = globeZoomForSpan(span);
            var zW = wide ? zoomAlong(wide, gs.x || minSide, minSide) : zH;
            to.setCenter(src.lon, src.lat, span >= 65 ? 1 : Math.min(zH, zW));
        }
        else {
            var g = readGlobeCam();
            var want = globeSpan(g.z);
            var have = visibleFlatSpan();
            var k = views.flat.getK();
            if (have && want)
                k = Math.max(views.flat.kMin(), Math.min(170, k * have / want));
            else
                k = flatKForSpan(want);
            to.setCenter(g.lon, g.lat, k);
        }
    }
    function readGlobeCam() { var c = views.globe.getCenter(); return { lon: c.lon, lat: c.lat, z: c.z }; }
    function paintMode(m) {
        var flat = $("flatBox"), globe = $("globeBox");
        if (flat) {
            flat.style.visibility = m === "flat" ? "visible" : "hidden";
            flat.style.opacity = m === "flat" ? "1" : "0";
            flat.style.pointerEvents = m === "flat" ? "auto" : "none";
        }
        if (globe) {
            globe.style.visibility = m === "globe" ? "visible" : "hidden";
            globe.style.opacity = m === "globe" ? "1" : "0";
            globe.style.pointerEvents = m === "globe" ? "auto" : "none";
        }
    }
    function setMode(m) {
        if (m !== "flat" && m !== "globe")
            m = "flat";
        var changed = m !== mode;
        if (changed)
            camHold[mode] = mode === "flat" ? readFlatCam() : readGlobeCam();
        var from = mode;
        mode = m;
        hoverEnt = -1;
        paintMode(m);
        if (changed) {
            var next = views[m];
            if (next && next.resize)
                next.resize();
            focusCam(m, from);
            if (next && next.drawNow)
                next.drawNow();
        }
        root.style.background = m === "globe" ? "#16324a" : "#66abcf";
        var labels = $("atlas-html");
        var token = ++modeFade;
        if (changed && labels) {
            labels.style.transition = "none";
            labels.style.opacity = "0";
            void labels.offsetWidth;
            labels.style.transition = "";
        }
        requestAnimationFrame(function () {
            if (token !== modeFade)
                return;
            var to = views[m];
            to.resize();
            if (changed && m === "globe")
                hooks.afterView?.();
            if (to.drawNow)
                to.drawNow();
            else
                to.draw();
            requestAnimationFrame(function () {
                if (token !== modeFade)
                    return;
                paintMode(m);
                if (!changed || !labels)
                    return;
                var wait = (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) ? 0 : 480;
                setTimeout(function () {
                    if (token !== modeFade || mode !== m)
                        return;
                    labels.style.opacity = "1";
                }, wait);
            });
        });
    }
    function tagOne(e) {
        if (e._tag || typeof countryAt !== "function")
            return;
        var iso = null, rid = null, lat = null, lng = null, r = e.r0;
        if (rCy[r] != null) {
            lat = Math.asin(Math.max(-1, Math.min(1, rCy[r]))) * 180 / PI;
            lng = Math.atan2(rCx[r], rCz[r]) * 180 / PI;
        }
        function probe(la, ln) {
            var id = countryAt(la, ln);
            if (!id)
                return;
            iso = id;
            if (typeof regionIn === "function")
                rid = regionIn(id, la, ln);
        }
        if (lat != null)
            probe(lat, lng);
        if (!iso) {
            var s0 = rStart[e.r0], n = rLen[e.r0], step = Math.max(1, Math.floor(n / 6)), t;
            for (t = 0; t < n && !iso; t += step)
                probe(LY[s0 + t] / 100, LX[s0 + t] / 100);
        }
        if (iso && !e.iso)
            e.iso = iso;
        if (rid)
            e.rid = rid;
        if (e.iso)
            e._tag = 1;
    }
    function regionMarked(e) {
        if (!e)
            return false;
        var iso = e.iso || (e.L === "R" ? "RU" : (e.L === "C" ? "CN" : ""));
        return regionMatches(markR, { name: e.name, rid: e.rid, iso: iso, layer: e.L });
    }
    function regionSkipped(e) {
        if (!e)
            return false;
        var iso = e.iso || (e.L === "R" ? "RU" : (e.L === "C" ? "CN" : ""));
        return regionMatches(skipR, { name: e.name, rid: e.rid, iso: iso, layer: e.L });
    }
    function isoOfName(name) {
        var n = String(name || "").toLowerCase().replace(/ё/g, "е");
        if (!n)
            return "";
        return nameIso[n] || "";
    }
    function nameClose(a, b) {
        if (a === b)
            return true;
        if (!a || !b || a.length < 5 || b.length < 5)
            return false;
        var short = a.length <= b.length ? a : b, long = a.length <= b.length ? b : a;
        if (long.length - short.length > 8)
            return false;
        var at = long.indexOf(short);
        if (at < 0)
            return false;
        var before = at === 0 || /[\s\-(«]/.test(long.charAt(at - 1));
        var afterCh = long.charAt(at + short.length);
        var after = !afterCh || /[\s\-),»]/.test(afterCh);
        if (before && after)
            return true;
        return at === 0 && long.length - short.length <= 3;
    }
    function litCountry(e) {
        if (!e)
            return false;
        var iso = e.iso || isoOfName(e.name);
        if (iso && !e.iso)
            e.iso = iso;
        return !!(iso && washIso[iso]);
    }
    function overlayWanted(iso) {
        if (!iso || iso === "RU" || iso === "CN")
            return false;
        if (!washIso[iso] && !markC[iso])
            return false;
        var list = byLayer.W || [], i, e, span = -1;
        for (i = 0; i < list.length; i++) {
            e = ents[list[i]];
            if ((e.iso || isoOfName(e.name)) !== iso)
                continue;
            span = Math.max(e.bb[2] - e.bb[0], e.bb[3] - e.bb[1]);
            break;
        }
        return span < 0 || span < 320;
    }
    var isoEpoch = 0, isoDone = -1;
    function stampIso() {
        if (isoDone === isoEpoch)
            return 0;
        isoDone = isoEpoch;
        var list = countryList;
        var by = {
            "россия": "RU", "российская федерация": "RU", "украина": "UA",
            "китай": "CN", "китайская народная республика": "CN",
            "соединенные штаты": "US", "соединенные штаты америки": "US", "сша": "US",
            "великобритания": "GB", "соединенное королевство": "GB",
            "беларусь": "BY", "белоруссия": "BY", "казахстан": "KZ", "турция": "TR", "таиланд": "TH",
            "франция": "FR", "германия": "DE", "италия": "IT", "испания": "ES",
            "польша": "PL", "япония": "JP", "индия": "IN", "вьетнам": "VN",
            "египет": "EG", "литва": "LT", "латвия": "LV", "эстония": "EE",
            "армения": "AM", "грузия": "GE", "молдова": "MD", "болгария": "BG",
            "финляндия": "FI", "швеция": "SE", "норвегия": "NO", "дания": "DK",
            "словения": "SI", "оаэ": "AE", "объединенные арабские эмираты": "AE",
            "индонезия": "ID", "малайзия": "MY", "иран": "IR", "бразилия": "BR",
            "канада": "CA", "австралия": "AU", "аргентина": "AR", "мексика": "MX"
        }, i, n, added = 0, k;
        if (list && list.length) {
            for (i = 0; i < list.length; i++) {
                n = String(list[i].n || "").toLowerCase().replace(/ё/g, "е");
                if (n && list[i].i)
                    by[n] = list[i].i;
            }
        }
        ents.forEach(function (e) {
            var label = String((e.L === "W" ? e.name : (e.sub || e.name)) || "").toLowerCase().replace(/ё/g, "е");
            var iso = by[label] || "";
            if (!iso && e.L === "W" && label) {
                for (k in by)
                    if (nameClose(label, k)) {
                        iso = by[k];
                        break;
                    }
            }
            if (e.L === "R" || label === "россия")
                iso = "RU";
            if (e.L === "C" || label.indexOf("китай") === 0)
                iso = "CN";
            if (iso && e.iso !== iso) {
                e.iso = iso;
                added++;
            }
        });
        nameIso = by;
        return added;
    }
    function rebuildWash() {
        washIso = {};
        Object.keys(markC).forEach(function (id) { washIso[id] = 1; });
        ["R", "C", "G"].forEach(function (L) {
            (byLayer[L] || []).forEach(function (i) {
                var r = ents[i];
                if (!regionMarked(r))
                    return;
                if (r.iso && (r.L === "R" || r.L === "C"))
                    washIso[r.iso] = 1;
                if (r.L === "R" || r.sub === "Россия")
                    washIso.RU = 1;
                if (r.L === "C" || r.sub === "Китай")
                    washIso.CN = 1;
            });
        });
    }
    function refreshMarks() {
        if (views.flat.paintColors)
            views.flat.paintColors();
        else
            views.flat.draw();
        if (mode === "globe") {
            if (views.globe.paintColors)
                views.globe.paintColors();
            else
                views.globe.draw();
        }
    }
    var visitSig = "";
    function setVisited(countries, regions, tone, skipped) {
        visitTone = tone === "future" ? "future" : "past";
        var painted = countriesToPaint(countries || [], regions || []);
        var skipList = skipped || [];
        var sig = visitTone + "|" + painted.join("\n") + "|" + (regions || []).join("\n") + "|-" + skipList.join("\n");
        if (sig === visitSig) {
            if (stampIso()) {
                rebuildWash();
                markRev++;
                refreshMarks();
            }
            return;
        }
        visitSig = sig;
        markC = {};
        markR = {};
        skipR = {};
        markRev++;
        (painted || []).forEach(function (id) {
            if (!id)
                return;
            markC[id] = 1;
            markC[String(id).toUpperCase()] = 1;
        });
        (regions || []).forEach(function (id) {
            if (!id)
                return;
            markR[id] = 1;
        });
        skipList.forEach(function (id) { if (id)
            skipR[id] = 1; });
        stampIso();
        rebuildWash();
        refreshMarks();
    }
    function buildFacade() {
        var pane = document.getElementById("atlas-html");
        var facade = { _isAtlas: true, _groups: [], _extras: [], _on: {}, _airports: null };
        facade._atlasApi = { setMode: setMode, setVisited: setVisited, redraw: function () { views[mode].draw(); } };
        function emit(name, ev) { (facade._on[name] || []).forEach(function (fn) { try {
            fn(ev || {});
        }
        catch (err) {
            console.error(err);
        } }); }
        var pending = 0;
        function afterView() {
            if (pending)
                return;
            pending = 1;
            requestAnimationFrame(function () { pending = 0; emit("move"); emit("moveend"); emit("zoomend"); });
        }
        hooks.afterView = afterView;
        hooks.move = function () { emit("move"); };
        hooks.click = function (p) { emit("click", { latlng: { lat: p.lat, lng: p.lng }, containerPoint: { x: p.x, y: p.y } }); emit("moveend"); };
        function project(lat, lng) {
            if (lat == null || lng == null || isNaN(lat) || isNaN(lng))
                return null;
            return mode === "globe" ? views.globe.projectLL(lat, lng) : views.flat.projectLL(lat, lng);
        }
        function size() { return (mode === "globe" ? views.globe : views.flat).getSize(); }
        function zoomFromK(k) { return Math.log(k / views.flat.kMin()) / Math.LN2 + 2; }
        function kFromZoom(z) { return views.flat.kMin() * Math.pow(2, (z || 2) - 2); }
        facade.project = project;
        facade.getZoom = function () { return mode === "globe" ? 2 + views.globe.getCenter().z * 1.4 : zoomFromK(views.flat.getK()); };
        facade.getMinZoom = function () { return 2; };
        facade.getMaxZoom = function () { return 9; };
        facade.zoomIn = function () { if (mode === "globe")
            views.globe.zoomBy(1.45);
        else {
            var s = size();
            views.flat.zoomAt(s.x / 2, s.y / 2, 1.6);
        } };
        facade.zoomOut = function () { if (mode === "globe")
            views.globe.zoomBy(1 / 1.45);
        else {
            var s = size();
            views.flat.zoomAt(s.x / 2, s.y / 2, 1 / 1.6);
        } };
        facade.setZoom = function (z) { var c = this.getCenter(); this.setView([c.lat, c.lng], z); };
        facade.getSize = function () { var s = size(); return { x: s.x, y: s.y }; };
        facade.getCenter = function () { var c = (mode === "globe" ? views.globe : views.flat).getCenter(); return { lat: c.lat, lng: c.lon }; };
        facade.keepCamera = function (fn) {
            var v = views[mode];
            var p = v && v.pose ? v.pose() : null;
            fn();
            if (p && v && v.poseSet)
                v.poseSet(p);
        };
        facade.getContainer = function () { return root; };
        facade.getPane = function (name) { return facade._panes && facade._panes[name] || null; };
        facade.createPane = function (name) { facade._panes = facade._panes || {}; var d = document.createElement("div"); facade._panes[name] = d; return d; };
        facade.invalidateSize = function () { fitActive(); };
        facade.on = function (ev, fn) { (facade._on[ev] = facade._on[ev] || []).push(fn); return facade; };
        facade.latLngToContainerPoint = function (ll) {
            var lat = ll && ll.lat != null ? ll.lat : ll[0], lng = ll && ll.lng != null ? ll.lng : ll[1];
            var p = project(lat, lng);
            if (!p)
                return { x: 0, y: 0, hidden: true };
            return p;
        };
        facade.containerPointToLatLng = function (pt) {
            if (mode === "globe")
                return views.globe.unproject(pt.x, pt.y);
            return views.flat.unproject(pt.x, pt.y) || { lat: 0, lng: 0 };
        };
        function boundsOf() {
            var south = 90, north = -90, west = 180, east = -180, s = size(), pts, i, q, ok = 0;
            if (mode === "globe") {
                var c = views.globe.getCenter(), span = 90 / Math.max(1, c.z);
                south = c.lat - span;
                north = c.lat + span;
                const extent = Math.min(180, span * Math.max(1, s.x / s.y) / Math.max(.05, Math.cos(Math.min(90, Math.abs(c.lat) + span) * PI / 180)));
                west = c.lon - extent;
                east = c.lon + extent;
                if (west < -180 || east > 180) {
                    west = -180;
                    east = 180;
                }
            }
            else {
                pts = [[8, 8], [s.x - 8, 8], [8, s.y - 8], [s.x - 8, s.y - 8], [s.x / 2, s.y / 2]];
                for (i = 0; i < pts.length; i++) {
                    q = views.flat.unproject(pts[i][0], pts[i][1]);
                    if (!q)
                        continue;
                    ok++;
                    if (q.lat < south)
                        south = q.lat;
                    if (q.lat > north)
                        north = q.lat;
                    if (q.lng < west)
                        west = q.lng;
                    if (q.lng > east)
                        east = q.lng;
                }
                if (!ok) {
                    south = -50;
                    north = 70;
                    west = -160;
                    east = 180;
                }
            }
            return {
                getSouth: function () { return south; }, getNorth: function () { return north; },
                getWest: function () { return west; }, getEast: function () { return east; },
                contains: function (ll) {
                    var lat = Array.isArray(ll) ? +ll[0] : +ll.lat, lng = Array.isArray(ll) ? +ll[1] : +ll.lng;
                    if (mode === "globe")
                        return !!views.globe.projectLL(lat, lng);
                    return lat >= south && lat <= north && lng >= west && lng <= east;
                }
            };
        }
        facade.getBounds = boundsOf;
        facade.glance = function (lat, lng) { if (mode === "globe")
            views.globe.glance(lng, lat);
        else
            views.flat.glance(lng, lat); };
        facade.setView = function (ll, zoom) {
            var lat = Array.isArray(ll) ? +ll[0] : +ll.lat, lng = Array.isArray(ll) ? +ll[1] : +ll.lng;
            if (mode === "globe") {
                views.globe.setCenter(lng, lat, Math.max(1, Math.min(6, (zoom - 2) / 1.3 + 1)));
                views.globe.draw();
            }
            else
                views.flat.setCenter(lng, lat, kFromZoom(zoom));
            afterView();
        };
        facade.fitBounds = function (pts, opts) {
            opts = opts || {};
            var pad = opts.padding || [24, 24], padX = pad[0] || 20, padY = pad[1] == null ? padX : pad[1];
            var lls = [];
            function add(p) {
                if (!p)
                    return;
                if (Array.isArray(p) && p.length && (Array.isArray(p[0]) || (p[0] && typeof p[0] === "object" && p[0].lat != null && p.length > 2))) {
                    p.forEach(add);
                    return;
                }
                if (Array.isArray(p))
                    lls.push([+p[0], +p[1]]);
                else if (p.lat != null)
                    lls.push([+p.lat, +p.lng]);
            }
            add(pts);
            if (lls.length < 1)
                return;
            if (mode === "globe") {
                const { x, y } = size(), mobile = x < 768;
                const cam = globeFit(lls, x, y, opts.journey ? (mobile ? 62 : Math.min(212, x * .24)) : padX, opts.journey ? Math.min(mobile ? 286 : 215, y * .34) : padY, opts.maxZoom ? Math.min(6, (opts.maxZoom - 2) / 1.4) : 4);
                views.globe.flyTo(cam.lon, cam.lat, cam.z);
                afterView();
                return;
            }
            var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, s = views.flat.getSize();
            lls.forEach(function (ll) {
                var f = views.flat.flatOf(ll[0], ll[1]);
                if (!f)
                    return;
                if (f[0] < minX)
                    minX = f[0];
                if (f[1] < minY)
                    minY = f[1];
                if (f[0] > maxX)
                    maxX = f[0];
                if (f[1] > maxY)
                    maxY = f[1];
            });
            if (!(minX <= maxX))
                return;
            let left = padX, right = padX, top = padY, bottom = padY;
            if (opts.journey) {
                const mobile = s.x < 768;
                left = mobile ? 24 : Math.min(210, s.x * .26);
                right = mobile ? 54 : 75;
                top = Math.min(187, s.y * .28);
                bottom = Math.min(mobile ? 280 : 215, s.y * .34);
            }
            var vw = Math.max(48, s.x - left - right), vh = Math.max(48, s.y - top - bottom);
            var dw = Math.max(8, maxX - minX), dh = Math.max(8, maxY - minY);
            var nk = Math.min(vw / dw, vh / dh) * 4000 / s.x;
            var cap = kFromZoom(opts.maxZoom || 8);
            if (nk > cap)
                nk = cap;
            const scale = s.x * Math.max(views.flat.kMin(), nk) / 4000;
            views.flat.setCenterFromFlat((minX + maxX + (right - left) / scale) / 2, (minY + maxY + (bottom - top) / scale) / 2, nk);
            afterView();
        };
        facade.setAirports = function () { facade._airports = null; };
        facade.regionAt = function (lat, lng) {
            if (lat == null || lng == null || isNaN(lat) || isNaN(lng))
                return null;
            var i = pickLL(Math.round(lng * 100), Math.round(lat * 100));
            if (i < 0)
                return null;
            var e = ents[i];
            return { layer: e.L, name: e.name || "", sub: e.sub || "", iso: entityIso(e) || e.iso || null };
        };
        facade.collectRegions = function (skip) {
            skip = skip || {};
            var out = [], seen = {};
            ["R", "C", "G"].forEach(function (L) {
                (byLayer[L] || []).forEach(function (i) {
                    var e = ents[i], iso = entityIso(e);
                    if (!iso || !e.name || skip[iso])
                        return;
                    var id = iso + ":" + e.name;
                    if (seen[id])
                        return;
                    seen[id] = 1;
                    var rings = [], r, s, n, t, ring;
                    for (r = e.r0; r < e.r1; r++) {
                        s = rStart[r];
                        n = rLen[r];
                        ring = [];
                        for (t = 0; t < n; t++)
                            ring.push([LX[s + t] / 100, LY[s + t] / 100]);
                        if (ring.length > 2)
                            rings.push(ring);
                    }
                    if (!rings.length)
                        return;
                    out.push({
                        id: id, n: e.name, c: iso,
                        b: [e.bb[1] / 100, e.bb[0] / 100, e.bb[3] / 100, e.bb[2] / 100],
                        p: rings
                    });
                });
            });
            return out;
        };
        var netWait = {};
        var netWant = { rd: false, rl: false };
        function refreshMap() { views.flat.draw(); if (mode === "globe")
            views.globe.draw(); }
        facade.setNetwork = function (opts) {
            opts = opts || {};
            function one(key, on) {
                netWant[key] = !!on;
                function ready(data) {
                    if (data)
                        views.flat.addNet(key, data);
                    if (views.flat.warm)
                        views.flat.warm(key);
                    views.flat.setShow(key, !!netWant[key]);
                    if (window.__onRoads)
                        window.__onRoads(key);
                }
                var bag = key === "rd" ? window.ATLAS_ROADS : window.ATLAS_RAILS;
                if (bag) {
                    ready(bag);
                    return;
                }
                if (netWait[key]) {
                    views.flat.setShow(key, !!on);
                    return;
                }
                netWait[key] = 1;
                var s = document.createElement("script");
                s.src = key === "rd" ? "geo/roads.js?v=46" : "geo/rails.js?v=46";
                s.onload = function () { ready(key === "rd" ? window.ATLAS_ROADS : window.ATLAS_RAILS); };
                s.onerror = function () { netWait[key] = 0; };
                document.head.appendChild(s);
            }
            if ("roads" in opts)
                one("rd", !!opts.roads);
            if ("rails" in opts)
                one("rl", !!opts.rails);
        };
        facade.prepareNetwork = function () { facade.setNetwork({ roads: false, rails: false }); };
        // Spatial index of the unchanged land polygons. Unlike hover picking,
        // water checks must not snap offshore coordinates to a nearby region.
        const landCells = new Map();
        facade.onLand = (lat, lng) => {
            const x = Math.floor(lng), y = Math.floor(lat), key = y * 400 + x;
            let ids = landCells.get(key);
            if (!ids) {
                ids = byLayer.W.concat(byLayer.R).filter(i => {
                    const b = ents[i].bb;
                    return b[0] <= (x + 1) * 100 && b[2] >= x * 100 && b[1] <= (y + 1) * 100 && b[3] >= y * 100;
                });
                landCells.set(key, ids);
            }
            return ids.some(i => inside(ents[i], lng * 100, lat * 100));
        };
        facade.traceNetwork = function (modeName, lat1, lng1, lat2, lng2) {
            if (!views.flat.trace)
                return null;
            return views.flat.trace(modeName === "train" ? "rl" : "rd", lat1, lng1, lat2, lng2);
        };
        facade.networkOn = function () { return { roads: views.flat.netOn("rd"), rails: views.flat.netOn("rl") }; };
        facade.setMode = function (m) { setMode(m); };
        facade.setVisited = setVisited;
        var overlayQueued = 0;
        function redraw() {
            if (overlayQueued)
                return;
            overlayQueued = 1;
            queueMicrotask(function () {
                overlayQueued = 0;
                var v = views[mode];
                if (v && v.paintRoutes)
                    v.paintRoutes();
                else if (v)
                    v.draw();
            });
        }
        facade._paint = redraw;
        facade.addLayer = function (l) {
            if (!l)
                return facade;
            if (l._isGroup) {
                if (facade._groups.indexOf(l) < 0)
                    facade._groups.push(l);
                l._map = facade;
                (l._layers || []).forEach(function (x) { if (x)
                    x._map = facade; });
            }
            else {
                facade._extras.push(l);
                l._map = facade;
            }
            redraw();
            return facade;
        };
        facade.removeLayer = function (l) {
            var i = facade._groups.indexOf(l);
            if (i >= 0)
                facade._groups.splice(i, 1);
            i = facade._extras.indexOf(l);
            if (i >= 0)
                facade._extras.splice(i, 1);
            if (l && l._el && l._el.parentNode)
                l._el.parentNode.removeChild(l._el);
            if (l && l._layers)
                l._layers.forEach(function (x) { if (x._el && x._el.parentNode)
                    x._el.parentNode.removeChild(x._el); });
            redraw();
        };
        const routes = document.createElement("canvas");
        routes.id = "atlas-routes";
        routes.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3";
        root.appendChild(routes);
        const overlay = routes.getContext("2d");
        hooks.paint = function (ctx, moving = false) {
            if (ctx.canvas.id !== (mode === "flat" ? "cvF" : "cvG"))
                return;
            paintAll(ctx, moving);
        };
        function eachFeat(fn) {
            facade._groups.forEach(function (g) { (g._layers || []).forEach(fn); });
            facade._extras.forEach(fn);
        }
        function llOf(p) {
            if (!p)
                return null;
            if (Array.isArray(p))
                return [+p[0], +p[1]];
            if (p.lat != null)
                return [+p.lat, +p.lng];
            return null;
        }
        let labelSize = { x: 0, y: 0 };
        const labelBoxes = [];
        function paintAll(ctx, moving) {
            labelBoxes.length = 0;
            labelSize = size();
            ctx.save();
            const lines = [], dots = [];
            eachFeat(f => {
                if (!f || f.kind === "marker")
                    return;
                if (f.style?.pane === "routePane")
                    (f.kind === "line" ? lines : dots).push(f);
                else
                    strokeFeat(ctx, f);
            });
            const w = Math.round(labelSize.x * Math.min(2, window.devicePixelRatio || 1));
            const h = Math.round(labelSize.y * Math.min(2, window.devicePixelRatio || 1));
            if (routes.width !== w || routes.height !== h) {
                routes.width = w;
                routes.height = h;
            }
            overlay.setTransform(w / labelSize.x, 0, 0, h / labelSize.y, 0, 0);
            overlay.clearRect(0, 0, labelSize.x, labelSize.y);
            for (const line of lines)
                strokeFeat(overlay, line);
            for (const dot of dots)
                strokeFeat(overlay, dot);
            ctx.restore();
            eachFeat(function (f) { if (f && f.kind === "marker")
                placeMarker(f, moving); });
        }
        function strokeFeat(ctx, f) {
            var st = f.style || {};
            if (f.kind === "line") {
                var pts = f.ll || [], started = false, visible = false, i, ll, p, lastLng;
                ctx.beginPath();
                for (i = 0; i < pts.length; i++) {
                    ll = llOf(pts[i]);
                    if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) {
                        started = false;
                        continue;
                    }
                    if (Math.abs(ll[1]) > 180)
                        ll[1] = ((ll[1] + 540) % 360) - 180;
                    p = project(ll[0], ll[1]);
                    if (!p) {
                        started = false;
                        continue;
                    }
                    if (mode === "flat" && started && Math.abs(ll[1] - lastLng) > 180)
                        started = false;
                    lastLng = ll[1];
                    if (!started) {
                        ctx.moveTo(p.x, p.y);
                        started = true;
                    }
                    else {
                        ctx.lineTo(p.x, p.y);
                        visible = true;
                    }
                }
                if (!visible)
                    return;
                if (st.pane === "routePane") {
                    ctx.lineCap = "round";
                    ctx.lineJoin = "round";
                    ctx.strokeStyle = "#fff";
                    ctx.lineWidth = st.weight + 2.7;
                    ctx.globalAlpha = .95;
                    ctx.stroke();
                    if (st.dashArray) {
                        ctx.strokeStyle = st.color;
                        ctx.lineWidth = st.weight;
                        ctx.globalAlpha = .26;
                        ctx.stroke();
                    }
                }
                ctx.strokeStyle = st.color || "#38f";
                ctx.globalAlpha = st.opacity == null ? 1 : st.opacity;
                ctx.lineWidth = st.weight || 2;
                ctx.lineJoin = "round";
                ctx.lineCap = "round";
                if (st.dashArray)
                    ctx.setLineDash(String(st.dashArray).split(/[ ,]+/).map(Number));
                else
                    ctx.setLineDash([]);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.globalAlpha = 1;
            }
            else if (f.kind === "circleMarker" || f.kind === "circle") {
                var one = llOf(f.ll);
                if (!one)
                    return;
                var q = project(one[0], one[1]);
                if (!q)
                    return;
                var rad = st.radius || 4;
                if (f.kind === "circle") {
                    var kk = mode === "globe" ? 6 : (views.flat.getSize().x / 4000 * views.flat.getK());
                    var mPerPx = 10019 / Math.max(0.15, kk);
                    rad = Math.max(3, (st.radius || 0) / mPerPx);
                }
                ctx.beginPath();
                ctx.arc(q.x, q.y, rad, 0, Math.PI * 2);
                ctx.globalAlpha = st.fillOpacity == null ? 0.9 : st.fillOpacity;
                ctx.fillStyle = st.fillColor || st.color || "#fff";
                ctx.fill();
                ctx.globalAlpha = st.opacity == null ? 1 : st.opacity;
                ctx.lineWidth = st.weight || 1;
                ctx.strokeStyle = st.color || "#fff";
                ctx.stroke();
                ctx.globalAlpha = 1;
            }
            else if (f.kind === "polygon") {
                var rings = f.ll || [];
                if (rings.length && Array.isArray(rings[0]) && typeof rings[0][0] === "number")
                    rings = [rings];
                ctx.beginPath();
                rings.forEach(function (ring) {
                    if (!ring || !ring.length)
                        return;
                    var on = false;
                    for (var pi = 0; pi < ring.length; pi++) {
                        var ll = llOf(ring[pi]);
                        if (!ll)
                            continue;
                        var p = project(ll[0], ll[1]);
                        if (!p)
                            continue;
                        if (!on) {
                            ctx.moveTo(p.x, p.y);
                            on = true;
                        }
                        else
                            ctx.lineTo(p.x, p.y);
                    }
                    if (on)
                        ctx.closePath();
                });
                if (st.fillOpacity) {
                    ctx.globalAlpha = st.fillOpacity;
                    ctx.fillStyle = st.fillColor || st.color || "#ccc";
                    ctx.fill();
                }
                if (st.weight) {
                    ctx.globalAlpha = st.opacity == null ? 1 : st.opacity;
                    ctx.lineWidth = st.weight;
                    ctx.strokeStyle = st.color || "#333";
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
            }
        }
        function placeMarker(f, moving) {
            var ll = llOf(f.ll), p = ll ? project(ll[0], ll[1]) : null;
            if (!f._el) {
                f._el = document.createElement("div");
                f._el.style.position = "absolute";
                f._el.style.pointerEvents = "none";
                f._el.style.zIndex = "3";
                var ic = f.style && f.style.icon;
                f._el.innerHTML = (ic && ic.options && ic.options.html) || "";
                pane.appendChild(f._el);
            }
            if (f.style?.icon?.options?.className === "city-lbl") {
                const half = f.style.icon.options.labelWidth;
                if ((moving && labelBoxes.length >= 18) || !p || p.x < half || p.x > labelSize.x - half || p.y < 19 || p.y > labelSize.y ||
                    labelBoxes.some(box => Math.abs(p.y - box.y) < 28 && Math.abs(p.x - box.x) < half + box.half)) {
                    f._el.style.display = "none";
                    return;
                }
                labelBoxes.push({ x: p.x, y: p.y, half });
                f._el.style.display = "block";
                f._el.style.left = "0";
                f._el.style.top = "0";
                f._el.style.transform = "translate(" + p.x + "px," + p.y + "px)";
                return;
            }
            if (!p) {
                f._el.style.display = "none";
                return;
            }
            f._el.style.display = "block";
            f._el.style.left = p.x + "px";
            f._el.style.top = p.y + "px";
        }
        /* фигуры маршрутов: свой слой карты, не Leaflet */
        function Feat(kind, ll, style) { this.kind = kind; this.ll = ll; this.style = style || {}; }
        Feat.prototype.addTo = function (t) { if (t && t.addLayer)
            t.addLayer(this); return this; };
        Feat.prototype.setLatLng = function (ll) { this.ll = ll; if (this._map && this._map._paint)
            this._map._paint(); return this; };
        Feat.prototype.bringToFront = function () { return this; };
        Feat.prototype.bringToBack = function () { return this; };
        function Group() { this._isGroup = true; this._layers = []; this._map = null; }
        Group.prototype.addTo = function (m) { m.addLayer(this); return this; };
        Group.prototype.addLayer = function (l) {
            this._layers.push(l);
            if (l)
                l._map = this._map;
            if (this._map)
                this._map._paint();
            return this;
        };
        Group.prototype.clearLayers = function () {
            this._layers.forEach(function (l) { if (l && l._el && l._el.parentNode)
                l._el.parentNode.removeChild(l._el); });
            this._layers.length = 0;
            if (this._map)
                this._map._paint();
        };
        Group.prototype.bringToFront = function () { return this; };
        Group.prototype.bringToBack = function () { return this; };
        Group.prototype.removeLayer = function (l) {
            var i = this._layers.indexOf(l);
            if (i >= 0)
                this._layers.splice(i, 1);
            if (l && l._el && l._el.parentNode)
                l._el.parentNode.removeChild(l._el);
            if (this._map)
                this._map._paint();
        };
        facade.line = function (ll, st) { return new Feat("line", ll, st); };
        facade.polygon = function (ll, st) { return new Feat("polygon", ll, st); };
        facade.circle = function (ll, st) { return new Feat("circle", ll, st); };
        facade.dot = function (ll, st) { return new Feat("circleMarker", ll, st); };
        facade.pin = function (ll, st) { return new Feat("marker", ll, st); };
        facade.group = function () { return new Group(); };
        facade.htmlIcon = function (opts) { return { options: opts || {} }; };
        facade.setCountryList = function (list) {
            countryList = list || null;
            isoEpoch++;
            stampIso();
            rebuildWash();
            views.flat.draw();
            if (mode === "globe")
                views.globe.draw();
        };
        return facade;
    }
    function fitActive() {
        var v = views[mode];
        if (!v || !v.resize())
            return;
        if (v.drawNow)
            v.drawNow();
        else
            v.draw();
        if (hooks.afterView)
            hooks.afterView();
    }
    if (window.ResizeObserver)
        new ResizeObserver(fitActive).observe(root);
    window.addEventListener("resize", fitActive);
    views.flat.resize();
    views.flat.draw();
    return { createMap: buildFacade, setVisited: setVisited, setMode: setMode };
})();
export var createMap = api.createMap;
export var setVisited = api.setVisited;
export var setMode = api.setMode;
