import { createWorkspace } from "./workspace.js?v=136";
import { AIRPORTS, BUILTIN, CITIES, STATIONS, airportCodeOf, ensureFlightPairs, flightAllowed, hav, loadCatalog, planeNavWarnings } from "./catalog.js?v=136";
import { WORLD, ROUTES, assembleRoutes, deleted, drawNavZones, isStrictRoutes, loadAppSettings, loadDeleted, loadExtra, loadWorldPlaces, navLimitsOn, navZonesOn, norm, place, safeSetItem, saveAppSettings, saveDeleted, saveExtra, scheduleCloudSave, searchCatalog, setDeleted, setRoutes, shipNavWarnings, shownPlace, worldRegionMap } from "./cloud.js?v=136";
import { CITY_LABELS, COLORS, buildGeoSync, buildYearFilter, carAllowed, datedPast, isFuture, modeFilter, pathKm, pumpRoads, reindexStations, roadCache, roadKey, roadQueue, setModeFilter, startTripPlay, stopTripPlay, trainAllowed, tripPlay, updateLiveTrip, yearFilter } from "./roads.js?v=136";
import { createMap } from "./atlas.js?v=136";
import { bindScreen } from "./screen.js?v=136";
import { describeTrip, filterRoutes, rememberDeleted, removeTrip, upsertTrip, withoutRoute } from "./diary.js?v=136";
import { marksForTab, placesVisitKey, routeBagKey } from "./visit.js?v=136";
"use strict";
var transports = { plane: "Самолёт", train: "Поезд", car: "Авто", bike: "Вело", walk: "Пешком", ship: "Паром" };
var geoGeneration = 0;
var dateLabels = new Map();
/* map */
export var map;
const loadedNetworks = new Set();
function refreshPoints() {
    geoGeneration++;
    window.__roadGen = (window.__roadGen || 0) + 1;
    render();
    if (selectedTripId && !tripPlay.on)
        fitAll();
}
window.__onRoads = function (key) {
    if (loadedNetworks.has(key))
        return;
    loadedNetworks.add(key);
    refreshPoints();
};
try {
    map = createMap();
}
finally {
    hideBoot();
}
function startCatalog() {
    loadCatalog().then(function () {
        reindexStations();
        refreshPoints();
    });
}
if (typeof requestIdleCallback === "function")
    requestIdleCallback(startCatalog, { timeout: 1200 });
else
    setTimeout(startCatalog, 400);
if (!map)
    throw new Error("Карта не загрузилась");
try {
    if (map.prepareNetwork)
        map.prepareNetwork();
}
catch (e) { }
map.setView([48, 37], 3.4);
/* Dedicated top pane: route lines must never sit beneath country/night polygons. */
var routePane = map.getPane("routePane") || map.createPane("routePane");
routePane.style.zIndex = "680";
routePane.style.pointerEvents = "none";
try {
    window.__travelekMap = map;
}
catch (e) { }
var baseLayer = null, worldLayer = null;
function smoothRing(ring) {
    if (!ring || ring.length < 4)
        return ring;
    var i;
    for (i = 1; i < ring.length; i++) {
        if (Math.abs(ring[i][0] - ring[i - 1][0]) > 40)
            return ring;
    }
    var pts = ring.slice();
    var closed = Math.abs(pts[0][0] - pts[pts.length - 1][0]) < 1e-5 && Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 1e-5;
    if (closed)
        pts.pop();
    if (pts.length < 3)
        return ring;
    var pass, next, a, b, n = pts.length;
    for (pass = 0; pass < 2; pass++) {
        next = [];
        for (i = 0; i < n; i++) {
            a = pts[i];
            b = pts[(i + 1) % n];
            next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
            next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
        }
        pts = next;
        n = pts.length;
    }
    pts.push([pts[0][0], pts[0][1]]);
    return pts;
}
function paintOn(group, poly, style, keepRaw) {
    if (!poly || !poly.length)
        return;
    /* The first ring is the outer border; subsequent rings are holes. */
    var latlngs = poly.map(function (ring) {
        if (!ring || ring.length < 3)
            return [];
        var points = keepRaw ? ring : smoothRing(ring);
        return points.map(function (pt) { return [pt[1], pt[0]]; });
    }).filter(function (ring) { return ring.length >= 3; });
    if (!latlngs.length)
        return;
    map.polygon(latlngs, style).addTo(group);
}
function drawWorld() {
    if (typeof map !== "undefined" && map && map._isAtlas)
        return;
    if (!worldLayer)
        worldLayer = map.group().addTo(map);
    worldLayer.clearLayers();
    if (typeof COUNTRY_LIST === "undefined" || !COUNTRY_LIST)
        return;
    var landColor = document.documentElement.dataset.theme === "light" ? "#f4f1ea" : "#1a2c3d";
    var style = { stroke: false, weight: 0, opacity: 0, fillColor: landColor, fillOpacity: 1, interactive: false, smoothFactor: 0 };
    var cover = { HK: 1, MO: 1, AB: 1, OS: 1 };
    var ruCountry = COUNTRY_LIST.find(function (c) { return c.i === "RU"; });
    COUNTRY_LIST.forEach(function (c) {
        if (c.i === "RU" || c.i === "CN" || cover[c.i])
            return;
        if (typeof polysOf !== "function")
            return;
        polysOf(c).forEach(function (poly) { paintOn(worldLayer, poly, style, true); });
    });
    /* Силуэт страны под регионами закрывает щели между субъектами. */
    if (ruCountry && typeof polysOf === "function") {
        polysOf(ruCountry).forEach(function (poly) { paintOn(worldLayer, poly, style, true); });
    }
    var regs = (typeof RUSSIA_REGIONS !== "undefined" && RUSSIA_REGIONS) ? RUSSIA_REGIONS : [];
    regs.forEach(function (reg) {
        polysOf(reg).forEach(function (poly) { paintOn(worldLayer, poly, style, true); });
    });
    var cnCountry = COUNTRY_LIST.find(function (c) { return c.i === "CN"; });
    if (cnCountry && typeof polysOf === "function") {
        polysOf(cnCountry).forEach(function (poly) { paintOn(worldLayer, poly, style, true); });
    }
    var cnRegs = (typeof CHINA_REGIONS !== "undefined" && CHINA_REGIONS) ? CHINA_REGIONS : [];
    cnRegs.forEach(function (reg) {
        polysOf(reg).forEach(function (poly) { paintOn(worldLayer, poly, style, true); });
    });
    ["HK", "MO", "AB", "OS"].forEach(function (id) {
        var cap = COUNTRY_LIST.find(function (c) { return c.i === id; });
        if (!cap || typeof polysOf !== "function")
            return;
        polysOf(cap).forEach(function (poly) { paintOn(worldLayer, poly, style, true); });
    });
    try {
        worldLayer.bringToBack();
    }
    catch (e) { }
    if (typeof countryLayer !== "undefined" && countryLayer)
        try {
            countryLayer.bringToFront();
        }
        catch (e) { }
    if (typeof layer !== "undefined" && layer)
        try {
            layer.bringToFront();
        }
        catch (e) { }
    if (typeof scheduleNet === "function")
        scheduleNet();
}
function makeBase() {
    drawWorld();
    return map.group();
}
var NET = null, netCv = null, netTimer = 0, netLoading = false;
function decodePolyline(str, prec) {
    var coords = [], i = 0, lat = 0, lng = 0, shift, result, b, val, k;
    while (i < str.length) {
        for (k = 0; k < 2; k++) {
            shift = 0;
            result = 0;
            do {
                if (i >= str.length)
                    break;
                b = str.charCodeAt(i++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20);
            val = (result & 1) ? ~(result >> 1) : (result >> 1);
            if (k === 0)
                lat += val;
            else
                lng += val;
        }
        coords.push(lat / prec, lng / prec);
    }
    return coords;
}
function decodeTier(text, prec) {
    if (!text)
        return [];
    var parts = text.split("\n"), out = [], i, pts, j, minLa, maxLa, minLn, maxLn;
    for (i = 0; i < parts.length; i++) {
        if (!parts[i])
            continue;
        pts = decodePolyline(parts[i], prec);
        if (pts.length < 4)
            continue;
        minLa = maxLa = pts[0];
        minLn = maxLn = pts[1];
        for (j = 0; j < pts.length; j += 2) {
            if (pts[j] < minLa)
                minLa = pts[j];
            if (pts[j] > maxLa)
                maxLa = pts[j];
            if (pts[j + 1] < minLn)
                minLn = pts[j + 1];
            if (pts[j + 1] > maxLn)
                maxLn = pts[j + 1];
        }
        out.push({ bb: [minLa, minLn, maxLa, maxLn], pts: pts });
    }
    return out;
}
function ensureNet() {
    if ((map && map._isAtlas) || netCv || !map)
        return;
    var pane = map.getPane("netPane");
    if (!pane)
        pane = map.createPane("netPane");
    pane.style.zIndex = "460";
    pane.style.pointerEvents = "none";
    netCv = document.createElement("canvas");
    netCv.className = "net-cv";
    pane.appendChild(netCv);
    map.on("move zoom resize", scheduleNet);
    if (!NET)
        NET = { roads: [], rails: [] };
}
function scheduleNet() {
    if (netTimer)
        return;
    netTimer = 1;
    var run = function () { netTimer = 0; drawNet(); };
    if (window.requestAnimationFrame)
        requestAnimationFrame(run);
    else
        run();
}
function drawNet() {
    ensureNet();
    if (!netCv || !map)
        return;
    var size = map.getSize();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (netCv.width !== Math.round(size.x * dpr) || netCv.height !== Math.round(size.y * dpr)) {
        netCv.width = Math.round(size.x * dpr);
        netCv.height = Math.round(size.y * dpr);
        netCv.style.width = size.x + "px";
        netCv.style.height = size.y + "px";
    }
    var ctx = netCv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    var z = map.getZoom();
    var b = map.getBounds();
    var south = b.getSouth(), north = b.getNorth(), west = b.getWest(), east = b.getEast();
    var theme = document.documentElement.getAttribute("data-theme") || "dark";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    function strokeLines(lines, color, width) {
        if (!lines || !lines.length)
            return;
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        var i, line, pts, j, pt, on, bb;
        for (i = 0; i < lines.length; i++) {
            line = lines[i];
            bb = line.bb;
            if (bb[2] < south || bb[0] > north || bb[3] < west || bb[1] > east)
                continue;
            pts = line.pts;
            on = false;
            for (j = 0; j < pts.length; j += 2) {
                pt = map.latLngToContainerPoint([pts[j], pts[j + 1]]);
                if (!on) {
                    ctx.moveTo(pt.x, pt.y);
                    on = true;
                }
                else
                    ctx.lineTo(pt.x, pt.y);
            }
        }
        ctx.stroke();
    }
    if (NET) {
        var rc = theme === "light" ? "rgba(92,64,40,.8)" : "rgba(214,164,96,.9)";
        var lc = theme === "light" ? "rgba(40,48,58,.82)" : "rgba(186,198,210,.9)";
        var ri = z >= 8 ? 3 : z >= 5 ? 2 : z >= 3 ? 1 : 0;
        var oi = z >= 10 ? 4 : z >= 8 ? 3 : z >= 6 ? 2 : z >= 4 ? 1 : 0;
        var t;
        for (t = 0; t < ri && t < NET.rails.length; t++)
            strokeLines(NET.rails[t], lc, t === 0 ? 1.35 : 0.9);
        for (t = 0; t < oi && t < NET.roads.length; t++)
            strokeLines(NET.roads[t], rc, t === 0 ? 1.15 : 0.75);
    }
}
function strokeGlobeNet(ctx, projection) {
    if (!NET || !projection)
        return;
    function stroke(lines, color, width) {
        if (!lines)
            return;
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        var i, pts, j, xy, on;
        for (i = 0; i < lines.length; i += (lines.length > 2500 ? 2 : 1)) {
            pts = lines[i].pts;
            on = false;
            for (j = 0; j < pts.length; j += 2) {
                try {
                    xy = projection([pts[j + 1], pts[j]]);
                }
                catch (e) {
                    xy = null;
                }
                if (!xy || isNaN(xy[0])) {
                    on = false;
                    continue;
                }
                if (!on) {
                    ctx.moveTo(xy[0], xy[1]);
                    on = true;
                }
                else
                    ctx.lineTo(xy[0], xy[1]);
            }
        }
        ctx.stroke();
    }
    if (NET.rails && NET.rails[0])
        stroke(NET.rails[0], "rgba(55,62,72,.72)", 0.8);
    if (globeScale >= 1.35 && NET.roads && NET.roads[0])
        stroke(NET.roads[0], "rgba(150,102,48,.7)", 0.7);
}
/* ——— Ночь на карте (терминатор Солнца) ——— */
export var nightLayer = null, nightOn = true, globeOn = false, globeLand = null;
function loadMapPrefs() {
    try {
        var p = JSON.parse(localStorage.getItem("travelek-mapprefs") || "{}");
        nightOn = true;
        if (typeof p.globe === "boolean")
            globeOn = p.globe;
    }
    catch (e) { }
    nightOn = true;
}
function saveMapPrefs() {
    nightOn = true;
    try {
        localStorage.setItem("travelek-mapprefs", JSON.stringify({ night: true, globe: globeOn }));
    }
    catch (e) { }
    scheduleCloudSave();
}
function sunDeclination(date) {
    var start = Date.UTC(date.getUTCFullYear(), 0, 0);
    var day = (date.getTime() - start) / 86400000;
    return 23.44 * Math.sin((2 * Math.PI / 365) * (day - 81));
}
function buildNightLatLngs(date) {
    /* полигон тёмной стороны Земли */
    var dec = sunDeclination(date) * Math.PI / 180;
    var hour = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
    var subsolarLng = 15 * (12 - hour); /* ° */
    var pts = [], lng, lat, tau, x, phi1, maxLat;
    for (lng = -180; lng <= 180; lng += 3) {
        tau = (lng - subsolarLng) * Math.PI / 180;
        x = -Math.cos(tau) / Math.tan(dec + 1e-9);
        if (x > 1)
            lat = 90;
        else if (x < -1)
            lat = -90;
        else
            lat = Math.asin(Math.max(-1, Math.min(1, x))) * 180 / Math.PI;
        /* севернее терминатора ночь зимой в С.полушарии зависит от знака dec */
        pts.push([lat, lng]);
    }
    /* замкнуть ночную сторону: от юга или севера */
    if (dec >= 0) {
        /* лето С: ночь на юге от терминатора */
        for (lng = 180; lng >= -180; lng -= 3)
            pts.push([-85, lng]);
    }
    else {
        for (lng = 180; lng >= -180; lng -= 3)
            pts.push([85, lng]);
    }
    return pts;
}
function applyGlobeEffect() {
    document.body.classList.remove("globe-on");
    var el = document.getElementById("map");
    if (el) {
        el.style.visibility = "visible";
        el.classList.remove("globe-mode");
    }
    if (map && map.setMode)
        map.setMode(globeOn ? "globe" : "flat");
}
function updateNightLayer() {
    if (!map)
        return;
    if (map._isAtlas) {
        if (nightLayer) {
            try {
                map.removeLayer(nightLayer);
            }
            catch (e) { }
            nightLayer = null;
        }
        return;
    }
    if (nightLayer) {
        try {
            map.removeLayer(nightLayer);
        }
        catch (e) { }
        nightLayer = null;
    }
    if (!nightOn)
        return;
    var ll = buildNightLatLngs(new Date());
    nightLayer = map.polygon(ll, {
        color: "transparent", fillColor: "#000", fillOpacity: 0.35,
        interactive: false, className: "night-poly"
    });
    nightLayer.addTo(map);
    stackMapLayers();
}
function stackMapLayers() {
    try {
        if (worldLayer)
            worldLayer.bringToBack();
    }
    catch (e) { }
    try {
        if (nightLayer)
            nightLayer.bringToFront();
    }
    catch (e) { }
    try {
        if (typeof countryLayer !== "undefined" && countryLayer)
            countryLayer.bringToFront();
    }
    catch (e) { }
    try {
        if (typeof hoverLayer !== "undefined" && hoverLayer)
            hoverLayer.bringToFront();
    }
    catch (e) { }
    try {
        if (typeof layer !== "undefined" && layer)
            layer.bringToFront();
    }
    catch (e) { }
    try {
        if (typeof labelsLayer !== "undefined" && labelsLayer)
            labelsLayer.bringToFront();
    }
    catch (e) { }
}
setInterval(function () { if (nightOn)
    updateNightLayer(); }, 60000);
export var layer = map.group().addTo(map);
try {
    window.__travelekMapRoutesLayer = layer;
}
catch (e) { }
var labelsLayer = map.group().addTo(map);
export var selectedId = null, activeTab = "future", sheetState = "mid", selectedTripId = null, sheetMore = { on: false }, cardMore = {};
bindScreen({
    map: function () { return map; },
    globeOn: function () { return globeOn; },
    activeTab: function () { return activeTab; },
    layer: function () { return layer; },
    selectedTripId: function () { return selectedTripId; },
    t: t,
    render: render,
    countryAt: countryAt,
    countryLabel: countryLabel,
    countryRecord: countryRecord,
    ofCount: ofCount,
    loadTrips: loadTrips,
    shortPlaceLabel: shortPlaceLabel,
    currentLang: currentLang,
    regionIn: regionIn,
    syncVisited: syncVisited,
    drawCountries: drawCountries
});
var lastBounds = null;
function fitAll() {
    if (lastBounds && lastBounds.length) {
        try {
            map.fitBounds(lastBounds, { padding: [50, 120], maxZoom: 6, journey: !!selectedTripId });
        }
        catch (e) { }
    }
    else {
        map.setView([45, 20], 4);
    }
    selectedId = null;
}
var pickModeLabels = false;
var worldLabelCache = null;
function labelCityName(raw) {
    var s = String(raw || "").replace(/\s+/g, " ").trim();
    if (!s)
        return "";
    if (s.indexOf(" — ") >= 0)
        return s.split(" — ")[0].trim();
    var cut = s.split(" / ")[0].trim();
    var stripped = cut.replace(/\s+(international airport|airport|airbase|аэропорт).*$/i, "").trim();
    if (stripped !== cut)
        return stripped;
    var parts = cut.split(" ");
    if (parts.length === 2)
        return parts[0];
    if (parts.length > 2)
        return parts.slice(0, -1).join(" ");
    return cut;
}
function buildWorldLabels() {
    if (worldLabelCache)
        return worldLabelCache;
    var out = [], seen = {};
    function add(name, lat, lng) {
        name = labelCityName(name);
        if (!name || name.length < 2 || lat == null || lng == null || isNaN(lat) || isNaN(lng))
            return;
        var key = name.toLowerCase();
        if (seen[key])
            return;
        seen[key] = 1;
        out.push({ name: name, lat: +lat, lng: +lng });
    }
    (typeof CITIES !== "undefined" ? CITIES : []).forEach(function (c) { add(c.n, c.lat, c.lng); });
    (typeof STATIONS !== "undefined" ? STATIONS : []).forEach(function (c) { add(c.n || c.name, c.lat, c.lng); });
    (typeof AIRPORTS !== "undefined" ? AIRPORTS : []).forEach(function (c) { add(c.n, c.lat, c.lng); });
    CITY_LABELS.forEach(function (c) { add(c.name, c.lat, c.lng); });
    worldLabelCache = out;
    return out;
}
var UI = { "en": { "Настройки": "Settings", "Тема": "Theme", "Тёмная": "Dark", "Светлая": "Light", "Как на устройстве": "System", "Язык": "Language", "Карта": "Map", "Глобус": "Globe", "Ночь на карте всегда включена. Глобус — шар: потяните, чтобы покрутить, двумя пальцами или +/− приблизьте. Железные дороги всегда по точной сети.": "Night on the map is always on. The globe is a sphere: drag to spin it, pinch or use +/− to zoom. Railways follow the real network.", "Сбросить мои маршруты": "Reset my routes", "Сброс — двойным нажатием.": "Reset needs a second tap.", "Нажмите ещё раз": "Tap again", "Пользовательское соглашение": "Terms of use", "Обработка персональных данных": "Privacy", "Сохранить настройки": "Save settings", "Закрыть": "Close", "Аккаунт": "Account", "Будущие": "Upcoming", "История": "History", "Ваши маршруты": "Your routes", "небо, км": "plane, km", "самолет, км": "plane, km", "поезд, км": "rail, km", "авто, км": "road, km", "Посещённые страны": "Countries visited", "Вы были тут?": "Were you here?", "Нет": "No", "Да, был(а)": "Yes, I was", "Ткните точку на карте": "Tap a point on the map", "Нет сети · карта из кэша": "Offline · cached map", "Войти": "Log in", "Выйти": "Log out", "Новый маршрут": "New route", "Самолёт": "Plane", "Поезд": "Train", "Авто": "Car", "Отмена": "Cancel", "Сохранить": "Save", "Дневник путешествий": "Travel diary", "самолёт, поезд и дорога": "plane, train and road", "Обновить по маршрутам": "Update from routes", "Найти страну…": "Find a country…", "Регион или город…": "Region or city…", "Считаются по маршрутам. Можно отметить и вручную.": "Counted from routes. You can also mark them yourself.", "Можно найти по городу.": "You can search by city.", "Ничего не найдено": "Nothing found", "Показать": "Show", "Скрыть": "Hide", "Имя": "Name", "Сохранить имя": "Save name", "Сменить пароль": "Change password", "Все аккаунты": "All accounts", "Новый аккаунт": "New account", "Создать аккаунт": "Create account", "Принимаю": "I accept", "пользовательское соглашение": "the terms of use", "и": "and", "политику обработки данных": "the privacy policy", "Каждый видит только свой дневник. Новый аккаунт создаёт только администратор.": "Each person sees only their own diary. Only the admin can create an account.", "Логин": "Username", "Пароль": "Password", "Тип": "Type", "Дата": "Date", "Время": "Time", "Откуда (аэропорт)": "From (airport)", "Куда (аэропорт)": "To (airport)", "Откуда (вокзал)": "From (station)", "Куда (вокзал)": "To (station)", "Откуда (порт / город)": "From (port / city)", "Куда (порт / город)": "To (port / city)", "Откуда (город / точка)": "From (city / point)", "Куда (город / точка)": "To (city / point)", "Только аэропорт: SVO, LED…": "Airport only: SVO, LED…", "Только вокзал…": "Station only…", "Город или 📍 на карте": "City or 📍 on the map", "Рейс": "Flight", "Поезд / номер": "Train / number", "Название (необязательно)": "Name (optional)", "Рейс / паром": "Sailing / ferry", "Комментарий (необязательно)": "Note (optional)", "Как ехали": "How you drove", "По дорогам": "By road", "Бездорожье (через точки)": "Off-road (via points)", "＋ Добавить маршрут": "＋ Add a route", "Тяните шар · +/− ближе": "Drag the globe · +/− to zoom", "Регионы России": "Regions of Russia", "Регионы Китая": "Regions of China", "стран": "countries", "регионов РФ": "Russian regions", "регионов Китая": "Chinese regions", "из": "of", "скоро": "soon", "км": "km", "Изменить": "Edit", "Удалить": "Delete", "Нет предстоящих маршрутов. Откройте «История» или добавьте новый.": "No upcoming routes. Open History or add one.", "В истории пока пусто": "Nothing in history yet", "Нет маршрутов": "No routes", "Администратор": "Admin", "Пользователь": "User", "админ · ": "admin · ", "маршрутов": "routes", "стран · ": "countries · ", "Пока только вы.": "Just you so far.", "Маршрутов пока нет": "No routes yet", "Список аккаунтов не загрузился.": "Could not load accounts.", "Нужно принять соглашение и политику": "Please accept the terms and the privacy policy", "Неверный логин или пароль": "Wrong username or password", "Пароль изменён": "Password changed", "Не удалось сменить пароль. Проверьте текущий.": "Could not change the password. Check the current one.", "Аккаунт создан. Теперь по этому логину можно войти с любого телефона.": "Account created. You can now log in from any phone.", "Не удалось создать": "Could not create the account", "Назад": "Back", "Дневник: ": "Diary: ", "Обработка данных": "Privacy", "Текущий пароль": "Current password", "Новый пароль, от 8 символов": "New password, 8+ characters", "Новый пароль ещё раз": "New password again", "Нажмите человека, чтобы открыть его дневник. Новый аккаунт сохраняется сразу на сайте, файл на GitHub для этого менять не нужно.": "Tap a person to open their diary. A new account is saved on the site at once — the GitHub file does not need to change.", "＋ Точка на карте": "＋ Point on the map", "Очистить точки": "Clear points", "Промежуточные точки (обойти лес/реку)": "Waypoints (around a forest or river)", "Для авто: 📍 — ткните точку на карте (Россия)": "For a car: 📍 — tap a point on the map", "Редактировать": "Edit", "Только администратор": "Admin only", "Только администратор может создавать аккаунты": "Only the admin can create accounts", "Карта или глобус": "Map or globe", "Все маршруты": "All routes", "Добавить": "Add", "день": "day", "дня": "days", "дней": "days", "час": "hour", "часа": "hours", "часов": "hours", "предстоящий": "upcoming", "предстоящих": "upcoming", "рейс": "flight", "рейса": "flights", "рейсов": "flights", "маршрут": "route", "маршрута": "routes", "мин": "min" }, "zh": { "Настройки": "设置", "Тема": "主题", "Тёмная": "深色", "Светлая": "浅色", "Как на устройстве": "跟随系统", "Язык": "语言", "Карта": "地图", "Глобус": "地球", "Ночь на карте всегда включена. Глобус — шар: потяните, чтобы покрутить, двумя пальцами или +/− приблизьте. Железные дороги всегда по точной сети.": "地图上的夜景始终开启。地球是个球体：拖动旋转，双指或 +/− 缩放。铁路按真实线路绘制。", "Сбросить мои маршруты": "清除我的路线", "Сброс — двойным нажатием.": "再点一次才会清除。", "Нажмите ещё раз": "再点一次", "Пользовательское соглашение": "用户协议", "Обработка персональных данных": "个人信息处理", "Сохранить настройки": "保存设置", "Закрыть": "关闭", "Аккаунт": "账户", "Будущие": "即将出发", "История": "历史", "Ваши маршруты": "您的路线", "небо, км": "飞行，公里", "поезд, км": "火车，公里", "авто, км": "驾车，公里", "Посещённые страны": "到过的国家", "Вы были тут?": "您来过这里吗？", "Нет": "否", "Да, был(а)": "是的，来过", "Ткните точку на карте": "点地图上的位置", "Нет сети · карта из кэша": "无网络 · 使用缓存地图", "Войти": "登录", "Выйти": "退出", "Новый маршрут": "新路线", "Самолёт": "飞机", "Поезд": "火车", "Авто": "汽车", "Отмена": "取消", "Сохранить": "保存", "Дневник путешествий": "旅行日记", "самолёт, поезд и дорога": "飞机、火车和公路", "Обновить по маршрутам": "按路线更新", "Найти страну…": "搜索国家…", "Регион или город…": "搜索地区或城市…", "Считаются по маршрутам. Можно отметить и вручную.": "按路线统计，也可以手动标记。", "Можно найти по городу.": "可以按城市查找。", "Ничего не найдено": "没有找到", "Показать": "显示", "Скрыть": "隐藏", "Имя": "名字", "Сохранить имя": "保存名字", "Сменить пароль": "修改密码", "Все аккаунты": "全部账户", "Новый аккаунт": "新账户", "Создать аккаунт": "创建账户", "Принимаю": "我接受", "пользовательское соглашение": "用户协议", "и": "和", "политику обработки данных": "个人信息政策", "Каждый видит только свой дневник. Новый аккаунт создаёт только администратор.": "每个人只能看到自己的日记。新账户只能由管理员创建。", "Логин": "登录名", "Пароль": "密码", "Тип": "类型", "Дата": "日期", "Время": "时间", "Откуда (аэропорт)": "出发（机场）", "Куда (аэропорт)": "到达（机场）", "Откуда (вокзал)": "出发（车站）", "Куда (вокзал)": "到达（车站）", "Откуда (порт / город)": "出发（港口 / 城市）", "Куда (порт / город)": "到达（港口 / 城市）", "Откуда (город / точка)": "出发（城市 / 地点）", "Куда (город / точка)": "到达（城市 / 地点）", "Только аэропорт: SVO, LED…": "仅限机场：SVO、LED…", "Только вокзал…": "仅限车站…", "Город или 📍 на карте": "城市或点地图 📍", "Рейс": "航班", "Поезд / номер": "车次", "Название (необязательно)": "名称（可选）", "Рейс / паром": "班次 / 渡轮", "Комментарий (необязательно)": "备注（可选）", "Как ехали": "怎么走的", "По дорогам": "沿公路", "Бездорожье (через точки)": "越野（经过地点）", "＋ Добавить маршрут": "＋ 添加路线", "Тяните шар · +/− ближе": "拖动地球 · +/− 缩放", "Регионы России": "俄罗斯地区", "Регионы Китая": "中国地区", "стран": "个国家", "регионов РФ": "个俄罗斯地区", "регионов Китая": "个中国地区", "из": "/", "скоро": "即将", "км": "公里", "Изменить": "编辑", "Удалить": "删除", "Нет предстоящих маршрутов. Откройте «История» или добавьте новый.": "没有即将出发的路线。打开「历史」或添加一条。", "В истории пока пусто": "历史里还是空的", "Нет маршрутов": "没有路线", "Администратор": "管理员", "Пользователь": "用户", "админ · ": "管理员 · ", "маршрутов": "条", "стран · ": "个国家 · ", "Пока только вы.": "目前只有您。", "Маршрутов пока нет": "还没有路线", "Список аккаунтов не загрузился.": "账户列表没有加载出来。", "Нужно принять соглашение и политику": "需要接受协议和隐私政策", "Неверный логин или пароль": "登录名或密码不正确", "Пароль изменён": "密码已修改", "Не удалось сменить пароль. Проверьте текущий.": "没能修改密码。请检查当前密码。", "Аккаунт создан. Теперь по этому логину можно войти с любого телефона.": "账户已创建。现在用这个登录名可以在任何手机上进入。", "Не удалось создать": "没能创建", "Назад": "返回", "Дневник: ": "日记：", "Обработка данных": "个人信息", "Текущий пароль": "当前密码", "Новый пароль, от 8 символов": "新密码，至少 8 位", "Новый пароль ещё раз": "再输入一次新密码", "Нажмите человека, чтобы открыть его дневник. Новый аккаунт сохраняется сразу на сайте, файл на GitHub для этого менять не нужно.": "点一个人即可打开他的日记。新账户会立刻保存在网站上，不必为此改 GitHub 上的文件。", "＋ Точка на карте": "＋ 地图上的点", "Очистить точки": "清除地点", "Промежуточные точки (обойти лес/реку)": "途经点（绕开森林或河流）", "Для авто: 📍 — ткните точку на карте (Россия)": "驾车：📍 — 在地图上点一个位置", "Редактировать": "编辑", "Только администратор": "仅管理员", "Только администратор может создавать аккаунты": "只有管理员能创建账户", "Карта или глобус": "地图或地球", "Все маршруты": "全部路线", "Добавить": "添加", "день": "天", "дня": "天", "дней": "天", "час": "小时", "часа": "小时", "часов": "小时", "предстоящий": "即将", "предстоящих": "即将", "рейс": "次", "рейса": "次", "рейсов": "次", "маршрут": "条", "маршрута": "条", "мин": "分钟" } };
var REGIONS = { "en": { "Адыгея": "Adygea", "Алтайский край": "Altai Krai", "Амурская область": "Amur Oblast", "Архангельская область": "Arkhangelsk Oblast", "Астраханская область": "Astrakhan Oblast", "Белгородская область": "Belgorod Oblast", "Брянская область": "Bryansk Oblast", "Бурятия": "Buryatia", "Владимирская область": "Vladimir Oblast", "Волгоградская область": "Volgograd Oblast", "Вологодская область": "Vologda Oblast", "Воронежская область": "Voronezh Oblast", "Дагестан": "Dagestan", "Донецкая Народная Республика": "Donetsk People's Republic", "Еврейская автономная область": "Jewish Autonomous Oblast", "Забайкальский край": "Zabaykalsky Krai", "Запорожская область": "Zaporizhzhia Oblast", "Ивановская область": "Ivanovo Oblast", "Ингушетия": "Ingushetia", "Иркутская область": "Irkutsk Oblast", "Кабардино-Балкария": "Kabardino-Balkaria", "Калининградская область": "Kaliningrad Oblast", "Калмыкия": "Kalmykia", "Калужская область": "Kaluga Oblast", "Камчатский край": "Kamchatka Krai", "Карачаево-Черкесия": "Karachay-Cherkessia", "Карелия": "Karelia", "Кемеровская область": "Kemerovo Oblast", "Кировская область": "Kirov Oblast", "Костромская область": "Kostroma Oblast", "Краснодарский край": "Krasnodar Krai", "Красноярский край": "Krasnoyarsk Krai", "Курганская область": "Kurgan Oblast", "Курская область": "Kursk Oblast", "Ленинградская область": "Leningrad Oblast", "Липецкая область": "Lipetsk Oblast", "Луганская Народная Республика": "Lugansk People's Republic", "Магаданская область": "Magadan Oblast", "Марий Эл": "Mari El", "Мордовия": "Mordovia", "Москва": "Moscow", "Московская область": "Moscow Oblast", "Мурманская область": "Murmansk Oblast", "Ненецкий автономный округ": "Nenets Autonomous Okrug", "Нижегородская область": "Nizhny Novgorod Oblast", "Новгородская область": "Novgorod Oblast", "Новосибирская область": "Novosibirsk Oblast", "Омская область": "Omsk Oblast", "Оренбургская область": "Orenburg Oblast", "Орловская область": "Oryol Oblast", "Пензенская область": "Penza Oblast", "Пермский край": "Perm Krai", "Приморский край": "Primorsky Krai", "Псковская область": "Pskov Oblast", "Республика Алтай": "Altai Republic", "Республика Башкортостан": "Bashkortostan", "Республика Коми": "Komi Republic", "Республика Крым": "Republic of Crimea", "Республика Северная Осетия-Алания": "North Ossetia–Alania", "Ростовская область": "Rostov Oblast", "Рязанская область": "Ryazan Oblast", "Самарская область": "Samara Oblast", "Санкт-Петербург": "Saint Petersburg", "Саратовская область": "Saratov Oblast", "Сахалинская область": "Sakhalin Oblast", "Свердловская область": "Sverdlovsk Oblast", "Севастополь": "Sevastopol", "Смоленская область": "Smolensk Oblast", "Ставропольский край": "Stavropol Krai", "Тамбовская область": "Tambov Oblast", "Татарстан": "Tatarstan", "Тверская область": "Tver Oblast", "Томская область": "Tomsk Oblast", "Тульская область": "Tula Oblast", "Тыва": "Tuva", "Тюменская область": "Tyumen Oblast", "Удмуртия": "Udmurtia", "Ульяновская область": "Ulyanovsk Oblast", "Хабаровский край": "Khabarovsk Krai", "Хакасия": "Khakassia", "Ханты-Мансийский автономный округ — Югра": "Khanty-Mansi Autonomous Okrug — Yugra", "Херсонская область": "Kherson Oblast", "Челябинская область": "Chelyabinsk Oblast", "Чечня": "Chechnya", "Чувашия": "Chuvashia", "Чукотский автономный округ": "Chukotka Autonomous Okrug", "Якутия": "Yakutia", "Ямало-Ненецкий автономный округ": "Yamalo-Nenets Autonomous Okrug", "Ярославская область": "Yaroslavl Oblast", "Аньхой": "Anhui", "Внутренняя Монголия": "Inner Mongolia", "Ганьсу": "Gansu", "Гирин": "Jilin", "Гуандун": "Guangdong", "Гуанси-Чжуанский автономный район": "Guangxi", "Гуйчжоу": "Guizhou", "Ляонин": "Liaoning", "Нинся-Хуэйский автономный район": "Ningxia", "Пекин": "Beijing", "Синьцзян-Уйгурский автономный район": "Xinjiang", "Сычуань": "Sichuan", "Тайвань": "Taiwan", "Тибетский автономный район": "Tibet", "Тяньцзинь": "Tianjin", "Фуцзянь": "Fujian", "Хайнань": "Hainan", "Хубэй": "Hubei", "Хунань": "Hunan", "Хэбэй": "Hebei", "Хэйлунцзян": "Heilongjiang", "Хэнань": "Henan", "Цзянси": "Jiangxi", "Цзянсу": "Jiangsu", "Цинхай": "Qinghai", "Чжэцзян": "Zhejiang", "Чунцин": "Chongqing", "Шанхай": "Shanghai", "Шаньдун": "Shandong", "Шаньси": "Shanxi", "Шэньси": "Shaanxi", "Юньнань": "Yunnan" }, "zh": { "Адыгея": "阿迪格", "Алтайский край": "阿尔泰边疆区", "Амурская область": "阿穆尔州", "Архангельская область": "阿尔汉格尔斯克州", "Астраханская область": "阿斯特拉罕州", "Белгородская область": "别尔哥罗德州", "Брянская область": "布良斯克州", "Бурятия": "布里亚特", "Владимирская область": "弗拉基米尔州", "Волгоградская область": "伏尔加格勒州", "Вологодская область": "沃洛格达州", "Воронежская область": "沃罗涅日州", "Дагестан": "达吉斯坦", "Донецкая Народная Республика": "顿涅茨克人民共和国", "Еврейская автономная область": "犹太自治州", "Забайкальский край": "外贝加尔边疆区", "Запорожская область": "扎波罗热州", "Ивановская область": "伊万诺沃州", "Ингушетия": "印古什", "Иркутская область": "伊尔库茨克州", "Кабардино-Балкария": "卡巴尔达-巴尔卡尔", "Калининградская область": "加里宁格勒州", "Калмыкия": "卡尔梅克", "Калужская область": "卡卢加州", "Камчатский край": "堪察加边疆区", "Карачаево-Черкесия": "卡拉恰伊-切尔克斯", "Карелия": "卡累利阿", "Кемеровская область": "克麦罗沃州", "Кировская область": "基洛夫州", "Костромская область": "科斯特罗马州", "Краснодарский край": "克拉斯诺达尔边疆区", "Красноярский край": "克拉斯诺亚尔斯克边疆区", "Курганская область": "库尔干州", "Курская область": "库尔斯克州", "Ленинградская область": "列宁格勒州", "Липецкая область": "利佩茨克州", "Луганская Народная Республика": "卢甘斯克人民共和国", "Магаданская область": "马加丹州", "Марий Эл": "马里埃尔", "Мордовия": "莫尔多瓦", "Москва": "莫斯科", "Московская область": "莫斯科州", "Мурманская область": "摩尔曼斯克州", "Ненецкий автономный округ": "涅涅茨自治区", "Нижегородская область": "下诺夫哥罗德州", "Новгородская область": "诺夫哥罗德州", "Новосибирская область": "新西伯利亚州", "Омская область": "鄂木斯克州", "Оренбургская область": "奥伦堡州", "Орловская область": "奥廖尔州", "Пензенская область": "奔萨州", "Пермский край": "彼尔姆边疆区", "Приморский край": "滨海边疆区", "Псковская область": "普斯科夫州", "Республика Алтай": "阿尔泰共和国", "Республика Башкортостан": "巴什科尔托斯坦", "Республика Коми": "科米共和国", "Республика Крым": "克里米亚共和国", "Республика Северная Осетия-Алания": "北奥塞梯-阿兰", "Ростовская область": "罗斯托夫州", "Рязанская область": "梁赞州", "Самарская область": "萨马拉州", "Санкт-Петербург": "圣彼得堡", "Саратовская область": "萨拉托夫州", "Сахалинская область": "萨哈林州", "Свердловская область": "斯维尔德洛夫斯克州", "Севастополь": "塞瓦斯托波尔", "Смоленская область": "斯摩棱斯克州", "Ставропольский край": "斯塔夫罗波尔边疆区", "Тамбовская область": "坦波夫州", "Татарстан": "鞑靼斯坦", "Тверская область": "特维尔州", "Томская область": "托木斯克州", "Тульская область": "图拉州", "Тыва": "图瓦", "Тюменская область": "秋明州", "Удмуртия": "乌德穆尔特", "Ульяновская область": "乌里扬诺夫斯克州", "Хабаровский край": "哈巴罗夫斯克边疆区", "Хакасия": "哈卡斯", "Ханты-Мансийский автономный округ — Югра": "汉特-曼西自治区—尤格拉", "Херсонская область": "赫尔松州", "Челябинская область": "车里雅宾斯克州", "Чечня": "车臣", "Чувашия": "楚瓦什", "Чукотский автономный округ": "楚科奇自治区", "Якутия": "雅库特", "Ямало-Ненецкий автономный округ": "亚马尔-涅涅茨自治区", "Ярославская область": "雅罗斯拉夫尔州", "Аньхой": "安徽", "Внутренняя Монголия": "内蒙古", "Ганьсу": "甘肃", "Гирин": "吉林", "Гуандун": "广东", "Гуанси-Чжуанский автономный район": "广西", "Гуйчжоу": "贵州", "Ляонин": "辽宁", "Нинся-Хуэйский автономный район": "宁夏", "Пекин": "北京", "Синьцзян-Уйгурский автономный район": "新疆", "Сычуань": "四川", "Тайвань": "台湾", "Тибетский автономный район": "西藏", "Тяньцзинь": "天津", "Фуцзянь": "福建", "Хайнань": "海南", "Хубэй": "湖北", "Хунань": "湖南", "Хэбэй": "河北", "Хэйлунцзян": "黑龙江", "Хэнань": "河南", "Цзянси": "江西", "Цзянсу": "江苏", "Цинхай": "青海", "Чжэцзян": "浙江", "Чунцин": "重庆", "Шанхай": "上海", "Шаньдун": "山东", "Шаньси": "山西", "Шэньси": "陕西", "Юньнань": "云南" } };
var LEGAL_I18N = { "ru": { "terms": "<p>Сервис «ТравелЕк» — личный дневник маршрутов: самолёт, поезд и автомобиль. Это не магазин и не платная услуга. Платы за вход нет.</p>\n      <h3>Аккаунт</h3>\n      <ul>\n        <li>Новый аккаунт создаёт только администратор и передаёт логин с паролем.</li>\n        <li>Нельзя входить в чужой дневник и передавать свой пароль другим людям.</li>\n        <li>Администратор может сменить пароль, ограничить доступ и удалить аккаунт.</li>\n      </ul>\n      <h3>Что вы добавляете</h3>\n      <ul>\n        <li>Маршруты, даты и отметки стран и регионов вы вносите сами. За их точность отвечаете вы.</li>\n        <li>Карта показывает границы в том виде, в каком они собраны для этого дневника. Это справочная схема, а не официальный документ.</li>\n        <li>Свои маршруты можно стереть двойным нажатием «Сбросить мои маршруты» в настройках.</li>\n      </ul>\n      <h3>Как есть</h3>\n      <p>Дневник даётся как есть. Администратор не обещает, что сервис будет работать без перерывов. Соглашение можно обновить: действующий текст открывается по ссылке в настройках и на экране входа. Вход с отмеченным согласием означает, что текст вам понятен и вы его принимаете.</p>", "privacy": "<p>Дневник обрабатывает только то, что нужно, чтобы пускать вас в свой аккаунт и показывать ваши маршруты. Рекламным сетям эти сведения не передаются.</p>\n      <h3>Какие данные</h3>\n      <ul>\n        <li>Логин, имя и хэш пароля.</li>\n        <li>Маршруты, отметки стран и регионов, статистика километров.</li>\n        <li>Технические записи в браузере: сессия входа и настройки карты.</li>\n      </ul>\n      <h3>Зачем и где лежат</h3>\n      <ul>\n        <li>Чтобы открыть ваш дневник и не смешивать его с чужим.</li>\n        <li>Копия хранится в браузере этого устройства и в общем хранилище дневников, чтобы тот же аккаунт открывался с другого устройства.</li>\n        <li>Администратор видит маршруты и сводную статистику аккаунтов, чтобы вести дневники и менять пароль, если вы попросите.</li>\n        <li>Пароль в открытом виде другим пользователям не показывается.</li>\n      </ul>\n      <h3>Срок и ваши права</h3>\n      <p>Данные хранятся, пока аккаунт нужен. Можно попросить администратора исправить имя, сменить пароль или удалить аккаунт вместе с маршрутами. Согласие даётся отметкой на экране входа. Если отозвать согласие, вход в дневник прекращается: без этих данных аккаунт не работает.</p>" }, "en": { "terms": "<p>Travelek is a personal diary of routes: plane, train and car. It is not a shop and not a paid service. Signing in is free.</p>\n<h3>Account</h3><ul>\n<li>Only the administrator creates a new account and gives out the username and password.</li>\n<li>Do not sign in to someone else's diary or give your password to other people.</li>\n<li>The administrator can change a password, limit access and delete an account.</li>\n</ul>\n<h3>What you add</h3><ul>\n<li>You enter routes, dates and country or region marks yourself. You are responsible for their accuracy.</li>\n<li>The map shows borders as they are drawn for this diary. It is a reference sketch, not an official document.</li>\n<li>You can erase your routes by double-tapping “Reset my routes” in settings.</li>\n</ul>\n<h3>As is</h3>\n<p>The diary is provided as is. The administrator does not promise uninterrupted service. The terms can be updated: the current text opens from settings and from the sign-in screen. Signing in with the box checked means you understand and accept the text.</p>", "privacy": "<p>The diary processes only what it needs to let you into your account and show your routes. This information is not sent to advertising networks.</p>\n<h3>Which data</h3><ul>\n<li>Username, name and a hash of the password.</li>\n<li>Routes, country and region marks, kilometre statistics.</li>\n<li>Technical notes in the browser: the sign-in session and map settings.</li>\n</ul>\n<h3>Why and where</h3><ul>\n<li>So your diary opens and is not mixed with someone else's.</li>\n<li>A copy is kept in this device's browser and in the shared diary storage, so the same account opens on another device.</li>\n<li>The administrator sees routes and summary statistics in order to run the diaries and change a password if you ask.</li>\n<li>The password is not shown in clear text to other users.</li>\n</ul>\n<h3>How long, and your rights</h3>\n<p>Data is kept while the account is needed. You can ask the administrator to correct the name, change the password or delete the account together with the routes. Consent is the tick on the sign-in screen. If you withdraw consent, you can no longer sign in: the account does not work without this data.</p>" }, "zh": { "terms": "<p>「旅行日记」是个人路线日记：飞机、火车和汽车。不是商店，也不是付费服务。登录不收费。</p>\n<h3>账户</h3><ul>\n<li>新账户只能由管理员创建，并由管理员把登录名和密码交给您。</li>\n<li>不能进入别人的日记，也不能把自己的密码交给别人。</li>\n<li>管理员可以修改密码、限制访问和删除账户。</li>\n</ul>\n<h3>您添加的内容</h3><ul>\n<li>路线、日期以及国家和地标记由您自己填写。内容是否准确由您负责。</li>\n<li>地图上的边界是为本日记整理的示意图，不是官方文件。</li>\n<li>可以在设置里对「清除我的路线」连点两次，删掉自己的路线。</li>\n</ul>\n<h3>按现状提供</h3>\n<p>日记按现状提供。管理员不保证服务从不中断。协议可以更新：现行文本在设置和登录页打开。勾选同意后登录，即表示您理解并接受该文本。</p>", "privacy": "<p>日记只处理让您进入自己的账户并显示路线所需要的信息。这些信息不会交给广告网络。</p>\n<h3>哪些数据</h3><ul>\n<li>登录名、名字和密码的哈希。</li>\n<li>路线、国家和地标记、公里统计。</li>\n<li>浏览器里的技术记录：登录会话和地图设置。</li>\n</ul>\n<h3>为什么、放在哪里</h3><ul>\n<li>为了打开您的日记，并且不和别人的混在一起。</li>\n<li>一份保存在这台设备的浏览器里，一份保存在日记的共享存储里，这样同一账户可以在另一台设备上打开。</li>\n<li>管理员能看到路线和汇总统计，以便管理日记，并在您要求时修改密码。</li>\n<li>密码不会以明文显示给其他用户。</li>\n</ul>\n<h3>保存多久，以及您的权利</h3>\n<p>在账户还需要时保存数据。您可以请管理员更正名字、修改密码，或连同路线一起删除账户。同意是登录页上的勾选。如果撤回同意，就不能再登录：没有这些数据，账户无法工作。</p>" } };
Object.assign(UI.en, {
    "Путь не подтверждён": "Path unverified", "Свернуть": "Minimize", "Развернуть": "Maximize", "Восстановить": "Restore", "Поездка": "Trip",
    "Открыть поездку": "Open trip", "Без дат": "No dates", "В планах": "Planned", "Дни": "Days",
    "Редактировать": "Edit", "Добавить маршрут": "Add route", "Изменить поездку": "Edit trip",
    "На карте": "Show on map", "Без данных о расстоянии": "Distance unavailable",
    "Время в полёте": "Flight time", "История поездки": "Trip history", "Пунктов": "Stops",
    "Страны и регионы": "Countries and regions", "ч": "h", "мин": "min", "км": "km"
});
Object.assign(UI.zh, {
    "Путь не подтверждён": "路线未确认", "Свернуть": "最小化", "Развернуть": "最大化", "Восстановить": "还原", "Поездка": "行程",
    "Открыть поездку": "查看行程", "Без дат": "日期未定", "В планах": "计划中", "Дни": "天数",
    "Редактировать": "编辑", "Добавить маршрут": "添加路线", "Изменить поездку": "编辑行程",
    "На карте": "在地图上查看", "Без данных о расстоянии": "距离未知",
    "Время в полёте": "飞行时间", "История поездки": "行程记录", "Пунктов": "地点",
    "Страны и регионы": "国家和地区", "ч": "小时", "мин": "分钟", "км": "公里"
});
export function t(s) {
    var lang = currentLang();
    if (!s || lang === "ru")
        return s || "";
    var pack = UI[lang];
    return (pack && pack[s] != null) ? pack[s] : s;
}
UI.en["Все годы"] = "All years";
UI.zh["Все годы"] = "全部年份";
UI.en["Все"] = "All";
UI.zh["Все"] = "全部";
UI.en["Город или страна…"] = "City or country…";
UI.zh["Город или страна…"] = "城市或国家…";
UI.en["Проверяем…"] = "Checking…";
UI.zh["Проверяем…"] = "正在核对…";
UI.en["Считаем страны по маршрутам…"] = "Counting countries from routes…";
UI.zh["Считаем страны по маршрутам…"] = "正在按路线统计国家…";
UI.en["Показать поездку"] = "Play the trips";
UI.zh["Показать поездку"] = "播放行程";
UI.en["Стоп"] = "Stop";
UI.zh["Стоп"] = "停止";
UI.en["Убрать"] = "Hide";
UI.zh["Убрать"] = "关闭";
UI.en["Сейчас в пути"] = "On the way";
UI.zh["Сейчас в пути"] = "正在途中";
UI.en["Железнодорожный путь не подтверждён"] = "no through railway";
UI.zh["Железнодорожный путь не подтверждён"] = "没有直达铁路";
UI.en["Автомобильный путь не подтверждён"] = "no through road";
UI.zh["Автомобильный путь не подтверждён"] = "没有直达公路";
UI.en["регионов"] = "regions";
UI.zh["регионов"] = "个地区";
UI.en["Смотреть далее"] = "See more";
UI.zh["Смотреть далее"] = "查看更多";
UI.en["Смотреть все"] = "See all";
UI.zh["Смотреть все"] = "查看全部";
UI.en["Смотреть еще"] = "See more";
UI.zh["Смотреть еще"] = "查看更多";
UI.en["Вне поездок"] = "Outside trips";
UI.zh["Вне поездок"] = "行程之外";
UI.en["Укажите маршрут"] = "Add a route";
UI.zh["Укажите маршрут"] = "填写路线";
UI.en["Укажите страну"] = "Add a country";
UI.zh["Укажите страну"] = "填写国家";
UI.en["Добавить поездку"] = "Add a trip";
UI.zh["Добавить поездку"] = "添加行程";
UI.en["Пока нет поездок"] = "No trips yet";
UI.zh["Пока нет поездок"] = "还没有行程";
UI.en["Добавьте первый маршрут — самолёт, поезд или авто."] = "Add the first route: a flight, a train or a drive.";
UI.zh["Добавьте первый маршрут — самолёт, поезд или авто."] = "添加第一条路线：飞机、火车或汽车。";
UI.en["Добавить первую поездку"] = "Add the first trip";
UI.zh["Добавить первую поездку"] = "添加第一次行程";
UI.en["Служебные настройки"] = "Service settings";
UI.zh["Служебные настройки"] = "服务设置";
UI.en["Ключ AeroDataBox"] = "AeroDataBox key";
UI.zh["Ключ AeroDataBox"] = "AeroDataBox 密钥";
UI.en["Если пусто, берутся ключи сервера. Запасные: AERODATABOX_KEY_2 и AERODATABOX_KEY_3."] = "If empty, the server keys are used. Spare keys: AERODATABOX_KEY_2 and AERODATABOX_KEY_3.";
UI.zh["Если пусто, берутся ключи сервера. Запасные: AERODATABOX_KEY_2 и AERODATABOX_KEY_3."] = "留空则使用服务器密钥。备用：AERODATABOX_KEY_2 和 AERODATABOX_KEY_3。";
UI.en["Назад"] = "Back";
UI.zh["Назад"] = "返回";
UI.en["Далее"] = "Next";
UI.zh["Далее"] = "下一步";
UI.en["Маршрут"] = "Route";
UI.zh["Маршрут"] = "路线";
UI.en["Когда"] = "When";
UI.zh["Когда"] = "时间";
UI.en["Итог"] = "Summary";
UI.zh["Итог"] = "汇总";
UI.en["Номер рейса"] = "Flight number";
UI.zh["Номер рейса"] = "航班号";
UI.en["Рейсы на эту дату"] = "Flights on this date";
UI.zh["Рейсы на эту дату"] = "这一天的航班";
UI.en["Ищем…"] = "Searching…";
UI.zh["Ищем…"] = "正在查找…";
UI.en["Добавить ещё один маршрут в поездку"] = "Add another route to this trip";
UI.zh["Добавить ещё один маршрут в поездку"] = "再添加一条路线";
UI.en["В обе стороны"] = "Both ways";
UI.zh["В обе стороны"] = "往返";
UI.en["Точка на карте"] = "Point on the map";
UI.zh["Точка на карте"] = "地图上的点";
UI.en["Укажите дату обратно"] = "Enter the return date";
UI.zh["Укажите дату обратно"] = "请填写返程日期";
UI.en["Первая поездка"] = "First trip";
UI.zh["Первая поездка"] = "第一次行程";
UI.en["Первый самолёт"] = "First flight";
UI.zh["Первый самолёт"] = "第一次飞行";
UI.en["Первый поезд"] = "First train";
UI.zh["Первый поезд"] = "第一次火车";
UI.en["5 стран"] = "5 countries";
UI.zh["5 стран"] = "5 个国家";
UI.en["10 стран"] = "10 countries";
UI.zh["10 стран"] = "10 个国家";
UI.en["20 городов"] = "20 cities";
UI.zh["20 городов"] = "20 座城市";
UI.en["Разные годы"] = "Several years";
UI.zh["Разные годы"] = "不同年份";
UI.en["Добавить маршрут"] = "Add route";
UI.zh["Добавить маршрут"] = "添加路线";
UI.en["Добавить маршрут в поездку"] = "Add route to trip";
UI.zh["Добавить маршрут в поездку"] = "把路线加入行程";
UI.en["Найти рейс"] = "Find flight";
UI.zh["Найти рейс"] = "查找航班";
UI.en["Маршруты"] = "Routes";
UI.zh["Маршруты"] = "路线";
UI.en["Страны"] = "Countries";
UI.zh["Страны"] = "国家";
UI.en["Откуда"] = "From";
UI.zh["Откуда"] = "出发";
UI.en["Куда"] = "To";
UI.zh["Куда"] = "到达";
UI.en["Прошлые"] = "Past";
UI.zh["Прошлые"] = "过去";
UI.en["Поездки"] = "Trips";
UI.zh["Поездки"] = "行程";
UI.en["Поездка"] = "Trip";
UI.zh["Поездка"] = "行程";
UI.en["Новая поездка"] = "New trip";
UI.zh["Новая поездка"] = "新行程";
UI.en["Название поездки"] = "Trip name";
UI.zh["Название поездки"] = "行程名称";
UI.en["Страны"] = "Countries";
UI.zh["Страны"] = "国家";
UI.en["Регионы"] = "Regions";
UI.zh["Регионы"] = "地区";
UI.en["Маршруты"] = "Routes";
UI.zh["Маршруты"] = "路线";
UI.en["Поездок пока нет"] = "No trips yet";
UI.zh["Поездок пока нет"] = "还没有行程";
UI.en["Удалить поездку"] = "Delete trip";
UI.zh["Удалить поездку"] = "删除行程";
UI.en["Отметьте страну, регион или маршрут"] = "Pick a country, a region or a route";
UI.zh["Отметьте страну, регион или маршрут"] = "请选择国家、地区或路线";
UI.en["Нет предстоящих маршрутов. Откройте «Прошлые» или добавьте новый."] = "No upcoming routes. Open Past or add one.";
UI.zh["Нет предстоящих маршрутов. Откройте «Прошлые» или добавьте новый."] = "没有即将出发的路线。打开「过去」或添加一条。";
UI.en["В прошлых пока пусто"] = "Nothing in the past yet";
UI.zh["В прошлых пока пусто"] = "过去里还是空的";
UI.en["Укажите откуда, куда и дату"] = "Enter the origin, destination and date";
UI.zh["Укажите откуда, куда и дату"] = "请填写出发地、目的地和日期";
UI.en["Укажите город из списка или точку на карте."] = "Pick a city from the list or a point on the map.";
UI.zh["Укажите город из списка или точку на карте."] = "请从列表选城市，或在地图上选点。";
UI.en["Точка не найдена. Выберите из подсказок при вводе."] = "Place not found. Choose one of the suggestions.";
UI.zh["Точка не найдена. Выберите из подсказок при вводе."] = "没有找到地点。请从提示中选择。";
UI.en["Нужны аэропорты с кодом IATA из подсказок."] = "Choose airports with an IATA code from the suggestions.";
UI.zh["Нужны аэропорты с кодом IATA из подсказок."] = "请从提示中选择带 IATA 代码的机场。";
UI.en["Один и тот же аэропорт"] = "That is the same airport";
UI.zh["Один и тот же аэропорт"] = "这是同一个机场";
UI.en["Между аэропортами Москвы регулярных пассажирских рейсов нет — это трансфер, не перелёт."] = "There is no scheduled flight between Moscow airports. That is a transfer, not a flight.";
UI.zh["Между аэропортами Москвы регулярных пассажирских рейсов нет — это трансфер, не перелёт."] = "莫斯科机场之间没有定期航班，这是换乘，不是飞行。";
UI.en["Между аэропортами одного города пассажирских рейсов нет (трансфер)."] = "There is no passenger flight between airports of the same city (transfer).";
UI.zh["Между аэропортами одного города пассажирских рейсов нет (трансфер)."] = "同一城市的机场之间没有客运航班（换乘）。";
UI.en["В базе нет такого рейса. Сохранить как свой маршрут?"] = "This flight is not in the database. Save it as your own route?";
UI.zh["В базе нет такого рейса. Сохранить как свой маршрут?"] = "数据库里没有这个航班。仍要保存为自己的路线吗？";
UI.en["Нет пути в ЖД-сети приложения. Сохранить свой маршрут?"] = "No railway in the app network. Save your own route?";
UI.zh["Нет пути в ЖД-сети приложения. Сохранить свой маршрут?"] = "应用的铁路网里没有这条线。仍要保存吗？";
UI.en["Между этими пунктами нет круглогодичной автодороги (изолированный район)."] = "There is no year-round road between these places.";
UI.zh["Между этими пунктами нет круглогодичной автодороги (изолированный район)."] = "这两地之间没有全年通车的公路。";
UI.en["Откуда: выберите аэропорт из списка"] = "From: choose an airport from the list";
UI.zh["Откуда: выберите аэропорт из списка"] = "出发：请从列表选择机场";
UI.en["Куда: выберите аэропорт из списка"] = "To: choose an airport from the list";
UI.zh["Куда: выберите аэропорт из списка"] = "到达：请从列表选择机场";
UI.en["Откуда: выберите вокзал/станцию из списка"] = "From: choose a station from the list";
UI.zh["Откуда: выберите вокзал/станцию из списка"] = "出发：请从列表选择车站";
UI.en["Куда: выберите вокзал/станцию из списка"] = "To: choose a station from the list";
UI.zh["Куда: выберите вокзал/станцию из списка"] = "到达：请从列表选择车站";
UI.en["Откуда: выберите город из списка"] = "From: choose a city from the list";
UI.zh["Откуда: выберите город из списка"] = "出发：请从列表选择城市";
UI.en["Куда: выберите город из списка"] = "To: choose a city from the list";
UI.zh["Куда: выберите город из списка"] = "到达：请从列表选择城市";
UI.en["Удалить маршрут?"] = "Delete this route?";
UI.zh["Удалить маршрут?"] = "删除这条路线？";
UI.en["Обрезка слишком большая"] = "The trim is too large";
UI.zh["Обрезка слишком большая"] = "裁剪太多了";
UI.en["Все маршруты"] = "All routes";
UI.zh["Все маршруты"] = "全部路线";
UI.en["Приблизить"] = "Zoom in";
UI.zh["Приблизить"] = "放大";
UI.en["Отдалить"] = "Zoom out";
UI.zh["Отдалить"] = "缩小";
UI.en["Скрыть"] = "Hide";
UI.zh["Скрыть"] = "隐藏";
UI.en["Ищем реальные рейсы…"] = "Looking up real flights…";
UI.zh["Ищем реальные рейсы…"] = "正在查找真实航班…";
UI.en["Укажите аэропорты — затем «Рейсы на эту дату»"] = "Enter the airports, then “Flights on this date”.";
UI.zh["Укажите аэропорты — затем «Рейсы на эту дату»"] = "填写机场，然后点「这一天的航班」。";
UI.en["Укажите дату и нажмите «Рейсы на эту дату»"] = "Pick a date and tap “Flights on this date”.";
UI.zh["Укажите дату и нажмите «Рейсы на эту дату»"] = "选择日期并点击「这一天的航班」。";
UI.en["Нажмите «Рейсы на эту дату»"] = "Tap “Flights on this date”.";
UI.zh["Нажмите «Рейсы на эту дату»"] = "点击「这一天的航班」。";
UI.en["Поезд / номер"] = "Train / number";
UI.zh["Поезд / номер"] = "火车 / 车次";
UI.en["Изменить"] = "Edit";
UI.zh["Изменить"] = "编辑";
UI.en["Удалить"] = "Delete";
UI.zh["Удалить"] = "删除";
UI.en["Нажмите крестик, чтобы убрать страну или регион из посещённых."] = "Tap the cross to remove a country or region.";
UI.zh["Нажмите крестик, чтобы убрать страну или регион из посещённых."] = "点叉号即可从已访问中移除国家或地区。";
Object.assign(UI.en, { "Моя карта": "My map", "Страны": "Countries", "Маршруты": "Routes", "Дневник": "Diary", "Статистика": "Statistics", "Профиль": "Profile", "Предстоящие": "Upcoming", "Аккаунт": "Account" });
Object.assign(UI.zh, { "Моя карта": "我的地图", "Страны": "国家", "Маршруты": "路线", "Дневник": "日记", "Статистика": "统计", "Профиль": "个人资料", "Предстоящие": "即将出行", "Аккаунт": "账号" });
function regionLabel(name) {
    var lang = currentLang();
    if (!name || lang === "ru")
        return name || "";
    var pack = REGIONS[lang];
    return (pack && pack[name]) || name;
}
export function countryLabel(c) {
    if (!c)
        return "";
    var lang = currentLang();
    if (lang === "ru")
        return c.n || c.i || "";
    var fix = { AB: { en: "Abkhazia", zh: "阿布哈兹" }, OS: { en: "South Ossetia", zh: "南奥塞梯" } };
    if (fix[c.i] && fix[c.i][lang])
        return fix[c.i][lang];
    try {
        var dn = new Intl.DisplayNames([lang === "zh" ? "zh-CN" : lang], { type: "region" });
        var name = dn.of(c.i);
        if (name && name !== c.i)
            return name;
    }
    catch (e) { }
    return c.n || c.i || "";
}
export function ofCount(got, total, noun) {
    var lang = currentLang();
    if (lang === "en")
        return got + " of " + total + " " + noun;
    if (lang === "zh")
        return got + "/" + total + " " + noun;
    return got + " из " + total + " " + noun;
}
function legalHtml(kind) {
    var lang = currentLang();
    if (!LEGAL_I18N)
        return "";
    var pack = LEGAL_I18N[lang] || LEGAL_I18N.ru;
    return (pack && pack[kind]) || (LEGAL_I18N.ru && LEGAL_I18N.ru[kind]) || "";
}
function applyI18n() {
    var nodes = document.querySelectorAll("[data-i18n]"), i, el, key, input;
    for (i = 0; i < nodes.length; i++) {
        el = nodes[i];
        key = el.getAttribute("data-i18n");
        if (!key)
            continue;
        if (el.hasAttribute("data-i18n-ph") || el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
            if (el.hasAttribute("data-i18n-ph"))
                el.placeholder = t(el.getAttribute("data-i18n-ph"));
            else if (el.getAttribute("placeholder"))
                el.placeholder = t(key);
        }
        if (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA")
            el.textContent = t(key);
    }
    document.querySelectorAll("[data-i18n-ph]").forEach(function (el) {
        el.placeholder = t(el.getAttribute("data-i18n-ph"));
    });
    document.querySelectorAll("[data-i18n-title]").forEach(function (el) {
        var s = t(el.getAttribute("data-i18n-title"));
        el.title = s;
        if (el.hasAttribute("aria-label"))
            el.setAttribute("aria-label", s);
    });
    document.querySelectorAll("[data-eye]").forEach(function (btn) {
        input = document.getElementById(btn.getAttribute("data-eye"));
        btn.textContent = (input && input.type === "text") ? t("Скрыть") : t("Показать");
    });
    var hint = document.getElementById("globe-hint");
    if (hint)
        hint.textContent = t("Тяните шар · +/− ближе");
    var sw = document.getElementById("map-switch");
    if (sw)
        sw.setAttribute("aria-label", t("Карта или глобус"));
    var terms = document.getElementById("legal-terms");
    var privacy = document.getElementById("legal-privacy");
    if (terms && legalHtml("terms"))
        terms.innerHTML = legalHtml("terms");
    if (privacy && legalHtml("privacy"))
        privacy.innerHTML = legalHtml("privacy");
    var lang = currentLang();
    document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
}
export function currentLang() {
    try {
        var l = localStorage.getItem("travelek-lang") || "ru";
        return (l === "en" || l === "zh") ? l : "ru";
    }
    catch (e) {
        return "ru";
    }
}
function labelText(c) {
    var lang = currentLang();
    return (c && (c[lang] || c.ru || c.en || c.zh || c.name)) || "";
}
function escLabel(s) {
    return String(s || "").replace(/[&<>"]/g, function (ch) {
        if (ch === "&")
            return "\u0026amp;";
        if (ch === "<")
            return "\u0026lt;";
        if (ch === ">")
            return "\u0026gt;";
        return "\u0026quot;";
    });
}
function syncLangButtons() {
    var lang = currentLang();
    var buttons = document.querySelectorAll("#lang-switch button");
    for (var i = 0; i < buttons.length; i++)
        buttons[i].classList.toggle("on", buttons[i].getAttribute("data-lang") === lang);
}
function setLang(lang) {
    if (lang !== "ru" && lang !== "en" && lang !== "zh")
        lang = "ru";
    try {
        localStorage.setItem("travelek-lang", lang);
    }
    catch (e) { }
    syncLangButtons();
    applyI18n();
    if (typeof updateLabels === "function")
        updateLabels();
    if (typeof render === "function")
        render();
    if (typeof renderCountryUi === "function")
        renderCountryUi();
    if (typeof drawCityLabels === "function")
        drawCityLabels();
    if (window.__fillAccount && document.getElementById("account-panel") && document.getElementById("account-panel").classList.contains("on")) {
        try {
            window.__fillAccount();
        }
        catch (e) { }
    }
}
// The catalogue is ordered by prominence. Keep only the best candidates
// per geographic cell, then test actual screen rectangles for collisions.
const cityGrid = new Map();
let indexedCities;
function nearbyLabels(z, b) {
    const list = (PLACE_LABELS || []).slice();
    if (z >= 4)
        for (const c of CITIES)
            list.push({ lat: c.lat, lng: c.lng, ru: c.n, k: 3 });
    if (z < 4.6 || !WORLD.ready || !WORLD.cities)
        return list;
    const rows = WORLD.cities;
    if (indexedCities !== rows) {
        cityGrid.clear();
        rows.forEach((row, i) => {
            const key = Math.floor(row[1]) * 360 + Math.floor(row[2]);
            let cell = cityGrid.get(key);
            if (!cell)
                cityGrid.set(key, cell = []);
            if (cell.length < 32)
                cell.push(i);
        });
        indexedCities = rows;
    }
    const cap = z < 5.7 ? 1 : z < 7 ? 3 : z < 8 ? 8 : 24;
    for (let y = Math.max(-90, Math.floor(b.getSouth())); y <= Math.min(89, b.getNorth()); y++) {
        for (let x = Math.max(-180, Math.floor(b.getWest())); x <= Math.min(179, b.getEast()); x++) {
            const cell = cityGrid.get(y * 360 + x);
            if (!cell)
                continue;
            for (let j = 0; j < Math.min(cap, cell.length); j++) {
                const i = cell[j], row = rows[i];
                list.push({ lat: row[1], lng: row[2], en: row[0], ru: (row[3] || row[0]).split("|")[0], k: 4 + i / 100000 });
            }
        }
    }
    return list;
}
function drawCityLabels() {
    if (!labelsLayer || !map)
        return;
    labelsLayer.clearLayers();
    var z = map.getZoom();
    if (z >= 4.6 && !WORLD.ready)
        loadWorldPlaces();
    var b = map.getBounds();
    var list = nearbyLabels(z, b);
    if (!list.length)
        return;
    var center = map.getCenter();
    var ranked = [], i, c, dist;
    for (i = 0; i < list.length; i++) {
        c = list[i];
        if (!c || c.lat == null || c.lng == null || (c.k >= 4 && !b.contains([+c.lat, +c.lng])))
            continue;
        if (z < 2.8 && c.k > 0 || z < 3.6 && c.k > 1)
            continue;
        dist = (c.lat - center.lat) * (c.lat - center.lat) + (c.lng - center.lng) * (c.lng - center.lng);
        if (z < 4)
            dist = i;
        ranked.push({ c: c, tier: c.k || 0, dist: dist });
    }
    ranked.sort(function (a, d) {
        if (a.tier !== d.tier)
            return a.tier - d.tier;
        return a.dist - d.dist;
    });
    // Test in screen pixels so names stay apart on the globe and at high latitudes.
    var viewport = map.getSize(), frame = document.getElementById("map").getBoundingClientRect();
    var occupied = [];
    document.querySelectorAll("#dock,#upcoming,.zoom,.map-find,#mode-filter").forEach(function (control) {
        var r = control.getBoundingClientRect();
        if (r.width && r.height)
            occupied.push({ x0: r.left - frame.left, x1: r.right - frame.left, y0: r.top - frame.top, y1: r.bottom - frame.top });
    });
    var measure = document.createElement("canvas").getContext("2d");
    var font = "650 12px Manrope,sans-serif";
    measure.font = font;
    var maxLabels = Math.min(65, Math.max(7, Math.round(viewport.x * viewport.y / (z < 3 ? 43000 : z < 5 ? 24000 : 15000))));
    const usedNames = new Set();
    const cells = new Set();
    var n = 0, name;
    for (i = 0; i < ranked.length && n < maxLabels; i++) {
        c = ranked[i].c;
        var pt = map.latLngToContainerPoint([+c.lat, +c.lng]);
        if (pt.hidden)
            continue;
        const cell = Math.floor(pt.x / (z < 4 ? 134 : 83)) + ":" + Math.floor(pt.y / (z < 4 ? 94 : 51));
        if (cells.has(cell))
            continue;
        name = labelText(c);
        if (!name || usedNames.has(name) || /^(gorod|rayon|okrug|городской округ) /i.test(name))
            continue;
        var half = measure.measureText(name).width / 2 + (z < 5 ? 18 : 11);
        var x0 = pt.x - half, x1 = pt.x + half, y0 = pt.y - 24, y1 = pt.y + 9;
        if (x0 < 0 || y0 < 0 || x1 > viewport.x || y1 > viewport.y)
            continue;
        if (occupied.some(function (r) { return x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0; }))
            continue;
        usedNames.add(name);
        cells.add(cell);
        occupied.push({ x0: x0, x1: x1, y0: y0, y1: y1 });
        map.pin([+c.lat, +c.lng], { interactive: false, keyboard: false, icon: map.htmlIcon({
                className: "city-lbl", labelWidth: half,
                html: '<span class="atlas-city ' + (c.k < 2 ? 'major' : '') + '">' + escLabel(name) + '</span>',
                iconSize: [0, 0], iconAnchor: [0, 0]
            }) }).addTo(labelsLayer);
        n++;
    }
}
function applyTheme(pref) {
    var mode = pref === "light" || pref === "dark" || pref === "system" ? pref : "dark";
    try {
        localStorage.setItem("travelek-theme-pref", mode);
    }
    catch (e) { }
    document.querySelectorAll("[id^=set-theme-]").forEach(b => b.setAttribute("aria-pressed", String(b.id === "set-theme-" + mode)));
    var theme = mode === "system" ? (window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : mode;
    document.documentElement.setAttribute("data-theme", theme);
    try {
        localStorage.setItem("travelek-theme", theme);
    }
    catch (e) { }
    scheduleCloudSave();
    var themeBtn = document.getElementById("theme-btn");
    if (themeBtn)
        themeBtn.textContent = theme === "light" ? "☀️" : "🌙";
    if (!(map && map._isAtlas)) {
        if (baseLayer)
            map.removeLayer(baseLayer);
        baseLayer = makeBase().addTo(map);
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta)
        meta.setAttribute("content", theme === "light" ? "#f4f5f7" : "#12151f");
    if (typeof render === "function")
        render();
    if (typeof updateNightLayer === "function")
        updateNightLayer();
    if (typeof updateLiveTrip === "function")
        updateLiveTrip();
}
function pluralRu(n, one, few, many) {
    n = Math.abs(parseInt(n, 10) || 0) % 100;
    var n1 = n % 10;
    if (n > 10 && n < 20)
        return many;
    if (n1 > 1 && n1 < 5)
        return few;
    if (n1 === 1)
        return one;
    return many;
}
function wordDays(n) {
    n = Math.round(n);
    var lang = currentLang();
    if (lang === "en")
        return n + " " + (n === 1 ? "day" : "days");
    if (lang === "zh")
        return n + " 天";
    return n + " " + pluralRu(n, "день", "дня", "дней");
}
function wordHours(n) {
    n = Math.round(n);
    var lang = currentLang();
    if (lang === "en")
        return n + " " + (n === 1 ? "hour" : "hours");
    if (lang === "zh")
        return n + " 小时";
    return n + " " + pluralRu(n, "час", "часа", "часов");
}
function formatTripDuration(r, km) {
    if (r.duration && String(r.duration).trim())
        return String(r.duration).trim();
    km = km || 0;
    if (km <= 0)
        return "";
    var speed = 60;
    if (r.mode === "plane")
        speed = 750;
    else if (r.mode === "train")
        speed = 90;
    else if (r.mode === "car")
        speed = 70;
    else if (r.mode === "ship")
        speed = 25;
    else if (r.mode === "walk")
        speed = 5;
    else if (r.mode === "bike")
        speed = 15;
    var hours = km / speed;
    if (hours < 0.75) {
        var mins = Math.max(1, Math.round(hours * 60));
        var lang = currentLang();
        if (lang === "en")
            return mins + " min";
        if (lang === "zh")
            return mins + " 分钟";
        return mins + " мин";
    }
    if (hours < 24)
        return wordHours(Math.max(1, Math.round(hours)));
    return wordDays(Math.max(1, Math.round(hours / 24)));
}
function isCoordLabel(s) {
    return /точка\s*-?\d/i.test(String(s || "")) || /^-?\d+\.?\d*\s*,\s*-?\d+\.?\d*$/.test(String(s || "").trim());
}
function nearestCityName(lat, lng, maxKm) {
    maxKm = maxKm || 80;
    if (typeof CITIES === "undefined" || !CITIES.length)
        return null;
    var best = null, bd = maxKm, i, d;
    for (i = 0; i < CITIES.length; i++) {
        d = hav({ lat: lat, lng: lng }, CITIES[i]);
        if (d < bd) {
            bd = d;
            best = CITIES[i].n;
        }
    }
    return best;
}
export function shortPlaceLabel(label, lat, lng) {
    if (!label)
        return label;
    if (!isCoordLabel(label))
        return typeof shownPlace === "function" ? shownPlace(label) : label;
    var la = lat, ln = lng;
    if (la == null || ln == null) {
        var m = String(label).match(/(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)/);
        if (m) {
            la = parseFloat(m[1]);
            ln = parseFloat(m[2]);
        }
    }
    if (la == null || isNaN(la))
        return label;
    var name = nearestCityName(la, ln, 80);
    if (name)
        return "≈ " + name;
    return label;
}
function wordReis(n) { return n + " " + pluralRu(n, "рейс", "рейса", "рейсов"); }
function wordMarsh(n) { return n + " " + pluralRu(n, "маршрут", "маршрута", "маршрутов"); }
function filtered() {
    if (selectedTripId) {
        const tp = loadTrips().find(t => t.id === selectedTripId);
        if (tp)
            return filterRoutes(tripRoutesFor(tp, null), "all", { mode: modeFilter });
        selectedTripId = null;
    }
    return filterRoutes(ROUTES, activeTab, { year: yearFilter, mode: modeFilter });
}
function routeRepeatKey(r) {
    function endpoint(code, name) {
        return String(code || name || "").trim().toLowerCase().replace(/\s+/g, " ");
    }
    var a = endpoint(r.fromCode, r.from), b = endpoint(r.toCode, r.to);
    if ((!a || !b) && r.coords && r.coords.length >= 2) {
        var p = r.coords[0], q = r.coords[r.coords.length - 1];
        a = [Number(p[0]).toFixed(2), Number(p[1]).toFixed(2)].join(",");
        b = [Number(q[0]).toFixed(2), Number(q[1]).toFixed(2)].join(",");
    }
    return r.mode + "|" + [a, b].sort().join(" ⇄ ");
}
export function render(opts) {
    if (activeTab === "trips")
        activeTab = "past";
    layer.clearLayers();
    var list = filtered(), kmP = 0, kmT = 0, kmC = 0, bounds = [];
    var kmW = 0, kmB = 0, kmS = 0, nP = 0, nT = 0, nC = 0, nW = 0, nB = 0, nS = 0;
    const statList = list;
    const geometry = new Map(list.map(r => [r, buildGeoSync(r)]));
    document.getElementById("exit-journey").hidden = !selectedTripId;
    statList.forEach(function (r) {
        var g = geometry.get(r);
        if (!g)
            return;
        if (r.mode === "plane") {
            kmP += g.km;
            nP++;
        }
        else if (r.mode === "car") {
            kmC += g.km;
            nC++;
        }
        else if (r.mode === "walk") {
            kmW += g.km;
            nW++;
        }
        else if (r.mode === "bike") {
            kmB += g.km;
            nB++;
        }
        else if (r.mode === "ship") {
            kmS += g.km;
            nS++;
        }
        else {
            kmT += g.km;
            nT++;
        }
    });
    document.getElementById("s-plane").textContent = Math.round(kmP).toLocaleString("ru-RU");
    document.getElementById("s-train").textContent = Math.round(kmT).toLocaleString("ru-RU");
    document.getElementById("s-car").textContent = Math.round(kmC).toLocaleString("ru-RU");
    var totalKm = Math.round(kmP + kmT + kmC + kmW + kmB + kmS);
    var sTotal = document.getElementById("s-total");
    if (sTotal)
        sTotal.textContent = totalKm.toLocaleString("ru-RU");
    var sTrips = document.getElementById("s-trips");
    if (sTrips)
        sTrips.textContent = String(typeof loadTrips === "function" ? loadTrips().length : 0);
    var sCountries = document.getElementById("s-countries");
    if (sCountries && typeof visited !== "undefined")
        sCountries.textContent = String(visited ? visited.length : 0);
    var sRoutes = document.getElementById("s-routes");
    if (sRoutes)
        sRoutes.textContent = String(ROUTES.length);
    var futN = ROUTES.filter(isFuture).length;
    var sFuture = document.getElementById("s-future");
    if (sFuture)
        sFuture.textContent = String(futN);
    if (window.__fillAccount && document.getElementById("account-panel") && document.getElementById("account-panel").classList.contains("on"))
        window.__fillAccount();
    var sw = document.getElementById("s-walk");
    if (sw)
        sw.textContent = Math.round(kmW).toLocaleString("ru-RU");
    var sb = document.getElementById("s-bike");
    if (sb)
        sb.textContent = Math.round(kmB).toLocaleString("ru-RU");
    var ss = document.getElementById("s-ship");
    if (ss)
        ss.textContent = Math.round(kmS).toLocaleString("ru-RU");
    var el;
    var subEl = document.getElementById("subtitle");
    if (subEl)
        subEl.textContent = (function () {
            var total = ROUTES.length, fut = futN;
            if (!total)
                return t("Нет маршрутов");
            var s = total + " " + t(total === 1 ? "маршрут" : "маршрутов");
            if (fut)
                s += " · " + fut + " " + t("предстоящих");
            return s;
        })();
    var routeCounts = {};
    ROUTES.forEach(function (r) { var k = routeRepeatKey(r); if (k && k !== " ⇄ ")
        routeCounts[k] = (routeCounts[k] || 0) + 1; });
    const pins = new Map();
    const colors = { plane: "#0062dc", train: "#643ccc", car: "#00805c", walk: "#087561", bike: "#087561", ship: "#006b99" };
    for (const r of list) {
        const g = geometry.get(r);
        const color = colors[r.mode] || colors.plane;
        const point = p => {
            if (!p)
                return;
            const lat = p.lat ?? p[0], lng = p.lng ?? p[1];
            if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
                return;
            pins.set(lat + "," + lng, { point: [lat, lng], color });
        };
        point(g?.a || place(r.from, r.fromCode));
        for (const wp of r.waypoints || [])
            point(wp);
        point(g?.b || place(r.to, r.toCode));
        if (!g?.coords || g.coords.length < 2)
            continue;
        const repeat = routeCounts[routeRepeatKey(r)] > 1;
        const weight = (repeat ? 4.6 : 2.9) + (selectedId === r.id ? .9 : 0);
        // Keep every network vertex. Sampling by index cuts across bends and bays.
        map.line(g.coords, { pane: "routePane", color, weight, opacity: 1,
            dashArray: isFuture(r) ? (repeat ? "10 9" : "8 7") : null, interactive: false }).addTo(layer);
        for (const c of g.coords)
            bounds.push(c);
    }
    for (const { point, color } of pins.values()) {
        bounds.push(point);
        map.dot(point, { pane: "routePane", radius: selectedTripId ? 5.3 : 4.3, color: "#fff", fillColor: color, weight: 2 }).addTo(layer);
        map.dot(point, { pane: "routePane", radius: 1.55, color: "#fff", fillColor: "#fff", weight: .5 }).addTo(layer);
    }
    if (typeof syncVisited === "function")
        syncVisited();
    if (typeof drawCountries === "function")
        drawCountries();
    try {
        layer.bringToFront();
        labelsLayer.bringToFront();
    }
    catch (e) { }
    if (globeOn && typeof scheduleGlobe === "function")
        scheduleGlobe();
    if (typeof renderCountryUi === "function")
        renderCountryUi();
    /* load real roads then re-render once */
    var jobs = [], seenJob = {};
    function addRoadJob(p, q) {
        if (!p || !q)
            return;
        var k = roadKey(p, q);
        if (seenJob[k] || roadCache[k])
            return;
        seenJob[k] = 1;
        jobs.push({ a: p, b: q });
    }
    list.forEach(function (r) {
        var g = geometry.get(r);
        if (!g)
            return;
        if (g.hops && g.hops.length)
            g.hops.forEach(function (h) { addRoadJob(h[0], h[1]); });
        else if (g.needRoad)
            addRoadJob(place(r.from, r.fromCode), place(r.to, r.toCode));
    });
    if (jobs.length) {
        var left = jobs.length;
        jobs.forEach(function (job) {
            roadQueue.push({ a: job.a, b: job.b, done: function () { if (--left <= 0)
                    render(); } });
        });
        pumpRoads();
    }
    var el = document.getElementById("list");
    if (document.body.dataset.section === "diary")
        paintSheetList(el, list);
    lastBounds = bounds;
    window.__mapInited = true;
    if (typeof buildYearFilter === "function")
        buildYearFilter();
    var yf = document.getElementById("year-filter");
    if (yf)
        yf.style.display = activeTab === "trips" ? "none" : "";
    var add2 = document.getElementById("add-btn-2");
    if (add2)
        add2.textContent = t("Добавить поездку");
    fillUpcoming(list, totalKm);
    if (workspace?.visible("stats")) {
        refillYears();
        fillAnalytics();
    }
    if (detailId && workspace?.visible("journey"))
        paintJourney();
}
function routesForSection(name) {
    var want = name === "map" ? "future" : (name === "diary" ? "past" : "");
    if (!want)
        return;
    var tabs = document.querySelectorAll(".tab"), i;
    for (i = 0; i < tabs.length; i++)
        tabs[i].classList.toggle("on", tabs[i].getAttribute("data-tab") === want);
    if (selectedTripId) {
        selectedTripId = null;
        stopTripPlay();
    }
    else if (activeTab === want) {
        if (want === "past")
            paintSheetList(document.getElementById("list"), filtered());
        return;
    }
    activeTab = want;
    selectedId = null;
    sheetMore.on = false;
    if (map && map.keepCamera)
        map.keepCamera(function () { render({ keepMap: true }); });
    else
        render({ keepMap: true });
}
window.__routesForSection = routesForSection;
function airRoutesFor(year, mode) {
    return (ROUTES || []).filter(function (r) {
        if (r.mode !== "plane")
            return false;
        if (year && String(r.date || "").slice(0, 4) !== year)
            return false;
        if (mode && mode !== "plane")
            return false;
        return true;
    });
}
function paintBadges(badges, modes, countries, cities) {
    var earned = {};
    badges.forEach(function (name) { earned[name] = 1; });
    var all = ["Первая поездка", "Первый самолёт", "Первый поезд", "5 стран", "10 стран", "20 городов", "Разные годы"];
    var bBox = document.getElementById("an-badges");
    var block = document.getElementById("an-badges-block");
    if (block)
        block.classList.remove("is-off");
    if (bBox)
        bBox.innerHTML = all.map(function (name) {
            return '<span class="an-chip' + (earned[name] ? "" : " off") + '">' + t(name) + "</span>";
        }).join("");
}
function fillAnalytics() {
    var cards = document.getElementById("an-cards");
    if (!cards)
        return;
    var fy = document.getElementById("an-year"), fm = document.getElementById("an-mode");
    var yf = fy ? fy.value : "", mf = fm ? fm.value : "";
    var past = (ROUTES || []).filter(function (r) {
        if (isFuture(r))
            return false;
        if (yf && String(r.date || "").slice(0, 4) !== yf)
            return false;
        if (mf && r.mode !== mf)
            return false;
        return true;
    });
    var emptyCard = document.getElementById("stats-empty");
    if (!(ROUTES || []).length) {
        if (emptyCard)
            emptyCard.hidden = false;
        cards.innerHTML = "";
        var filters0 = document.getElementById("an-filters");
        if (filters0)
            filters0.classList.add("is-off");
        cards.classList.add("is-off");
        document.querySelectorAll("#analytics .an-block").forEach(function (block) {
            if (block.id !== "an-badges-block")
                block.classList.add("is-off");
        });
        paintBadges([], {}, 0, {});
        return;
    }
    if (emptyCard)
        emptyCard.hidden = true;
    var filters = document.getElementById("an-filters");
    if (filters)
        filters.classList.remove("is-off");
    cards.classList.remove("is-off");
    if (!past.length) {
        cards.innerHTML = "";
        cards.classList.add("is-off");
        document.querySelectorAll("#analytics .an-block").forEach(function (block) {
            if (block.id !== "an-badges-block")
                block.classList.add("is-off");
        });
        paintBadges([], {}, 0, {});
        return;
    }
    document.querySelectorAll("#analytics .an-block").forEach(block => block.classList.remove("is-off"));
    var years = {}, months = {}, modes = {};
    var firstYear = "", lastDate = "", cities = {};
    past.forEach(function (r) {
        var d = String(r.date || "").slice(0, 10);
        var y = d.slice(0, 4), m = d.slice(5, 7);
        if (y) {
            years[y] = (years[y] || 0) + 1;
            if (!firstYear || y < firstYear)
                firstYear = y;
        }
        if (m)
            months[m] = (months[m] || 0) + 1;
        var md = r.mode || "other";
        modes[md] = (modes[md] || 0) + 1;
        if (d && (!lastDate || d > lastDate))
            lastDate = d;
        if (r.from)
            cities[r.from] = 1;
        if (r.to)
            cities[r.to] = 1;
    });
    const visibleIds = new Set(past.map(r => r.id));
    const trips = loadTrips().filter(tp => tp.routes?.some(id => visibleIds.has(id))).length;
    const visitedPlaces = tripPlaces({}, past, true);
    const countries = visitedPlaces.countries.length;
    const ru = { got: visitedPlaces.regions.filter(id => countryOfRid(id) === "RU").length, total: regionStats().total };
    var totalKm = 0;
    past.forEach(function (r) {
        var g = buildGeoSync(r);
        if (g && g.km)
            totalKm += g.km;
    });
    var modeN = Object.keys(modes).length;
    var items = [
        [String(trips), "поездок"],
        [String(countries), "стран"],
        [String(Object.keys(cities).length), "городов"],
        [String(ru.got), "регионов РФ"],
        [Math.round(totalKm).toLocaleString("ru-RU"), "км"],
        [String(modeN), "видов транспорта"],
        [firstYear || "—", "первый год"],
        [lastDate || "—", "последняя"]
    ];
    cards.innerHTML = items.filter(function (it) { return it[0] !== "0" && it[0] !== "—"; }).map(function (it) { return '<div class="an-card"><b>' + it[0] + '</b><span>' + it[1] + '</span></div>'; }).join("");
    cards.classList.toggle("is-off", !cards.innerHTML);
    var yKeys = Object.keys(years).sort();
    var yMax = yKeys.reduce(function (a, k) { return Math.max(a, years[k]); }, 1);
    var yBox = document.getElementById("an-years");
    if (yBox) {
        yBox.innerHTML = yKeys.length ? yKeys.map(function (k) { var w = Math.round(100 * years[k] / yMax); return '<div class="bar-row" data-year="' + k + '"><span>' + k + '</span><div class="bar"><i style="width:' + w + '%"></i></div><b>' + years[k] + '</b></div>'; }).join("") : "";
        var yBlock = yBox.closest(".an-block");
        if (yBlock)
            yBlock.classList.toggle("is-off", !yKeys.length);
    }
    var mNames = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
    var mMax = mNames.reduce(function (a, k) { return Math.max(a, months[k] || 0); }, 1);
    var mBox = document.getElementById("an-months");
    if (mBox) {
        var monthRows = mNames.filter(function (k) { return months[k]; });
        mBox.innerHTML = monthRows.map(function (k) { var n = months[k]; var w = mMax ? Math.round(100 * n / mMax) : 0; var name = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"][+k - 1]; return '<div class="bar-row"><span>' + name + '</span><div class="bar"><i style="width:' + w + '%"></i></div><b>' + n + '</b></div>'; }).join("");
        var monthBlock = mBox.closest(".an-block");
        if (monthBlock)
            monthBlock.classList.toggle("is-off", !monthRows.length);
    }
    var modeNames = { plane: "Самолёт", train: "Поезд", car: "Авто", walk: "Пешком", bike: "Вело", ship: "Паром" };
    var mKeys = Object.keys(modes);
    var mTotal = mKeys.reduce(function (a, k) { return a + modes[k]; }, 0) || 1;
    var moBox = document.getElementById("an-modes");
    if (moBox) {
        moBox.innerHTML = mKeys.length ? mKeys.map(function (k) { var n = modes[k]; var w = Math.round(100 * n / mTotal); return '<div class="bar-row"><span>' + (modeNames[k] || k) + '</span><div class="bar"><i style="width:' + w + '%"></i></div><b>' + n + '</b></div>'; }).join("") : "";
        var modeBlock = moBox.closest(".an-block");
        if (modeBlock)
            modeBlock.classList.toggle("is-off", !mKeys.length);
    }
    var cTotal = typeof COUNTRY_LIST !== "undefined" && COUNTRY_LIST ? COUNTRY_LIST.length : 0;
    var cPct = cTotal ? Math.round(100 * countries / cTotal) : 0;
    var rPct = ru.total ? Math.round(100 * ru.got / ru.total) : 0;
    var rc = document.getElementById("ring-countries");
    if (rc)
        rc.style.setProperty("--p", String(cPct));
    var rr = document.getElementById("ring-regions");
    if (rr)
        rr.style.setProperty("--p", String(rPct));
    var pc = document.getElementById("prog-countries");
    if (pc)
        pc.textContent = countries + " из " + cTotal + " · " + cPct + "%";
    var pr = document.getElementById("prog-regions");
    if (pr)
        pr.textContent = ru.got + " из " + ru.total + " · " + rPct + "%";
    var progBlock = rc && rc.closest ? rc.closest(".an-block") : null;
    if (progBlock)
        progBlock.classList.toggle("is-off", !countries && !ru.got);
    var kmBy = {}, longest = null, shortest = null, totalMin = 0, nKm = 0;
    past.forEach(function (r) {
        var g = buildGeoSync(r);
        if (!g || !g.km)
            return;
        var km = g.km;
        nKm++;
        kmBy[r.mode || "other"] = (kmBy[r.mode || "other"] || 0) + km;
        if (!longest || km > longest.km)
            longest = { km: km, from: r.from, to: r.to };
        if (km > 0 && (!shortest || km < shortest.km))
            shortest = { km: km, from: r.from, to: r.to };
        var speed = r.mode === "plane" ? 750 : r.mode === "train" ? 90 : r.mode === "car" ? 70 : 60;
        totalMin += km / speed * 60;
    });
    var avgKm = nKm ? Math.round((Object.keys(kmBy).reduce(function (a, k) { return a + kmBy[k]; }, 0)) / nKm) : 0;
    var avgMin = nKm ? Math.round(totalMin / nKm) : 0;
    var av = document.getElementById("stats-averages");
    if (av) {
        av.innerHTML = nKm ? '<div class="stat-line"><span>Средний маршрут</span><b>' + avgKm.toLocaleString("ru-RU") + ' км</b></div><div class="stat-line"><span>Оценка времени</span><b>' + avgMin + ' мин</b></div>' : "";
        var avBlock = av.closest(".an-block");
        if (avBlock)
            avBlock.classList.toggle("is-off", !nKm);
    }
    var rec = document.getElementById("stats-records");
    if (rec) {
        rec.innerHTML = (longest ? '<div class="stat-line"><span>Самый длинный</span><b>' + Math.round(longest.km).toLocaleString("ru-RU") + ' км · ' + escLabel(longest.from || "") + ' → ' + escLabel(longest.to || "") + '</b></div>' : '') + (shortest ? '<div class="stat-line"><span>Самый короткий</span><b>' + Math.round(shortest.km).toLocaleString("ru-RU") + ' км · ' + escLabel(shortest.from || "") + ' → ' + escLabel(shortest.to || "") + '</b></div>' : '');
        var recBlock = rec.closest(".an-block");
        if (recBlock)
            recBlock.classList.toggle("is-off", !longest && !shortest);
    }
    var tr = document.getElementById("stats-transport");
    if (tr) {
        var tk = Object.keys(kmBy);
        var tMax = tk.reduce(function (a, k) { return Math.max(a, kmBy[k]); }, 1);
        tr.innerHTML = tk.length ? tk.map(function (k) { var w = Math.round(100 * kmBy[k] / tMax); return '<div class="bar-row"><span>' + (modeNames[k] || k) + '</span><div class="bar"><i style="width:' + w + '%"></i></div><b>' + Math.round(kmBy[k]).toLocaleString("ru-RU") + '</b></div>'; }).join("") : "";
        var trBlock = tr.closest(".an-block");
        if (trBlock)
            trBlock.classList.toggle("is-off", !tk.length);
    }
    var bestY = "", bestYN = 0, bestM = "", bestMN = 0;
    Object.keys(years).forEach(function (k) {
        if (years[k] > bestYN) {
            bestYN = years[k];
            bestY = k;
        }
    });
    Object.keys(months).forEach(function (k) {
        if (months[k] > bestMN) {
            bestMN = months[k];
            bestM = k;
        }
    });
    var tl = document.getElementById("stats-timeline");
    if (tl) {
        tl.innerHTML = (bestY || bestM) ? '<div class="stat-line"><span>Самый плотный год</span><b>' + (bestY || "—") + ' · ' + bestYN + '</b></div><div class="stat-line"><span>Самый плотный месяц</span><b>' + (bestM ? ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"][+bestM - 1] : "—") + ' · ' + bestMN + '</b></div>' : "";
        var tlBlock = tl.closest(".an-block");
        if (tlBlock)
            tlBlock.classList.toggle("is-off", !bestY && !bestM);
    }
    var badges = [];
    if (past.length)
        badges.push("Первая поездка");
    if (modes.plane)
        badges.push("Первый самолёт");
    if (modes.train)
        badges.push("Первый поезд");
    if (countries >= 5)
        badges.push("5 стран");
    if (countries >= 10)
        badges.push("10 стран");
    if (Object.keys(cities).length >= 20)
        badges.push("20 городов");
    if (yKeys.length >= 2)
        badges.push("Разные годы");
    paintBadges(badges, modes, countries, cities);
    paintAirStats(airRoutesFor(yf, mf));
}
var AIRLINE_IATA = { "aeroflot": "SU", "аэрофлот": "SU", "s7 airlines": "S7", "s7": "S7", "pobeda": "DP", "победа": "DP", "ural airlines": "U6", "уральские авиалинии": "U6", "rossiya": "FV", "россия": "FV", "utair": "UT", "ютейр": "UT", "ютэйр": "UT", "nordwind": "N4", "nordwind airlines": "N4", "azur air": "ZF", "red wings": "WZ", "smartavia": "5N", "yamal": "YC", "azimuth": "A4", "азимут": "A4", "nordstar": "Y7", "aurora": "HZ", "аврора": "HZ", "yakutia": "R3", "якутия": "R3", "alrosa": "6R", "алроса": "6R", "rusline": "7R", "izhavia": "I8", "ижавиа": "I8", "iraero": "IO", "ираеро": "IO", "ираэро": "IO", "severstal": "D2", "royal flight": "RL", "belavia": "B2", "белавиа": "B2", "air astana": "KC", "flyarystan": "KC", "qazaq air": "IQ", "scat": "DV", "uzbekistan airways": "HY", "узбекистон хаво йуллари": "HY", "somon air": "SZ", "georgian airways": "A9", "azerbaijan airlines": "J2", "azal": "J2", "flyone": "5F", "fly one": "5F", "air moldova": "9U", "ukraine international": "PS", "mau": "PS", "skyup": "PQ", "windrose": "7W", "turkish airlines": "TK", "thy": "TK", "ajet": "VF", "anadolujet": "VF", "pegasus": "PC", "sunexpress": "XQ", "corendon": "XC", "corendon dutch": "CD", "freebird": "FH", "southwind": "2S", "lufthansa": "LH", "lufthansa cityline": "CL", "eurowings": "EW", "discover airlines": "4Y", "swiss": "LX", "edelweiss": "WK", "helvetic": "2L", "austrian": "OS", "brussels airlines": "SN", "air dolomiti": "EN", "air france": "AF", "hop": "A5", "klm": "KL", "klm cityhopper": "WA", "transavia": "HV", "transavia france": "TO", "british airways": "BA", "virgin atlantic": "VS", "jet2": "LS", "tui airways": "BY", "tui fly": "X3", "tuifly": "X3", "tui fly netherlands": "OR", "condor": "DE", "ryanair": "FR", "ryanair uk": "RK", "buzz": "RR", "malta air": "AL", "lauda": "LW", "easyjet": "U2", "easyjet europe": "EC", "wizz air malta": "W4", "wizz air uk": "W9", "wizz air abu dhabi": "5W", "wizz air": "W6", "wizzair": "W6", "vueling": "VY", "iberia express": "I2", "iberia": "IB", "air europa": "UX", "volotea": "V7", "tap air portugal": "TP", "tap portugal": "TP", "finnair": "AY", "sas": "SK", "norwegian": "DY", "norse atlantic": "N0", "icelandair": "FI", "air greenland": "GL", "wideroe": "WF", "atlantic airways": "RC", "aer lingus": "EI", "luxair": "LG", "lot polish": "LO", "lot": "LO", "air baltic": "BT", "airbaltic": "BT", "smartlynx": "6Y", "air serbia": "JU", "croatia airlines": "OU", "smartwings": "QS", "czech airlines": "OK", "aegean": "A3", "sky express": "GQ", "bulgaria air": "FB", "tarom": "RO", "ita airways": "AZ", "alitalia": "AZ", "neos": "NO", "air nostrum": "YW", "binter": "NT", "plus ultra": "PU", "iberojet": "E9", "aeroitalia": "XZ", "cyprus airways": "CY", "enter air": "E4", "bh air": "8H", "emirates": "EK", "qatar airways": "QR", "etihad": "EY", "etihad airways": "EY", "flydubai": "FZ", "air arabia": "G9", "gulf air": "GF", "oman air": "WY", "saudia": "SV", "saudi arabian": "SV", "flynas": "XY", "flyadeal": "F3", "jazeera": "J9", "royal jordanian": "RJ", "middle east airlines": "ME", "egyptair": "MS", "royal air maroc": "AT", "tunisair": "TU", "air algerie": "AH", "nouvelair": "BJ", "el al": "LY", "arkia": "IZ", "israir": "6H", "air china": "CA", "china southern": "CZ", "china eastern": "MU", "hainan": "HU", "hainan airlines": "HU", "хайнань": "HU", "sichuan": "3U", "sichuan airlines": "3U", "сычуань": "3U", "xiamen airlines": "MF", "xiamenair": "MF", "shenzhen airlines": "ZH", "shanghai airlines": "FM", "juneyao": "HO", "spring airlines": "9C", "lucky air": "8L", "capital airlines": "JD", "cathay pacific": "CX", "hong kong airlines": "HX", "hk express": "UO", "china airlines": "CI", "eva air": "BR", "starlux": "JX", "korean air": "KE", "asiana": "OZ", "jeju air": "7C", "jin air": "LJ", "tway": "TW", "t way": "TW", "air busan": "BX", "japan airlines": "JL", "jal": "JL", "all nippon": "NH", "ana": "NH", "peach": "MM", "skymark": "BC", "jetstar japan": "GK", "spring japan": "IJ", "singapore airlines": "SQ", "scoot": "TR", "malaysia airlines": "MH", "airasia x": "D7", "airasia": "AK", "air asia": "AK", "thai airasia x": "XJ", "thai airasia": "FD", "thai air asia": "FD", "thai lion": "SL", "thai airways": "TG", "thai smile": "WE", "bangkok airways": "PG", "nok air": "DD", "vietnam airlines": "VN", "vietjet": "VJ", "bamboo airways": "QH", "garuda": "GA", "lion air": "JT", "batik air": "ID", "citilink": "QG", "philippine airlines": "PR", "cebu pacific": "5J", "royal brunei": "BI", "srilankan": "UL", "air india express": "IX", "air india": "AI", "indigo": "6E", "spicejet": "SG", "vistara": "UK", "akasa": "QP", "pakistan international": "PK", "pia": "PK", "biman": "BG", "nepal airlines": "RA", "drukair": "KB", "qantas": "QF", "jetstar": "JQ", "virgin australia": "VA", "air new zealand": "NZ", "fiji airways": "FJ", "american airlines": "AA", "delta air lines": "DL", "delta": "DL", "united airlines": "UA", "united": "UA", "jetblue": "B6", "southwest": "WN", "alaska airlines": "AS", "spirit": "NK", "frontier": "F9", "hawaiian": "HA", "allegiant": "G4", "air canada": "AC", "westjet": "WS", "porter": "PD", "air transat": "TS", "aeromexico": "AM", "volaris": "Y4", "viva aerobus": "VB", "avianca": "AV", "latam": "LA", "sky airline": "H2", "jetsmart": "JA", "copa": "CM", "aerolineas argentinas": "AR", "gol": "G3", "azul": "AD", "ethiopian": "ET", "kenya airways": "KQ", "south african": "SA", "flysafair": "FA", "rwandair": "WB", "air mauritius": "MK", "corsair": "SS", "air caraibes": "TX", "air austral": "UU" };
function airlineCode(name, flight, saved) {
    var known = String(saved || "").toUpperCase();
    if (/^[A-Z0-9]{2}$/.test(known))
        return known;
    var key = String(name || "").toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
    if (AIRLINE_IATA[key])
        return AIRLINE_IATA[key];
    var names = Object.keys(AIRLINE_IATA), i, best = "", bestLen = 0;
    for (i = 0; i < names.length; i++) {
        var n = names[i];
        if (!key || n.length < 3)
            continue;
        if (key.indexOf(n) >= 0 || (n.indexOf(key) >= 0 && key.length > 3)) {
            if (n.length > bestLen) {
                best = n;
                bestLen = n.length;
            }
        }
    }
    if (best)
        return AIRLINE_IATA[best];
    var no = String(flight || "").toUpperCase().replace(/\s+/g, "");
    if (/^[A-Z]{3}\d/.test(no))
        return "";
    var m = no.match(/^([A-Z][A-Z0-9]|[0-9][A-Z])\d/);
    return m ? m[1] : "";
}
var IATA_TITLE = null;
function iataTitle(code) {
    if (!IATA_TITLE) {
        IATA_TITLE = {};
        Object.keys(AIRLINE_IATA).forEach(function (name) {
            var c = AIRLINE_IATA[name], prev = IATA_TITLE[c], cyr = /[а-яё]/i.test(name);
            if (!prev || (cyr && !prev.cyr) || (cyr === prev.cyr && name.length > prev.name.length))
                IATA_TITLE[c] = { name: name, cyr: cyr };
        });
    }
    var row = IATA_TITLE[String(code || "").toUpperCase()];
    if (!row)
        return "";
    if (row.cyr)
        return row.name.charAt(0).toUpperCase() + row.name.slice(1);
    return row.name.replace(/(^|\s)[a-z]/g, function (s) { return s.toUpperCase(); });
}
function airlineTitle(name, flight, saved) {
    var written = String(name || "").trim();
    var code = airlineCode(written, flight, saved);
    if (written && written.length > 2 && written !== code)
        return written;
    return iataTitle(code) || written || code || "";
}
function airlineMark(name, code) {
    if (code)
        return code;
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length > 1)
        return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name || "?").slice(0, 2).toUpperCase();
}
function planeKind(model) {
    var s = String(model || "").toLowerCase();
    if (/a380|747|ан-124|an-124/.test(s))
        return "jumbo";
    if (/a330|a340|a350|767|777|787|иль?юшин|il-96|ил-96/.test(s))
        return "wide";
    if (/atr|dash|q400|ан-24|an-24|ил-114|il-114|турбовин/.test(s))
        return "prop";
    if (/e1[79]|e190|e195|e175|crj|ssj|superjet|сухой|erj|embraer|rj85|rj100/.test(s))
        return "regional";
    return "narrow";
}
function planeSvg(kind) {
    var d = {
        narrow: "M4 16h34l12-9h8l-5 9h42l10-6h7l-5 6h6v3h-8l5 6h-7l-10-6H53l5 9h-8l-12-9H4a3 3 0 0 1 0-3z",
        wide: "M2 17h40l14-10h9l-6 10h46l12-7h8l-6 7h7v3h-9l6 7h-8l-12-7H59l6 10h-9l-14-10H2a3 3 0 0 1 0-3z",
        jumbo: "M2 18h36l8-6h22l-6 6h40l12-7h8l-6 7h6v3h-8l6 7h-8l-12-7H62l6 8H46l-8-8H2a3 3 0 0 1 0-3z",
        regional: "M8 16h28l10-8h7l-4 8h30l8-5h6l-4 5h5v3h-7l4 5h-6l-8-5H49l4 8h-7l-10-8H8a3 3 0 0 1 0-3z",
        prop: "M6 16h22l8-7h6l-3 7h18c6 0 10-2 14-2 3 0 4 2 4 3s-1 3-4 3c-4 0-8-2-14-2H39l3 7h-6l-8-7H6a3 3 0 0 1 0-3z"
    };
    var extra = kind === "prop" ? '<circle cx="78" cy="18" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/>' : (kind === "jumbo" ? '<path fill="currentColor" d="M46 12h16l-2 4H48z"/>' : "");
    return '<svg class="plane-svg" viewBox="0 0 128 36" aria-hidden="true">' + extra + '<path fill="currentColor" d="' + (d[kind] || d.narrow) + '"/></svg>';
}
function paintAirStats(past) {
    if (typeof fillMissingAir === "function")
        fillMissingAir(past);
    var airlines = {}, aircraft = {}, minutes = 0, counted = 0;
    past.forEach(function (r) {
        if (r.mode !== "plane")
            return;
        var name = airlineTitle(r.airline, r.flight, r.airlineIata);
        var code = airlineCode(r.airline, r.flight, r.airlineIata);
        if (!name)
            name = "Без выбранного рейса";
        if (!airlines[name])
            airlines[name] = { n: 0, iata: "" };
        airlines[name].n++;
        if (!airlines[name].iata)
            airlines[name].iata = code;
        var craft = String(r.aircraft || "").trim() || "Нет модели";
        aircraft[craft] = (aircraft[craft] || 0) + 1;
        var mins = Number(r.airMin) || 0;
        if (!(mins > 0) && r.duration) {
            var dh = String(r.duration).match(/(\d+)\s*ч/);
            var dm = String(r.duration).match(/(\d+)\s*м/);
            mins = (dh ? (+dh[1]) * 60 : 0) + (dm ? +dm[1] : 0);
        }
        if (mins > 0) {
            minutes += mins;
            counted++;
        }
    });
    var airBox = document.getElementById("an-airlines");
    if (airBox) {
        if (!airBox._handlesLogoErrors) {
            airBox._handlesLogoErrors = true;
            airBox.addEventListener("error", event => { if (event.target instanceof HTMLImageElement)
                event.target.remove(); }, true);
        }
        var aKeys = Object.keys(airlines).sort(function (a, b) { return airlines[b].n - airlines[a].n; });
        var aMax = aKeys.reduce(function (m, k) { return Math.max(m, airlines[k].n); }, 1);
        airBox.innerHTML = aKeys.length ? aKeys.map(function (k) {
            var row = airlines[k], w = Math.round(100 * row.n / aMax), code = row.iata, mark = escLabel(airlineMark(k, code));
            var logo = '<span class="fleet-badge">' + mark + (code ? '<img alt="" src="https://pics.avs.io/al_square/64/64/' + code + '.png">' : "") + '</span>';
            return '<div class="fleet-row">' + logo + '<div class="fleet-main"><div class="fleet-top"><b>' + escLabel(k) + '</b><span>' + row.n + '</span></div><div class="bar"><i style="width:' + w + '%"></i></div></div></div>';
        }).join("") : "";
        var airBlock = airBox.closest(".an-block");
        if (airBlock)
            airBlock.classList.toggle("is-off", !aKeys.length);
    }
    var acBox = document.getElementById("an-aircraft");
    if (acBox) {
        var pKeys = Object.keys(aircraft).sort(function (a, b) { return aircraft[b] - aircraft[a]; });
        var pMax = pKeys.reduce(function (m, k) { return Math.max(m, aircraft[k]); }, 1);
        acBox.innerHTML = pKeys.length ? pKeys.map(function (k) {
            var w = Math.round(100 * aircraft[k] / pMax);
            return '<div class="fleet-row"><span class="fleet-badge fleet-plane">' + planeSvg(planeKind(k)) + '</span><div class="fleet-main"><div class="fleet-top"><b>' + escLabel(k) + '</b><span>' + aircraft[k] + '</span></div><div class="bar"><i style="width:' + w + '%"></i></div></div></div>';
        }).join("") : "";
        var acBlock = acBox.closest(".an-block");
        if (acBlock)
            acBlock.classList.toggle("is-off", !pKeys.length);
    }
    var air = document.getElementById("an-airtime");
    if (air) {
        var hours = Math.floor(minutes / 60), rest = minutes % 60;
        air.innerHTML = counted
            ? '<div class="air-hero"><b>' + hours + ' ч ' + rest + ' мин</b><span>' + counted + ' ' + ((counted % 10 === 1 && counted % 100 !== 11) ? "рейс" : "рейсов") + ' из расписания</span></div>'
            : "";
        var timeBlock = air.closest(".an-block");
        if (timeBlock)
            timeBlock.classList.toggle("is-off", !counted);
    }
}
function fillUpcoming(shown, km) {
    document.getElementById("glass-count").textContent = String(visited?.length || 0);
    document.getElementById("glass-routes").textContent = String(shown.length);
    document.getElementById("glass-km").textContent = Math.round(km).toLocaleString("ru-RU");
    var box = document.getElementById("up-body");
    var count = document.getElementById("up-count");
    if (!box)
        return;
    var trips = typeof loadTrips === "function" ? loadTrips() : [];
    var future = trips.map(tp => ({ tp, r: tripRoutesFor(tp, "future").sort(cmpDate)[0] }))
        .filter(x => x.r).sort((a, b) => cmpDate(a.r, b.r));
    if (count)
        count.textContent = String(future.length);
    if (!future.length) {
        box.innerHTML = '<div class="up-empty">Нет предстоящих поездок</div><button type="button" id="up-add" style="margin-top:8px">Добавить</button>';
        return;
    }
    box.innerHTML = future.slice(0, 6).map(({ tp, r }) => '<button type="button" class="up-item" data-trip="' + escLabel(tp.id) + '"><b>' + escLabel(tp.title || r.from + " → " + r.to) + '</b><span>' + escLabel(prettyDate(r.date)) + ' · ' + escLabel(t(transports[r.mode] || r.mode)) + '</span></button>').join("");
}
/* init */
var savedPref = "system";
try {
    savedPref = localStorage.getItem("travelek-theme-pref") || localStorage.getItem("travelek-theme") || "system";
}
catch (e) { }
applyTheme(savedPref);
if (window.matchMedia) {
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", function () {
        if (localStorage.getItem("travelek-theme-pref") === "system")
            applyTheme("system");
    });
}
var themeBtnInit = document.getElementById("theme-btn");
if (themeBtnInit)
    themeBtnInit.onclick = function () {
        var cur = document.documentElement.getAttribute("data-theme") || "dark";
        applyTheme(cur === "dark" ? "light" : "dark");
    };
document.getElementById("z-in").onclick = function () { map.zoomIn(); };
document.getElementById("z-out").onclick = function () { map.zoomOut(); };
document.getElementById("z-fit").onclick = function () { fitAll(); render(); };
map.on("zoomend", drawCityLabels);
window.addEventListener("citiesready", () => { refreshPoints(); drawCityLabels(); });
map.on("mousemove", function (e) {
    if (pickTarget)
        return;
    showMapHover(e.latlng.lat, e.latlng.lng, e.containerPoint);
});
map.on("mouseout", function () {
    hoverKey = "";
    if (hoverLayer)
        hoverLayer.clearLayers();
    var label = document.getElementById("map-hover-label");
    if (label)
        label.style.display = "none";
});
map.on("click", function (e) {
    if (pickTarget)
        finishPick(e.latlng);
    else
        openVisitPrompt(e.latlng.lat, e.latlng.lng);
});
var visitYesBtn = document.getElementById("visit-confirm-yes");
var visitNoBtn = document.getElementById("visit-confirm-no");
var visitModal = document.getElementById("visit-confirm");
if (visitYesBtn)
    visitYesBtn.addEventListener("click", confirmVisitedPlace);
if (visitNoBtn)
    visitNoBtn.addEventListener("click", closeVisitPrompt);
if (visitModal)
    visitModal.addEventListener("click", function (e) { if (e.target === visitModal)
        closeVisitPrompt(); });
var yearFilterEl = document.getElementById("year-filter");
if (yearFilterEl)
    yearFilterEl.addEventListener("click", function (e) {
        var btn = e.target.closest && e.target.closest("#play-trips");
        if (!btn)
            return;
        e.preventDefault();
        e.stopPropagation();
        if (tripPlay.on)
            stopTripPlay();
        else
            startTripPlay();
    });
var modeFilterEl = document.getElementById("mode-filter");
if (modeFilterEl)
    modeFilterEl.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("[data-mode]");
        if (!b || !modeFilterEl.contains(b))
            return;
        setModeFilter(b.getAttribute("data-mode") || "all");
        var all = modeFilterEl.querySelectorAll("button");
        for (var mi = 0; mi < all.length; mi++)
            all[mi].classList.toggle("on", all[mi] === b);
        if (tripPlay.on)
            stopTripPlay();
        if (typeof render === "function")
            render();
    });
(function bindMapFind() {
    var input = document.getElementById("map-q"), box = document.getElementById("map-q-box");
    if (!input || !box)
        return;
    function goCountry(iso) {
        var c = countryRecord(iso);
        if (!c)
            return;
        if (c.b && map && map.fitBounds)
            map.fitBounds([[c.b[0], c.b[1]], [c.b[2], c.b[3]]], { padding: [48, 120], maxZoom: 6 });
        else if (c.b && map && map.setView)
            map.setView([(c.b[0] + c.b[2]) / 2, (c.b[1] + c.b[3]) / 2], 5);
    }
    function goPlace(value) {
        var p = typeof place === "function" ? place(value) : null;
        if (p && map && map.setView)
            map.setView([p.lat, p.lng], 6);
    }
    function paint(items) {
        if (!items.length) {
            box.classList.remove("on");
            box.innerHTML = "";
            box._items = null;
            return;
        }
        box._items = items;
        box.innerHTML = items.map(function (it, i) {
            return '<div data-i="' + i + '">' + escLabel(it.label) + '</div>';
        }).join("");
        box.classList.add("on");
        var divs = box.querySelectorAll("div");
        for (var i = 0; i < divs.length; i++) {
            divs[i].addEventListener("pointerdown", (function (d) {
                return function (ev) {
                    ev.preventDefault();
                    var it = (box._items || [])[+d.getAttribute("data-i")];
                    box.classList.remove("on");
                    if (!it)
                        return;
                    input.value = it.label;
                    if (it.kind === "c")
                        goCountry(it.iso);
                    else
                        goPlace(it.value);
                };
            })(divs[i]));
        }
    }
    function collect(q) {
        var items = [], nq = String(q || "").trim().toLowerCase(), seen = {};
        if (nq.length < 1)
            return items;
        if (COUNTRY_LIST) {
            COUNTRY_LIST.forEach(function (c) {
                if (items.length >= 6)
                    return;
                var label = countryLabel(c);
                if ((c.n || "").toLowerCase().indexOf(nq) < 0 && String(c.i).toLowerCase().indexOf(nq) < 0 && label.toLowerCase().indexOf(nq) < 0)
                    return;
                seen[label] = 1;
                items.push({ kind: "c", label: label, iso: c.i });
            });
        }
        if (typeof searchCatalog === "function") {
            searchCatalog("car", q).forEach(function (it) {
                if (items.length >= 12 || seen[it.label])
                    return;
                seen[it.label] = 1;
                items.push({ kind: "p", label: it.label, value: it.value });
            });
        }
        return items;
    }
    input.addEventListener("input", function () { paint(collect(input.value)); });
    input.addEventListener("blur", function () { setTimeout(function () { box.classList.remove("on"); }, 220); });
    input.addEventListener("keydown", function (e) {
        if (e.key !== "Enter")
            return;
        e.preventDefault();
        var items = box._items && box.classList.contains("on") ? box._items : collect(input.value);
        box.classList.remove("on");
        if (!items.length) {
            goPlace(input.value);
            return;
        }
        input.value = items[0].label;
        if (items[0].kind === "c")
            goCountry(items[0].iso);
        else
            goPlace(items[0].value);
    });
})();
document.addEventListener("keydown", function (e) { if (e.key === "Escape")
    closeVisitPrompt(); });
(function bindPinch(map) {
    if (map && map._isAtlas)
        return;
    var el = map.getContainer();
    var startDist = 0, startZoom = 0, live = false;
    el.addEventListener("touchstart", function (e) {
        if (e.touches.length !== 2)
            return;
        live = true;
        var a = e.touches[0], b = e.touches[1];
        startDist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
        startZoom = map.getZoom();
    }, { passive: true });
    el.addEventListener("touchmove", function (e) {
        if (!live || e.touches.length !== 2)
            return;
        var a = e.touches[0], b = e.touches[1];
        var dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
        var z = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), startZoom + Math.log2(dist / startDist)));
        map.setZoom(z, { animate: false });
        if (e.cancelable)
            e.preventDefault();
    }, { passive: false });
    function end() { live = false; }
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
})(map);
/* нижняя панель не должна «захватывать» карту */
var sheetElMap = document.getElementById("sheet");
if (sheetElMap) {
    ["click", "dblclick", "mousedown", "touchstart", "pointerdown", "wheel"].forEach(function (type) {
        sheetElMap.addEventListener(type, function (e) { e.stopPropagation(); });
    });
}
var tabs = document.querySelectorAll(".tab");
for (var ti = 0; ti < tabs.length; ti++) {
    tabs[ti].onclick = (function (t) {
        return function () {
            for (var j = 0; j < tabs.length; j++)
                tabs[j].classList.remove("on");
            t.classList.add("on");
            activeTab = t.getAttribute("data-tab");
            selectedId = null;
            sheetMore.on = false;
            render();
        };
    })(tabs[ti]);
}
/* sheet: плавный свайп */
var sheetEl = document.getElementById("sheet");
var handleWrap = document.getElementById("handle-wrap");
sheetEl = document.getElementById("sheet");
var dragY0 = null, dragH0 = 0, dragging = false, didDrag = false;
function sheetHeights() {
    var vh = window.innerHeight || 600;
    var topEl = document.querySelector(".top");
    var topBottom = topEl ? Math.ceil(topEl.getBoundingClientRect().bottom) : 52;
    if (topBottom < 36)
        topBottom = 52;
    var full = Math.round(vh * 0.9);
    var mid = Math.round(Math.min(vh * 0.46, full - 48));
    if (mid < 160)
        mid = Math.min(160, full);
    return {
        collapsed: Math.min(104, Math.round(vh * 0.14)),
        mid: mid,
        full: full
    };
}
function heightOfState(st) {
    var h = sheetHeights();
    return h[st] || h.mid;
}
function nearestState(px) {
    var h = sheetHeights();
    var states = ["collapsed", "mid", "full"];
    var best = "mid", bd = 1e9, i;
    for (i = 0; i < states.length; i++) {
        var d = Math.abs(h[states[i]] - px);
        if (d < bd) {
            bd = d;
            best = states[i];
        }
    }
    return best;
}
function setSheet(state) {
    if (!sheetEl)
        return;
    if (window.matchMedia && matchMedia("(min-width:768px)").matches) {
        sheetState = state;
        sheetEl.classList.remove("collapsed", "mid", "full", "low", "dragging");
        sheetEl.style.height = "";
        return;
    }
    sheetState = state;
    sheetEl.classList.remove("collapsed", "mid", "full", "low", "dragging");
    sheetEl.classList.add(state);
    sheetEl.style.height = heightOfState(state) + "px";
    document.body.classList.remove("sheet-collapsed", "sheet-full");
    if (state === "collapsed")
        document.body.classList.add("sheet-collapsed");
    if (state === "full")
        document.body.classList.add("sheet-full");
    try {
        map.invalidateSize();
    }
    catch (e) { }
    if (globeOn && typeof scheduleGlobe === "function")
        scheduleGlobe();
}
function onDragStart(y) {
    if (!sheetEl)
        return;
    if (window.matchMedia && matchMedia("(min-width:768px)").matches)
        return;
    dragY0 = y;
    dragH0 = sheetEl.getBoundingClientRect().height;
    dragging = true;
    didDrag = false;
    sheetEl.classList.add("dragging");
    sheetEl.style.transition = "none";
}
function onDragMove(y) {
    if (dragY0 == null || !sheetEl)
        return;
    var dy = dragY0 - y;
    if (Math.abs(y - dragY0) > 8)
        didDrag = true;
    var h = sheetHeights();
    var nh = Math.max(h.collapsed, Math.min(h.full, dragH0 + dy));
    sheetEl.style.height = nh + "px";
}
function onDragEnd() {
    if (dragY0 == null || !sheetEl)
        return;
    var cur = sheetEl.getBoundingClientRect().height;
    var wasDrag = didDrag;
    dragY0 = null;
    dragging = false;
    sheetEl.classList.remove("dragging");
    sheetEl.style.transition = "height .42s cubic-bezier(.22,.9,.3,1)";
    if (wasDrag)
        setSheet(nearestState(cur));
    else
        setSheet(sheetState);
}
function bindSheetDrag(el) {
    if (!el)
        return;
    el.addEventListener("touchstart", function (e) {
        if (e.touches.length !== 1)
            return;
        onDragStart(e.touches[0].clientY);
    }, { passive: true });
    el.addEventListener("touchmove", function (e) {
        if (dragY0 == null)
            return;
        onDragMove(e.touches[0].clientY);
        if (didDrag && e.cancelable)
            try {
                e.preventDefault();
            }
            catch (err) { }
    }, { passive: false });
    el.addEventListener("touchend", onDragEnd);
    el.addEventListener("touchcancel", onDragEnd);
    el.addEventListener("mousedown", function (e) {
        onDragStart(e.clientY);
        e.preventDefault();
    });
}
bindSheetDrag(handleWrap);
var listElDrag = document.getElementById("list");
var listStartY = null;
if (listElDrag) {
    listElDrag.addEventListener("touchstart", function (e) {
        if (e.touches.length !== 1 || listElDrag.scrollTop > 2)
            return;
        listStartY = e.touches[0].clientY;
    }, { passive: true });
    listElDrag.addEventListener("touchmove", function (e) {
        if (listStartY == null)
            return;
        var y = e.touches[0].clientY;
        if (y - listStartY > 16 && listElDrag.scrollTop <= 2) {
            if (dragY0 == null)
                onDragStart(listStartY);
            onDragMove(y);
            if (e.cancelable)
                try {
                    e.preventDefault();
                }
                catch (err) { }
        }
        else if (dragY0 == null && listStartY - y > 8)
            listStartY = null;
    }, { passive: false });
    listElDrag.addEventListener("touchend", function () { if (dragY0 != null)
        onDragEnd(); listStartY = null; });
    listElDrag.addEventListener("touchcancel", function () { if (dragY0 != null)
        onDragEnd(); listStartY = null; });
}
window.addEventListener("mousemove", function (e) {
    if (dragY0 == null)
        return;
    onDragMove(e.clientY);
});
window.addEventListener("mouseup", function () { if (dragY0 != null)
    onDragEnd(); });
handleWrap.onclick = function () {
    if (didDrag) {
        didDrag = false;
        return;
    }
    if (sheetState === "collapsed")
        setSheet("mid");
    else if (sheetState === "mid")
        setSheet("full");
    else
        setSheet("mid");
};
function checkOnline() {
    var el = document.getElementById("offline-banner");
    if (!el) {
        el = document.createElement("div");
        el.id = "offline-banner";
        el.style.cssText = "display:none;position:fixed;top:calc(8px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:60;background:#c44;color:#fff;padding:8px 14px;border-radius:10px;font-size:12px;font-weight:600;max-width:90%;text-align:center";
        el.textContent = "Нет сети — карта и авто-дороги могут не загрузиться";
        document.body.appendChild(el);
    }
    el.style.display = navigator.onLine ? "none" : "block";
}
window.addEventListener("online", checkOnline);
window.addEventListener("offline", checkOnline);
checkOnline();
(function () {
    var td = document.getElementById("set-theme-dark");
    var tl = document.getElementById("set-theme-light");
    if (td)
        td.onclick = function () { applyTheme("dark"); };
    if (tl)
        tl.onclick = function () { applyTheme("light"); };
    var ts = document.getElementById("set-theme-system");
    if (ts)
        ts.onclick = function () { applyTheme("system"); };
    var aeroInput = document.getElementById("set-aero-key");
    if (aeroInput) {
        aeroInput.value = ownAeroKey();
        aeroInput.addEventListener("change", function () {
            try {
                localStorage.setItem("travelek-aero-key", aeroInput.value.trim());
            }
            catch (e) { }
        });
    }
    var langButtons = document.querySelectorAll("#lang-switch button");
    for (var li = 0; li < langButtons.length; li++) {
        langButtons[li].onclick = function () { setLang(this.getAttribute("data-lang")); };
    }
    if (typeof syncLangButtons === "function")
        syncLangButtons();
    var ea = document.getElementById("set-export-all");
    if (ea)
        ea.onclick = function () {
            var payload = { version: 3, exported: new Date().toISOString(), extra: loadExtra(), deleted: loadDeleted(), trackSettings: loadTrackSettings(), appSettings: loadAppSettings(), countries: typeof loadVisited === "function" ? loadVisited() : [], regions: typeof manualRegions !== "undefined" ? manualRegions.slice() : [] };
            var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
            var a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = "travelek-backup-" + new Date().toISOString().slice(0, 10) + ".json";
            a.click();
        };
    var ia = document.getElementById("set-import-all");
    var iaf = document.getElementById("set-import-all-file");
    if (ia && iaf) {
        ia.onclick = function () { iaf.click(); };
        iaf.onchange = function (ev) {
            var f = ev.target.files && ev.target.files[0];
            if (!f)
                return;
            var reader = new FileReader();
            reader.onload = function () {
                try {
                    var data = JSON.parse(String(reader.result));
                    if (data.extra)
                        saveExtra(data.extra);
                    if (data.deleted)
                        saveDeleted(data.deleted);
                    if (data.trackSettings)
                        saveTrackSettings(data.trackSettings);
                    if (data.appSettings)
                        saveAppSettings(data.appSettings);
                    if (Array.isArray(data.countries) && typeof saveVisited === "function")
                        saveVisited(data.countries);
                    if (Array.isArray(data.regions)) {
                        manualRegions = data.regions.slice();
                        if (typeof saveSets === "function")
                            saveSets();
                    }
                    setDeleted(loadDeleted());
                    setRoutes(assembleRoutes());
                    render();
                    alert("Дневник восстановлен");
                }
                catch (e) {
                    alert("Файл не прочитан");
                }
                ev.target.value = "";
            };
            reader.readAsText(f);
        };
    }
    var rs = document.getElementById("set-reset");
    if (rs)
        rs.onclick = function () {
            var now = Date.now();
            if (!rs._armed || now - rs._armed > 1600) {
                rs._armed = now;
                rs.textContent = t("Нажмите ещё раз");
                clearTimeout(rs._timer);
                rs._timer = setTimeout(function () {
                    rs._armed = 0;
                    rs.textContent = t("Сбросить мои маршруты");
                }, 1600);
                return;
            }
            rs._armed = 0;
            rs.textContent = t("Сбросить мои маршруты");
            saveExtra([]);
            saveDeleted([]);
            setDeleted([]);
            setRoutes(window.__TRAVELEK_PRIVATE ? [] : BUILTIN.slice());
            render();
        };
    var btn = document.getElementById("trim-spikes");
    if (btn)
        btn.onclick = function () {
            if (!window._editCoords || window._editCoords.length < 3)
                return;
            var pts = window._editCoords, out = [pts[0]], i;
            for (i = 1; i < pts.length - 1; i++) {
                var d1 = hav({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] });
                var d2 = hav({ lat: pts[i][0], lng: pts[i][1] }, { lat: pts[i + 1][0], lng: pts[i + 1][1] });
                if (d1 > 0.2 && d2 > 0.2)
                    continue;
                out.push(pts[i]);
            }
            out.push(pts[pts.length - 1]);
            window._editCoords = out;
            alert("Точек: " + pts.length + " → " + out.length);
        };
})();
/* form + autocomplete */
var modal = document.getElementById("modal");
var fFrom = document.getElementById("f-from"), fTo = document.getElementById("f-to");
var sugFrom = document.getElementById("sug-from"), sugTo = document.getElementById("sug-to");
var fMode = document.getElementById("f-mode");
var carWaypoints = []; /* [{lat,lng}, ...] для бездорожья */
function updateLabels() {
    var m = fMode.value;
    document.getElementById("lbl-from").textContent = m === "plane" ? t("Откуда (аэропорт)") : (m === "train" ? t("Откуда (вокзал)") : (m === "ship" ? t("Откуда (порт / город)") : t("Откуда (город / точка)")));
    document.getElementById("lbl-to").textContent = m === "plane" ? t("Куда (аэропорт)") : (m === "train" ? t("Куда (вокзал)") : (m === "ship" ? t("Куда (порт / город)") : t("Куда (город / точка)")));
    fFrom.placeholder = m === "plane" ? t("Только аэропорт: SVO, LED…") : (m === "train" ? t("Только вокзал…") : t("Город или 📍 на карте"));
    fTo.placeholder = fFrom.placeholder;
    var fw = document.getElementById("f-flight-wrap");
    var fl = document.getElementById("lbl-flight");
    var fi = document.getElementById("f-flight");
    var find = document.getElementById("f-flight-find");
    if (find)
        find.style.display = m === "plane" ? "block" : "none";
    if (m === "plane") {
        fw.style.display = "";
        fl.textContent = t("Рейс");
        fi.placeholder = "SU 100";
    }
    else if (m === "train") {
        fw.style.display = "";
        fl.textContent = t("Поезд / номер");
        fi.placeholder = "Сапсан 756А";
    }
    else if (m === "walk" || m === "bike") {
        fw.style.display = "";
        fl.textContent = t("Название (необязательно)");
        fi.placeholder = "";
    }
    else if (m === "ship") {
        fw.style.display = "";
        fl.textContent = t("Рейс / паром");
        fi.placeholder = "";
    }
    else {
        fw.style.display = "";
        fl.textContent = t("Комментарий (необязательно)");
        fi.placeholder = "";
    }
    var showPick = (m === "car" || m === "ship" || m === "walk" || m === "bike");
    document.getElementById("pick-from").style.display = showPick ? "" : "none";
    document.getElementById("pick-to").style.display = showPick ? "" : "none";
    document.getElementById("pick-hint").style.display = showPick ? "" : "none";
    document.getElementById("car-mode-wrap").style.display = (m === "car") ? "" : "none";
    if (map && map.setNetwork)
        map.setNetwork({ roads: false, rails: false });
    var ph = document.getElementById("pick-hint");
    if (ph) {
        if (m === "ship")
            ph.textContent = "Паром: город из списка или точка на карте";
        else if (m === "car")
            ph.textContent = "Авто: город или точка на карте";
        else if (m === "walk" || m === "bike")
            ph.textContent = "Точка на карте 📍 или запись GPS (кнопка ●)";
    }
    syncWpPanel();
}
function syncWpPanel() {
    var show = (fMode.value === "car" && document.getElementById("f-car-path").value === "offroad") || fMode.value === "ship";
    document.getElementById("waypoints-wrap").style.display = show ? "" : "none";
    var el = document.getElementById("wp-list");
    if (!carWaypoints.length)
        el.textContent = "Пока нет — добавьте точки, чтобы обойти препятствия";
    else
        el.innerHTML = carWaypoints.map(function (w, i) {
            return (i + 1) + ") " + w.lat.toFixed(4) + ", " + w.lng.toFixed(4);
        }).join("<br/>");
}
fMode.onchange = updateLabels;
(function () {
    var bar = document.getElementById("f-mode-ui");
    if (!bar)
        return;
    function sync() {
        var buttons = bar.querySelectorAll("button"), i;
        for (i = 0; i < buttons.length; i++)
            buttons[i].classList.toggle("on", buttons[i].getAttribute("data-v") === fMode.value);
    }
    bar.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("button");
        if (!b || !bar.contains(b))
            return;
        fMode.value = b.getAttribute("data-v");
        sync();
        updateLabels();
    });
    sync();
})();
document.getElementById("f-car-path").onchange = syncWpPanel;
/* выбор точки на карте для авто (Россия) */
var pickTarget = null, pickMarkers = [];
function clearPickMarkers() {
    pickMarkers.forEach(function (m) { try {
        map.removeLayer(m);
    }
    catch (e) { } });
    pickMarkers = [];
}
function startPick(which) {
    pickTarget = which;
    pickModeLabels = true;
    drawCityLabels();
    closeForm();
    var ban = document.getElementById("pick-banner");
    if (which === "from")
        ban.textContent = "Ткните точку ОТКУДА на карте";
    else if (which === "to")
        ban.textContent = "Ткните точку КУДА на карте";
    else
        ban.textContent = "Промежуточная точка (обход)";
    ban.classList.add("on");
}
function finishPick(latlng) {
    var la = latlng.lat, ln = latlng.lng;
    if (la < -85 || la > 85 || ln < -180 || ln > 180) {
        alert("Точка вне карты");
        return;
    }
    var label = "Точка " + la.toFixed(4) + ", " + ln.toFixed(4);
    var mk = map.dot([la, ln], { radius: 6, color: "#e0a040", fillColor: "#e0a040", fillOpacity: 0.9 }).addTo(map);
    pickMarkers.push(mk);
    var picked = pickTarget;
    if (pickTarget === "from") {
        fFrom.value = label;
        var twFrom = document.getElementById("tw-from");
        if (twFrom)
            twFrom.value = label;
    }
    else if (pickTarget === "to") {
        fTo.value = label;
        var twTo = document.getElementById("tw-to");
        if (twTo)
            twTo.value = label;
    }
    else if (pickTarget === "wp") {
        carWaypoints.push({ lat: la, lng: ln });
    }
    pickTarget = null;
    pickModeLabels = false;
    drawCityLabels();
    document.getElementById("pick-banner").classList.remove("on");
    if (window.__pickReturn === "trip") {
        window.__pickReturn = "";
        var tripWin = document.getElementById("trip-window");
        if (tripWin)
            tripWin.classList.add("on");
        if (typeof updateLabels === "function")
            updateLabels();
        if (typeof syncWpPanel === "function")
            syncWpPanel();
        if (typeof window.showTwStep === "function")
            window.showTwStep(picked === "wp" ? 2 : 1);
        return;
    }
    openForm();
    if (fMode.value !== "walk" && fMode.value !== "bike" && fMode.value !== "ship")
        fMode.value = "car";
    updateLabels();
    syncWpPanel();
}
document.getElementById("pick-from").onclick = function () { startPick("from"); };
document.getElementById("pick-to").onclick = function () { startPick("to"); };
document.getElementById("wp-add").onclick = function () {
    document.getElementById("f-car-path").value = "offroad";
    window.__pickReturn = "trip";
    var modeEl = document.getElementById("tw-mode");
    if (modeEl)
        fMode.value = modeEl.value || "car";
    var tripWin = document.getElementById("trip-window");
    if (tripWin)
        tripWin.classList.remove("on");
    startPick("wp");
};
document.getElementById("wp-clear").onclick = function () {
    carWaypoints = [];
    clearPickMarkers();
    syncWpPanel();
};
function bindSuggest(input, box, which) {
    input.addEventListener("input", function () {
        var fromHint = (which === "to") ? (document.getElementById("f-from") || {}).value : null;
        var items = searchCatalog(fMode.value, input.value, fromHint);
        if (!items.length) {
            box.classList.remove("on");
            box.innerHTML = "";
            return;
        }
        box.innerHTML = items.map(function (it) {
            var code = it.code ? '<span class="code">' + it.code + "</span>" : "";
            return "<div data-v=\"" + it.value.replace(/"/g, "&quot;") + "\">" + code + it.label + "</div>";
        }).join("");
        box.classList.add("on");
        var divs = box.querySelectorAll("div");
        for (var i = 0; i < divs.length; i++) {
            divs[i].addEventListener("pointerdown", (function (d) {
                return function (ev) {
                    ev.preventDefault();
                    input.value = d.getAttribute("data-v");
                    box.classList.remove("on");
                };
            })(divs[i]));
        }
    });
    input.addEventListener("blur", function () { setTimeout(function () { box.classList.remove("on"); }, 200); });
}
bindSuggest(fFrom, sugFrom, "from");
bindSuggest(fTo, sugTo, "to");
fFrom.addEventListener("change", function () {
    if (fMode.value === "plane" || fMode.value === "train" || fMode.value === "ship") {
        /* при смене «откуда» сбрасываем «куда», чтобы не оставить невозможную пару */
        if (fTo.value) {
            fTo.value = "";
            var st = document.getElementById("sug-to");
            if (st) {
                st.classList.remove("on");
                st.innerHTML = "";
            }
        }
    }
});
;
function openForm() { updateLabels(); }
function closeForm() { modal.classList.remove("on"); }
var addTop = document.getElementById("add-btn");
if (addTop)
    addTop.onclick = function () { openTripWindow(); };
document.getElementById("add-btn-2").onclick = function () { openTripWindow(); };
document.getElementById("glass-add").onclick = () => openTripWindow();
document.getElementById("glass-countries").onclick = () => document.getElementById("countries-open").click();
const filtersToggle = document.getElementById("filters-toggle");
filtersToggle.onclick = () => {
    const visible = document.getElementById("sheet").classList.toggle("show-filters");
    filtersToggle.setAttribute("aria-expanded", String(visible));
};
var fab = document.getElementById("fab");
if (fab)
    fab.onclick = function () { openTripWindow(); };
var undoBtn = document.getElementById("undo-btn");
if (undoBtn)
    undoBtn.onclick = undoDelete;
var anYear = document.getElementById("an-year"), anMode = document.getElementById("an-mode"), anReset = document.getElementById("an-reset");
function refillYears() {
    if (!anYear)
        return;
    var cur = anYear.value, seen = {};
    (ROUTES || []).forEach(function (r) { var y = String(r.date || "").slice(0, 4); if (y)
        seen[y] = 1; });
    var ys = Object.keys(seen).sort().reverse();
    anYear.innerHTML = '<option value="">Все годы</option>' + ys.map(function (y) { return '<option value="' + y + '"' + (y === cur ? " selected" : "") + '>' + y + '</option>'; }).join("");
}
if (anYear)
    anYear.onchange = function () { fillAnalytics(); };
if (anMode)
    anMode.onchange = function () { fillAnalytics(); };
if (anReset)
    anReset.onclick = function () { if (anYear)
        anYear.value = ""; if (anMode)
        anMode.value = ""; fillAnalytics(); };
refillYears();
var dq = document.getElementById("diary-q"), dm = document.getElementById("diary-mode");
let diaryFrame = 0;
function searchDiary() {
    if (diaryFrame)
        return;
    diaryFrame = requestAnimationFrame(() => {
        diaryFrame = 0;
        paintSheetList(document.getElementById("list"), filtered());
    });
}
if (dq)
    dq.oninput = searchDiary;
if (dm)
    dm.onchange = searchDiary;
var yearsBox = document.getElementById("an-years");
if (yearsBox)
    yearsBox.addEventListener("click", function (e) {
        var row = e.target.closest("[data-year]");
        if (!row)
            return;
        var y = row.getAttribute("data-year");
        workspace.desktop();
        var tab = document.querySelector('.tab[data-tab="past"]');
        if (tab && !tab.classList.contains("on"))
            tab.click();
        if (typeof yearFilter !== "undefined") { /* year filter is module state */ }
        var yf = document.getElementById("year-filter");
        if (yf) {
            var btn = yf.querySelector('[data-y="' + y + '"]');
            if (btn)
                btn.click();
        }
        render();
    });
var up = document.getElementById("upcoming");
if (up) {
    var head = up.querySelector(".up-head");
    if (head)
        head.addEventListener("click", function () { head.setAttribute("aria-expanded", String(!up.classList.toggle("collapsed"))); });
    up.addEventListener("click", function (e) {
        var item = e.target.closest(".up-item");
        if (item && item.getAttribute("data-trip"))
            openJourney(item.getAttribute("data-trip"));
        if (e.target.id === "up-add")
            openTripWindow();
    });
}
document.getElementById("f-cancel").onclick = closeForm;
modal.addEventListener("click", function (e) { if (e.target === modal)
    closeForm(); });
document.getElementById("f-save").onclick = function () { saveCurrentForm(); };
var flightFind = document.getElementById("f-flight-find");
var flightList = document.getElementById("f-flight-list");
var flightNote = document.getElementById("f-flight-note");
var flightInput = document.getElementById("f-flight");
if (flightInput)
    flightInput.addEventListener("input", function () {
        if (pickedAir && pickedAir.flight !== flightInput.value.trim())
            pickedAir = null;
    });
if (flightFind)
    flightFind.onclick = function () { findOldFlights(false); };
async function findOldFlights(quiet) {
    var from = place(fFrom.value.trim()), to = place(fTo.value.trim());
    var date = document.getElementById("f-date").value;
    var ca = airportCodeOf(from), cb = airportCodeOf(to);
    if (!ca || !cb || !date) {
        if (!quiet)
            alert("Укажите аэропорты из списка и дату");
        return;
    }
    var known = cachedSchedule(ca, cb, date);
    if (known && known.length) {
        showFoundFlights(known, "Из сохранённых рейсов");
        return;
    }
    flightFind.disabled = true;
    if (flightNote)
        flightNote.textContent = "Ищем рейсы…";
    if (flightList) {
        flightList.hidden = true;
        flightList.innerHTML = "";
    }
    try {
        var got = await askAero(ca, cb, date);
        if (got.error) {
            if (flightNote)
                flightNote.textContent = got.error;
            return;
        }
        rememberSchedule(ca, cb, date, got.rows);
        showFoundFlights(got.rows, "Расписание: AeroDataBox");
    }
    catch (e) {
        if (flightNote)
            flightNote.textContent = "Сервер рейсов не ответил";
    }
    finally {
        flightFind.disabled = false;
    }
}
function showFoundFlights(rows, note) {
    if (flightNote)
        flightNote.textContent = note || "";
    if (!flightList)
        return;
    if (!rows.length) {
        flightList.hidden = true;
        flightList.innerHTML = "";
        if (flightNote)
            flightNote.textContent = "На эту дату рейсов нет";
        return;
    }
    flightList.hidden = false;
    flightList.innerHTML = rows.map(function (row, i) {
        var mins = Number(row.airMin) || 0;
        var clock = mins ? (" · " + Math.floor(mins / 60) + " ч " + (mins % 60) + " мин") : "";
        return '<button type="button" data-i="' + i + '">' + escLabel(row.flight) + ' · ' + escLabel(row.airline || "") + ' · ' + escLabel(row.aircraft || "") + ' · ' + escLabel(row.time || "") + clock + '</button>';
    }).join("");
    flightList.onclick = function (ev) {
        var btn = ev.target.closest("button");
        if (!btn)
            return;
        var row = rows[Number(btn.getAttribute("data-i"))];
        if (!row)
            return;
        flightInput.value = row.flight || "";
        if (row.time)
            document.getElementById("f-time").value = row.time;
        pickedAir = { flight: row.flight || "", airline: row.airline || "", airlineIata: row.airlineIata || "", aircraft: row.aircraft || "", airMin: Number(row.airMin) || 0 };
        flightList.hidden = true;
    };
}
var formWarnKey = "";
function wizardOpen() {
    var trip = document.getElementById("trip-window");
    return !!(trip && trip.classList.contains("on"));
}
function formNote(msg) {
    var note = document.getElementById("tw-note");
    if (!note || !wizardOpen())
        return false;
    note.hidden = !msg;
    note.textContent = msg || "";
    return true;
}
function formStop(msg) {
    formWarnKey = "";
    if (!formNote(t(msg)))
        alert(t(msg));
}
function formAsk(msg) {
    if (!wizardOpen())
        return confirm(t(msg));
    if (formWarnKey === msg) {
        formWarnKey = "";
        formNote("");
        return true;
    }
    formWarnKey = msg;
    formNote(t(msg) + " " + t("Нажмите ещё раз"));
    return false;
}
function buildRouteFromForm() {
    var mode = fMode.value;
    var from = fFrom.value.trim(), to = fTo.value.trim();
    var date = document.getElementById("f-date").value;
    var time = document.getElementById("f-time").value;
    var flight = document.getElementById("f-flight").value.trim() ||
        (mode === "plane" ? "Flight" : mode === "car" ? "Авто" : mode === "ship" ? "Паром" : mode === "walk" ? "Прогулка" : mode === "bike" ? "Вело" : "Train");
    if (!from || !to || !date) {
        formStop("Укажите откуда, куда и дату");
        return;
    }
    var pa = place(from), pb = place(to);
    if (!pa || !pb) {
        formStop(mode === "car"
            ? "Укажите город из списка или точку на карте."
            : "Точка не найдена. Выберите из подсказок при вводе.");
        return;
    }
    if (mode === "plane") {
        var ca = airportCodeOf(pa), cb = airportCodeOf(pb);
        if (!ca || !cb) {
            formStop("Нужны аэропорты с кодом IATA из подсказок.");
            return;
        }
        if (ca && cb) {
            var MOSC = { SVO: 1, DME: 1, VKO: 1, ZIA: 1 };
            if (String(ca).toUpperCase() === String(cb).toUpperCase()) {
                formStop("Один и тот же аэропорт");
                return;
            }
            if (!flightAllowed(ca, cb) && ca && cb) {
                var MOSC = { SVO: 1, DME: 1, VKO: 1, ZIA: 1 };
                if (MOSC[String(ca).toUpperCase()] && MOSC[String(cb).toUpperCase()]) {
                    formStop("Между аэропортами Москвы регулярных пассажирских рейсов нет — это трансфер, не перелёт.");
                    return;
                }
            }
            if (ca && cb && String(ca).toUpperCase() !== String(cb).toUpperCase()) {
                var METRO_HARD = [["SVO", "DME", "VKO", "ZIA"], ["FCO", "CIA"], ["MXP", "LIN", "BGY"], ["PEK", "PKX"], ["PVG", "SHA"]];
                var caU = String(ca).toUpperCase(), cbU = String(cb).toUpperCase(), hi, hg;
                for (hi = 0; hi < METRO_HARD.length; hi++) {
                    hg = METRO_HARD[hi];
                    if (hg.indexOf(caU) >= 0 && hg.indexOf(cbU) >= 0) {
                        formStop("Между аэропортами одного города пассажирских рейсов нет (трансфер).");
                        return;
                    }
                }
            }
        }
        if (isStrictRoutes() && !flightAllowed(ca, cb)) {
            if (!formAsk("В базе нет такого рейса. Сохранить как свой маршрут?"))
                return;
        }
        var paw = typeof planeNavWarnings === "function" ? planeNavWarnings(ca, cb, date) : [];
        if (paw.length && !formAsk("Авиация: " + paw.join("; ") + ". Сохранить?"))
            return;
    }
    if (mode === "train") {
        if (isStrictRoutes() && !trainAllowed(from, to)) {
            if (!formAsk("Нет пути в ЖД-сети приложения. Сохранить свой маршрут?"))
                return;
        }
    }
    if (mode === "car") {
        if (!carAllowed(pa.label || from, pb.label || to)) {
            formStop("Между этими пунктами нет круглогодичной автодороги (изолированный район).");
            return;
        }
    }
    if (mode === "plane") {
        var isAir = function (p) {
            if (!p)
                return false;
            for (var ai = 0; ai < AIRPORTS.length; ai++) {
                if (Math.abs(AIRPORTS[ai].lat - p.lat) < 0.05 && Math.abs(AIRPORTS[ai].lng - p.lng) < 0.05)
                    return true;
                if (p.label && norm(p.label).indexOf(norm(AIRPORTS[ai].code)) >= 0)
                    return true;
            }
            return false;
        };
        if (!isAir(pa)) {
            formStop("Откуда: выберите аэропорт из списка");
            return;
        }
        if (!isAir(pb)) {
            formStop("Куда: выберите аэропорт из списка");
            return;
        }
    }
    if (mode === "train") {
        var isSt = function (p) {
            if (!p)
                return false;
            for (var si = 0; si < STATIONS.length; si++) {
                if (Math.abs(STATIONS[si].lat - p.lat) < 0.08 && Math.abs(STATIONS[si].lng - p.lng) < 0.08)
                    return true;
                if (p.label && norm(p.label) === norm(STATIONS[si].n))
                    return true;
            }
            return false;
        };
        if (!isSt(pa)) {
            formStop("Откуда: выберите вокзал/станцию из списка");
            return;
        }
        if (!isSt(pb)) {
            formStop("Куда: выберите вокзал/станцию из списка");
            return;
        }
    }
    if (mode === "ship") {
        if (!pa) {
            formStop("Откуда: выберите город из списка");
            return;
        }
        if (!pb) {
            formStop("Куда: выберите город из списка");
            return;
        }
    }
    if (mode === "ship") {
        var nw = shipNavWarnings(pa, pb, date);
        if (nw.length) {
            if (!formAsk("Навигационные ограничения: " + nw.join("; ") + ". Всё равно сохранить?"))
                return;
        }
    }
    var prev = null, i;
    if (editingId) {
        for (i = 0; i < ROUTES.length; i++)
            if (ROUTES[i].id === editingId)
                prev = ROUTES[i];
    }
    var trip = { id: editingId || ("u" + Date.now()), mode: mode, flight: flight, from: pa.label || from, to: pb.label || to, date: date };
    if (time)
        trip.time = time;
    if (mode === "car") {
        trip.carPath = document.getElementById("f-car-path").value || "road";
        if (trip.carPath === "offroad" && carWaypoints.length)
            trip.waypoints = carWaypoints.slice();
        else if (prev && prev.waypoints)
            trip.waypoints = prev.waypoints;
    }
    if (mode === "ship" && carWaypoints.length) {
        trip.waypoints = carWaypoints.slice();
    }
    else if (mode === "ship" && prev && prev.waypoints) {
        trip.waypoints = prev.waypoints;
    }
    if (prev && prev.coords && prev.coords.length >= 2) {
        var coords = (window._editCoords && window._editCoords.length) ? window._editCoords.slice() : prev.coords.slice();
        var tss = parseInt((document.getElementById("trim-start") || {}).value, 10) || 0;
        var tee = parseInt((document.getElementById("trim-end") || {}).value, 10) || 0;
        if (tss > 0 || tee > 0) {
            if (tss + tee >= coords.length) {
                formStop("Обрезка слишком большая");
                return;
            }
            coords = coords.slice(tss, coords.length - tee);
        }
        trip.coords = typeof simplifyTrack === "function" ? simplifyTrack(coords, 8) : coords;
        trip.duration = pathKm(trip.coords).toFixed(1) + " км GPS";
    }
    if (mode === "plane") {
        var ca = airportCodeOf(pa), cb = airportCodeOf(pb);
        if (ca)
            trip.fromCode = ca;
        if (cb)
            trip.toCode = cb;
        var meta = pickedAir && pickedAir.flight === flight ? pickedAir : (prev && prev.flight === flight ? prev : null);
        if (meta && meta.airline)
            trip.airline = meta.airline;
        if (meta && meta.airlineIata)
            trip.airlineIata = meta.airlineIata;
        if (meta && meta.aircraft)
            trip.aircraft = meta.aircraft;
        if (meta && Number(meta.airMin) > 0)
            trip.airMin = Number(meta.airMin);
    }
    return trip;
}
function commitRoute(trip) {
    if (!trip)
        return null;
    var extra = loadExtra().filter(function (x) { return x.id !== trip.id; });
    var i;
    if (editingId || trip.id) {
        var stamp = editingId || trip.id;
        var isBuiltin = false;
        for (i = 0; i < BUILTIN.length; i++)
            if (BUILTIN[i].id === stamp)
                isBuiltin = true;
        if (isBuiltin && deleted.indexOf(stamp) < 0) {
            deleted.push(stamp);
            saveDeleted(deleted);
        }
    }
    extra.push(trip);
    saveExtra(extra);
    setRoutes(assembleRoutes());
    return trip.id;
}
function saveCurrentForm() {
    var trip = buildRouteFromForm();
    if (!trip)
        return;
    fillFlightFacts(trip).then(function (done) {
        commitRoute(done);
        editingId = null;
        selectedTripId = null;
        document.getElementById("modal-title").textContent = t("Новый маршрут");
        closeForm();
        fFrom.value = "";
        fTo.value = "";
        document.getElementById("f-flight").value = "";
        pickedAir = null;
        carWaypoints = [];
        clearPickMarkers();
        setSheet("mid");
        render();
    });
}
var editingId = null;
var pickedAir = null;
function openEdit(id) {
    var r = null, i;
    for (i = 0; i < ROUTES.length; i++)
        if (ROUTES[i].id === id)
            r = ROUTES[i];
    if (!r)
        return;
    var trips = typeof loadTrips === "function" ? loadTrips() : [], tripId = null, ti;
    for (ti = 0; ti < trips.length; ti++) {
        if ((trips[ti].routes || []).indexOf(r.id) >= 0) {
            tripId = trips[ti].id;
            break;
        }
    }
    openTripWindow({ tripId: tripId, editRoute: r });
}
function openFormNew() {
    openTripWindow();
}
/* ——— настройки треков ——— */
function loadTrackSettings() {
    try {
        var s = JSON.parse(localStorage.getItem("travelek-track-settings") || "{}");
        return {
            minDistM: s.minDistM != null ? s.minDistM : 8,
            maxAccM: s.maxAccM != null ? s.maxAccM : 50,
            highAccuracy: s.highAccuracy !== false
        };
    }
    catch (e) {
        return { minDistM: 8, maxAccM: 50, highAccuracy: true };
    }
}
function saveTrackSettings(s) {
    if (typeof safeSetItem === "function")
        safeSetItem("travelek-track-settings", JSON.stringify(s));
    else
        try {
            localStorage.setItem("travelek-track-settings", JSON.stringify(s));
        }
        catch (e) { }
}
function openSettings() {
    var s = loadTrackSettings();
    var el;
    el = document.getElementById("set-min-dist");
    if (el)
        el.value = s.minDistM;
    el = document.getElementById("set-max-acc");
    if (el)
        el.value = s.maxAccM;
    el = document.getElementById("set-hi-acc");
    if (el)
        el.checked = !!s.highAccuracy;
    var sr = document.getElementById("set-strict-routes");
    if (sr)
        sr.checked = isStrictRoutes();
    var nl = document.getElementById("set-nav-limits");
    if (nl)
        nl.checked = navLimitsOn();
    var nz = document.getElementById("set-nav-zones");
    if (nz)
        nz.checked = navZonesOn();
    if (typeof syncMapSwitch === "function")
        syncMapSwitch();
    if (typeof syncLangButtons === "function")
        syncLangButtons();
    document.getElementById("settings-panel").classList.add("on");
    if (typeof window.__fillAccount === "function")
        window.__fillAccount();
    var accountPanel = document.getElementById("account-panel");
    if (accountPanel)
        accountPanel.classList.remove("on");
    var trackPanel = document.getElementById("track-panel");
    if (trackPanel)
        trackPanel.classList.remove("on");
}
var settingsBtn = document.getElementById("settings-btn");
if (settingsBtn)
    settingsBtn.onclick = openSettings;
var accountSettings = document.getElementById("account-settings");
if (accountSettings)
    accountSettings.onclick = openSettings;
document.getElementById("set-close").onclick = function () {
    document.getElementById("settings-panel").classList.remove("on");
};
document.getElementById("set-save").onclick = function () {
    var minEl = document.getElementById("set-min-dist");
    var maxEl = document.getElementById("set-max-acc");
    var hiEl = document.getElementById("set-hi-acc");
    if (minEl && maxEl && hiEl) {
        saveTrackSettings({
            minDistM: Math.max(3, parseFloat(minEl.value) || 8),
            maxAccM: Math.max(10, parseFloat(maxEl.value) || 50),
            highAccuracy: hiEl.checked
        });
    }
    var app = loadAppSettings();
    app.strictRoutes = true;
    var nl = document.getElementById("set-nav-limits");
    if (nl)
        app.navLimits = nl.checked;
    var nz = document.getElementById("set-nav-zones");
    if (nz)
        app.navZones = nz.checked;
    saveAppSettings(app);
    nightOn = true;
    saveMapPrefs();
    if (typeof updateNightLayer === "function")
        updateNightLayer();
    if (typeof applyGlobeEffect === "function")
        applyGlobeEffect();
    if (typeof drawNavZones === "function")
        drawNavZones();
    document.getElementById("settings-panel").classList.remove("on");
};
var setExport = document.getElementById("set-export");
if (setExport)
    setExport.onclick = function () {
        var extra = loadExtra();
        var tracks = extra.filter(function (r) { return r.coords && r.coords.length >= 2; });
        var blob = new Blob([JSON.stringify({ version: 1, exported: new Date().toISOString(), tracks: tracks }, null, 2)], { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "travelek-tracks-" + new Date().toISOString().slice(0, 10) + ".json";
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    };
var setImportBtn = document.getElementById("set-import");
if (setImportBtn)
    setImportBtn.onclick = function () {
        var fin = document.getElementById("set-import-file");
        if (fin)
            fin.click();
    };
var setImportFile = document.getElementById("set-import-file");
if (setImportFile)
    setImportFile.onchange = function (ev) {
        var f = ev.target.files && ev.target.files[0];
        if (!f)
            return;
        var reader = new FileReader();
        reader.onload = function () {
            try {
                var data = JSON.parse(String(reader.result));
                var tracks = data.tracks || data || [];
                if (!Array.isArray(tracks))
                    throw new Error("format");
                var extra = loadExtra();
                var ids = {};
                extra.forEach(function (x) { ids[x.id] = 1; });
                var n = 0;
                tracks.forEach(function (t) {
                    if (!t.coords || t.coords.length < 2)
                        return;
                    if (!t.id)
                        t.id = "imp" + Date.now() + "_" + n;
                    if (ids[t.id])
                        t.id = t.id + "_c" + Date.now();
                    if (!t.mode)
                        t.mode = "walk";
                    if (!t.date)
                        t.date = new Date().toISOString().slice(0, 10);
                    if (!t.from)
                        t.from = "Старт";
                    if (!t.to)
                        t.to = "Финиш";
                    extra.push(t);
                    ids[t.id] = 1;
                    n++;
                });
                saveExtra(extra);
                setRoutes(assembleRoutes());
                render();
                alert("Импортировано треков: " + n);
            }
            catch (e) {
                alert("Не удалось прочитать файл");
            }
            ev.target.value = "";
        };
        reader.readAsText(f);
    };
/* ——— GPS трек (пешком / вело / авто) ——— */
var trackWatch = null, trackPoints = [], trackLine = null, trackPosMarker = null, tracking = false;
function simplifyTrack(pts, minM) {
    if (!pts || pts.length < 3)
        return pts || [];
    minM = minM || 15;
    var out = [pts[0]], i;
    for (i = 1; i < pts.length - 1; i++) {
        var a = out[out.length - 1], b = pts[i];
        if (hav({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }) * 1000 >= minM)
            out.push(b);
    }
    out.push(pts[pts.length - 1]);
    return out;
}
function trackDistKm(pts) {
    var km = 0, i;
    for (i = 1; i < pts.length; i++)
        km += hav({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] });
    return km;
}
function updateTrackLive() {
    var el = document.getElementById("track-live");
    if (!tracking) {
        el.textContent = "Ожидание…";
        return;
    }
    var km = trackDistKm(trackPoints);
    el.textContent = "Точек: " + trackPoints.length + " · " + km.toFixed(2) + " км · идёт запись";
}
function drawTrackLive() {
    if (trackLine) {
        try {
            map.removeLayer(trackLine);
        }
        catch (e) { }
        trackLine = null;
    }
    if (trackPoints.length >= 2) {
        var col = COLORS[document.getElementById("track-mode").value] || COLORS.car;
        trackLine = map.line(trackPoints, { color: col, weight: 4, opacity: 0.9 }).addTo(map);
    }
    if (trackPoints.length) {
        var p = trackPoints[trackPoints.length - 1];
        if (trackPosMarker)
            trackPosMarker.setLatLng(p);
        else
            trackPosMarker = map.dot(p, { radius: 6, color: "#fff", weight: 2, fillColor: "#c44", fillOpacity: 1 }).addTo(map);
    }
}
function startTracking() {
    if (!navigator.geolocation) {
        alert("Геолокация недоступна в этом браузере");
        return;
    }
    trackPoints = [];
    tracking = true;
    document.getElementById("track-start").disabled = true;
    document.getElementById("track-stop").disabled = false;
    document.getElementById("track-btn").classList.add("rec");
    updateTrackLive();
    var ts = loadTrackSettings();
    var minKm = (ts.minDistM || 8) / 1000;
    var maxAcc = ts.maxAccM || 50;
    trackWatch = navigator.geolocation.watchPosition(function (pos) {
        var la = pos.coords.latitude, ln = pos.coords.longitude;
        var acc = pos.coords.accuracy || 999;
        if (acc > maxAcc && trackPoints.length > 3)
            return;
        if (trackPoints.length) {
            var last = trackPoints[trackPoints.length - 1];
            var d = hav({ lat: last[0], lng: last[1] }, { lat: la, lng: ln });
            if (d < minKm)
                return;
        }
        trackPoints.push([la, ln]);
        drawTrackLive();
        updateTrackLive();
        if (trackPoints.length === 1)
            map.setView([la, ln], 15);
    }, function (err) {
        alert("GPS: " + (err.message || "нет доступа. Разрешите геолокацию для Safari."));
        stopTracking(false);
    }, { enableHighAccuracy: !!ts.highAccuracy, maximumAge: 2000, timeout: 15000 });
}
function stopTracking(save) {
    if (trackWatch != null) {
        navigator.geolocation.clearWatch(trackWatch);
        trackWatch = null;
    }
    tracking = false;
    document.getElementById("track-start").disabled = false;
    document.getElementById("track-stop").disabled = true;
    document.getElementById("track-btn").classList.remove("rec");
    if (!save) {
        updateTrackLive();
        return;
    }
    if (trackPoints.length < 2) {
        alert("Слишком мало точек. Пройдите/проехать ещё.");
        updateTrackLive();
        return;
    }
    var mode = document.getElementById("track-mode").value || "car";
    if (mode !== "plane" && mode !== "train" && mode !== "car")
        mode = "car";
    var km = trackDistKm(trackPoints);
    var now = new Date();
    var date = now.toISOString().slice(0, 10);
    var time = ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2);
    var trip = {
        id: "t" + Date.now(),
        mode: mode,
        flight: "Авто-трек",
        from: "Старт " + trackPoints[0][0].toFixed(4) + ", " + trackPoints[0][1].toFixed(4),
        to: "Финиш " + trackPoints[trackPoints.length - 1][0].toFixed(4) + ", " + trackPoints[trackPoints.length - 1][1].toFixed(4),
        date: date,
        time: time,
        coords: simplifyTrack(trackPoints.slice(), (loadTrackSettings().minDistM || 8)),
        duration: km.toFixed(1) + " км GPS"
    };
    var extra = loadExtra();
    extra.push(trip);
    saveExtra(extra);
    setRoutes(assembleRoutes());
    if (trackLine) {
        try {
            map.removeLayer(trackLine);
        }
        catch (e) { }
        trackLine = null;
    }
    if (trackPosMarker) {
        try {
            map.removeLayer(trackPosMarker);
        }
        catch (e) { }
        trackPosMarker = null;
    }
    trackPoints = [];
    updateTrackLive();
    document.getElementById("track-panel").classList.remove("on");
    render();
    alert("Трек сохранён: " + km.toFixed(2) + " км");
}
var trackBtn = document.getElementById("track-btn");
if (trackBtn)
    trackBtn.onclick = function () {
        var p = document.getElementById("track-panel");
        if (p)
            p.classList.toggle("on");
    };
var trackClose = document.getElementById("track-close");
if (trackClose)
    trackClose.onclick = function () {
        if (tracking) {
            if (!confirm("Остановить запись без сохранения?"))
                return;
            stopTracking(false);
        }
        var p = document.getElementById("track-panel");
        if (p)
            p.classList.remove("on");
    };
var trackStart = document.getElementById("track-start");
if (trackStart)
    trackStart.onclick = function () { startTracking(); };
var trackStop = document.getElementById("track-stop");
if (trackStop)
    trackStop.onclick = function () { stopTracking(true); };
window.__reportClient = function (where, message) {
    var text = String(message || "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (!text || /favicon|client-log/i.test(text))
        return;
    var body = JSON.stringify({ where: String(where || "browser").slice(0, 24), message: text });
    try {
        if (navigator.sendBeacon && navigator.sendBeacon("/api/client-log", new Blob([body], { type: "application/json" })))
            return;
    }
    catch (e) { }
    fetch("/api/client-log", { method: "POST", headers: { "content-type": "application/json" }, body: body, keepalive: true }).catch(function () { });
};
window.addEventListener("error", function (ev) {
    if (window.__reportClient)
        window.__reportClient("window", ev && ev.message);
});
window.addEventListener("unhandledrejection", function (ev) {
    var reason = ev && ev.reason;
    if (window.__reportClient)
        window.__reportClient("promise", reason && reason.message ? reason.message : reason);
});
if (typeof ensureFlightPairs === "function")
    ensureFlightPairs();
loadMapPrefs();
setSheet("mid");
if (document.body.getAttribute("data-section") !== "diary") {
    activeTab = "future";
    var bootTabs = document.querySelectorAll(".tab");
    for (var bti = 0; bti < bootTabs.length; bti++) {
        bootTabs[bti].classList.toggle("on", bootTabs[bti].getAttribute("data-tab") === "future");
    }
}
render();
if (typeof applyGlobeEffect === "function")
    applyGlobeEffect();
if (typeof drawNavZones === "function")
    drawNavZones();
setInterval(render, 60000);
/* ——— гарантированные обработчики UI ——— */
(function () {
    function $(id) { return document.getElementById(id); }
    var ab = $("add-btn");
    if (ab)
        ab.onclick = function (e) { e.stopPropagation(); openTripWindow(); };
    var ab2 = $("add-btn-2");
    if (ab2)
        ab2.onclick = function (e) { e.stopPropagation(); openTripWindow(); };
    var dl = $("download-file");
    if (dl) {
        if (location.protocol === "file:")
            dl.style.display = "none";
        dl.onclick = function (e) {
            e.preventDefault();
            e.stopPropagation();
            fetch("./index.html").then(function (r) {
                if (!r.ok)
                    throw new Error("missing");
                return r.blob();
            }).then(function (blob) {
                var file = new File([blob], "travelek.html", { type: "text/html" });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    navigator.share({ files: [file], title: "ТравелЕк" }).catch(function () { });
                    return;
                }
                var a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = "travelek.html";
                document.body.appendChild(a);
                a.click();
                a.remove();
            }).catch(function () {
                alert("Не вышло скачать из этого окна. Откройте приложение в Safari или Chrome и нажмите «Скачать файл» ещё раз.");
            });
        };
    }
    var sb = $("settings-btn");
    if (sb)
        sb.onclick = function (e) { e.stopPropagation(); if (typeof openSettings === "function")
            openSettings(); };
    var tb = $("theme-btn");
    if (tb)
        tb.onclick = function (e) {
            e.stopPropagation();
            var cur = document.documentElement.getAttribute("data-theme") || "dark";
            if (typeof applyTheme === "function")
                applyTheme(cur === "dark" ? "light" : "dark");
        };
    var tr = $("track-btn");
    if (tr)
        tr.onclick = function (e) { e.stopPropagation(); var p = $("track-panel"); if (p)
            p.classList.toggle("on"); };
    var zf = $("z-fit");
    if (zf)
        zf.onclick = function () { if (map && map._isAtlas) {
            if (typeof fitAll === "function")
                fitAll();
            return;
        } if (globeOn && typeof globeFit === "function") {
            globeFit();
            return;
        } if (typeof fitAll === "function")
            fitAll(); };
    var zi = $("z-in");
    if (zi)
        zi.onclick = function () { if (map && map._isAtlas) {
            map.zoomIn();
            return;
        } if (globeOn && typeof globeZoom === "function") {
            globeZoom(1.18);
            return;
        } map.zoomIn(); };
    var zo = $("z-out");
    if (zo)
        zo.onclick = function () { if (map && map._isAtlas) {
            map.zoomOut();
            return;
        } if (globeOn && typeof globeZoom === "function") {
            globeZoom(1 / 1.18);
            return;
        } map.zoomOut(); };
    var tabs = document.querySelectorAll(".tab");
    for (var i = 0; i < tabs.length; i++) {
        tabs[i].onclick = (function (t) {
            return function (e) {
                e.stopPropagation();
                for (var j = 0; j < tabs.length; j++)
                    tabs[j].classList.remove("on");
                t.classList.add("on");
                activeTab = t.getAttribute("data-tab");
                selectedId = null;
                if (typeof render === "function")
                    render();
            };
        })(tabs[i]);
    }
})();
var visited = [];
var visitedRegions = [];
var manualCountries = [];
var offCountries = [];
var manualRegions = [];
var offRegions = [];
var autoCountries = {};
var autoRegions = {};
var regionScope = "";
var countryLayer = null;
var COUNTRY_LIST = null;
var RUSSIA_REGIONS = null;
var CHINA_REGIONS = null;
function loadArr(key) {
    try {
        var a = JSON.parse(localStorage.getItem(key) || "[]");
        return Array.isArray(a) ? a : [];
    }
    catch (e) {
        return [];
    }
}
function saveSets() {
    var pack = function (key, list) {
        var s = JSON.stringify(list);
        if (typeof safeSetItem === "function")
            safeSetItem(key, s);
        else
            try {
                localStorage.setItem(key, s);
            }
            catch (e) { }
    };
    pack("travelek-countries", manualCountries);
    pack("travelek-countries-off", offCountries);
    pack("travelek-regions", manualRegions);
    pack("travelek-regions-off", offRegions);
}
function loadVisited() { return manualCountries.slice(); }
function saveVisited(list) {
    manualCountries = Array.isArray(list) ? list.filter(function (x) { return typeof x === "string"; }) : [];
    saveSets();
    if (typeof syncVisited === "function")
        syncVisited();
}
manualCountries = loadArr("travelek-countries");
offCountries = loadArr("travelek-countries-off");
function canonRegion(id) {
    var alias = {
        "Карачаево-Черкесская Республика": "Карачаево-Черкесия",
        "Республика Карелия": "Карелия",
        "Кемеровская область — Кузбасс": "Кемеровская область",
        "Республика Хакасия": "Хакасия",
        "Республика Адыгея": "Адыгея",
        "Чеченская Республика": "Чечня",
        "Чувашская Республика": "Чувашия",
        "Республика Дагестан": "Дагестан",
        "Республика Ингушетия": "Ингушетия",
        "Кабардино-Балкарская Республика": "Кабардино-Балкария",
        "Республика Калмыкия": "Калмыкия",
        "Республика Марий Эл": "Марий Эл",
        "Республика Мордовия": "Мордовия",
        "Республика Северная Осетия — Алания": "Республика Северная Осетия-Алания",
        "Республика Саха (Якутия)": "Якутия",
        "Республика Татарстан": "Татарстан",
        "Республика Тыва": "Тыва",
        "Удмуртская Республика": "Удмуртия",
        "Республика Бурятия": "Бурятия"
    };
    return alias[id] || id;
}
manualRegions = loadArr("travelek-regions").map(canonRegion);
offRegions = loadArr("travelek-regions-off");
function dropRegionsOfOffCountries() {
    var kept = [], changed = false, i, id, parent;
    for (i = 0; i < manualRegions.length; i++) {
        id = manualRegions[i];
        parent = countryOfRid(id);
        if (parent && offCountries.indexOf(parent) >= 0) {
            if (offRegions.indexOf(id) < 0)
                offRegions.push(id);
            changed = true;
        }
        else
            kept.push(id);
    }
    if (!changed)
        return;
    manualRegions = kept;
    saveSets();
}
function reloadVisited() {
    manualCountries = loadArr("travelek-countries");
    offCountries = loadArr("travelek-countries-off");
    manualRegions = loadArr("travelek-regions").map(canonRegion);
    offRegions = loadArr("travelek-regions-off");
    dropRegionsOfOffCountries();
    if (typeof syncVisited === "function")
        syncVisited();
    if (typeof drawCountries === "function")
        drawCountries();
    if (typeof renderCountryUi === "function")
        renderCountryUi();
    if (typeof render === "function")
        render();
}
window.__reloadVisited = reloadVisited;
(function migrateDiaryPlaces() {
    var iso = { "FRA": "FR", "NOR": "NO", "KOS": "RS", "XK": "RS", "XKX": "RS" };
    var beforeC = manualCountries.join("\n"), beforeO = offCountries.join("\n"), beforeR = manualRegions.join("\n"), beforeRO = offRegions.join("\n");
    var hadTw = false;
    function mapC(id) {
        if (id === "CN-TW" || id === "TW" || id === "TWN") {
            hadTw = true;
            return "CN";
        }
        return iso[id] || id;
    }
    function uniq(list) {
        return list.filter(function (id, i, a) { return id && a.indexOf(id) === i; });
    }
    manualCountries = uniq(manualCountries.map(mapC));
    offCountries = uniq(offCountries.map(function (id) {
        if (id === "CN-TW" || id === "TW" || id === "TWN")
            return "CN";
        return iso[id] || id;
    }));
    function mapR(id) {
        if (id === "Тайвань" || id === "CN-TW" || id === "TW" || id === "TWN")
            return "CN:Тайвань";
        return id;
    }
    manualRegions = manualRegions.map(mapR);
    offRegions = offRegions.map(mapR);
    if (hadTw && manualRegions.indexOf("CN:Тайвань") < 0)
        manualRegions.push("CN:Тайвань");
    if (beforeC !== manualCountries.join("\n") || beforeO !== offCountries.join("\n") || beforeR !== manualRegions.join("\n") || beforeRO !== offRegions.join("\n"))
        saveSets();
    dropRegionsOfOffCountries();
})();
function ringHas(ring, lat, lng) {
    var inside = false, j = ring.length - 1, i, xi, yi, xj, yj, den;
    for (i = 0; i < ring.length; i++) {
        xi = ring[i][0];
        yi = ring[i][1];
        xj = ring[j][0];
        yj = ring[j][1];
        den = (yj - yi) || 1e-12;
        if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / den + xi)
            inside = !inside;
        j = i;
    }
    return inside;
}
function polysOf(c) {
    if (!c || !c.p || !c.p.length || !c.p[0] || !c.p[0][0])
        return [];
    if (Array.isArray(c.p[0][0][0]))
        return c.p;
    return c.p.map(function (ring) { return [ring]; });
}
function polyHas(poly, lat, lng) {
    if (!poly || !poly.length || !ringHas(poly[0], lat, lng))
        return false;
    return true;
}
var COUNTRY_GRID = null;
function countryGrid() {
    if (COUNTRY_GRID && COUNTRY_GRID.src === COUNTRY_LIST)
        return COUNTRY_GRID;
    var cell = {}, STEP = 4, ci, polys, k, ring, t, lng, lat, s, n, w, e, id, la, lo, la0, la1, lo0, lo1;
    function put(key, id) {
        var a = cell[key];
        if (!a) {
            cell[key] = [id];
            return;
        }
        if (a[a.length - 1] !== id && a.indexOf(id) < 0)
            a.push(id);
    }
    for (ci = 0; ci < COUNTRY_LIST.length; ci++) {
        polys = polysOf(COUNTRY_LIST[ci]);
        for (k = 0; k < polys.length; k++) {
            ring = polys[k][0];
            if (!ring || ring.length < 3)
                continue;
            s = 90;
            n = -90;
            w = 180;
            e = -180;
            for (t = 0; t < ring.length; t++) {
                lng = ring[t][0];
                lat = ring[t][1];
                if (lat < s)
                    s = lat;
                if (lat > n)
                    n = lat;
                if (lng < w)
                    w = lng;
                if (lng > e)
                    e = lng;
            }
            id = ci + ":" + k;
            la0 = Math.floor(s / STEP);
            la1 = Math.floor(n / STEP);
            lo0 = Math.floor(w / STEP);
            lo1 = Math.floor(e / STEP);
            if (e - w > 180) {
                lo0 = Math.floor(-180 / STEP);
                lo1 = Math.floor(180 / STEP);
            }
            for (la = la0; la <= la1; la++)
                for (lo = lo0; lo <= lo1; lo++)
                    put(la + ":" + lo, id);
        }
    }
    COUNTRY_GRID = { src: COUNTRY_LIST, cell: cell, step: STEP };
    return COUNTRY_GRID;
}
function gridHits(lat, lng) {
    var g = countryGrid();
    return g.cell[Math.floor(lat / g.step) + ":" + Math.floor(lng / g.step)] || [];
}
function hitCountry(lat, lng, want) {
    var hits = gridHits(lat, lng), i, parts, c, polys, best = null, bestA = 1e18, b, area;
    for (i = 0; i < hits.length; i++) {
        parts = hits[i].split(":");
        c = COUNTRY_LIST[+parts[0]];
        if (!c)
            continue;
        if (want) {
            if (c.i !== want)
                continue;
        }
        else if (c.i === "RU")
            continue;
        polys = polysOf(c);
        if (!polyHas(polys[+parts[1]], lat, lng))
            continue;
        b = c.b || [0, 0, 0, 0];
        area = Math.max(1e-4, (b[2] - b[0]) * Math.min(360, Math.abs(b[3] - b[1])));
        if (area < bestA) {
            bestA = area;
            best = c.i;
        }
    }
    return best;
}
export function countryAt(lat, lng) {
    if (!COUNTRY_LIST)
        return null;
    if (hitCountry(lat, lng, "UA"))
        return "UA";
    var region = regionAtList(RUSSIA_REGIONS, lat, lng, 0.08);
    if (region)
        return "RU";
    if (hitCountry(lat, lng, "RU"))
        return "RU";
    var other = hitCountry(lat, lng, null);
    var tiny = null, tinyD = 1e9, tinyA = 1e18, i, c, b, span, reach, dlt, area;
    for (i = 0; i < COUNTRY_LIST.length; i++) {
        c = COUNTRY_LIST[i];
        if (!c || c.i === "RU" || !c.b)
            continue;
        b = c.b;
        span = Math.max(b[2] - b[0], Math.min(360, Math.abs(b[3] - b[1])));
        if (span > 1.5)
            continue;
        if (lat < b[0] - 0.25 || lat > b[2] + 0.25 || lng < b[1] - 0.25 || lng > b[3] + 0.25)
            continue;
        dlt = regionEdgeDist(c, lat, lng);
        reach = Math.max(0.12, span * 0.55);
        area = Math.max(1e-4, (b[2] - b[0]) * Math.min(360, Math.abs(b[3] - b[1])));
        if (dlt <= reach && (dlt < tinyD - 1e-6 || (Math.abs(dlt - tinyD) < 0.02 && area < tinyA))) {
            tinyD = dlt;
            tiny = c.i;
            tinyA = area;
        }
    }
    if (tiny && (!other || tinyA < 1.2))
        return tiny;
    if (other)
        return other;
    var near = null, nearD = 0.06, i, c, dlt;
    for (i = 0; i < COUNTRY_LIST.length; i++) {
        c = COUNTRY_LIST[i];
        if (c.i === "RU")
            continue;
        if (c.b && (lat < c.b[0] - nearD || lat > c.b[2] + nearD || lng < c.b[1] - nearD || lng > c.b[3] + nearD))
            continue;
        dlt = regionEdgeDist(c, lat, lng);
        if (dlt < nearD) {
            nearD = dlt;
            near = c.i;
        }
    }
    return near;
}
function regionEdgeDist(reg, lat, lng) {
    var polys = polysOf(reg), best = 1e9, k, ring, i, a, b, dx, dy, den, t, d;
    for (k = 0; k < polys.length; k++) {
        ring = polys[k][0];
        if (!ring)
            continue;
        for (i = 1; i < ring.length; i++) {
            a = ring[i - 1];
            b = ring[i];
            dx = b[0] - a[0];
            dy = b[1] - a[1];
            den = dx * dx + dy * dy;
            if (!den)
                d = Math.hypot(lng - a[0], lat - a[1]);
            else {
                t = Math.max(0, Math.min(1, ((lng - a[0]) * dx + (lat - a[1]) * dy) / den));
                d = Math.hypot(lng - (a[0] + t * dx), lat - (a[1] + t * dy));
            }
            if (d < best)
                best = d;
        }
    }
    return best;
}
function regionAtList(list, lat, lng, snap) {
    if (!list)
        return null;
    var best = null, bestA = 1e18, i, reg, b, area, polys, k, wraps;
    for (i = 0; i < list.length; i++) {
        reg = list[i];
        b = reg.b;
        wraps = b && (b[3] - b[1]) > 180;
        if (b) {
            if (lat < b[0] || lat > b[2])
                continue;
            if (!wraps && (lng < b[1] || lng > b[3]))
                continue;
        }
        polys = polysOf(reg);
        for (k = 0; k < polys.length; k++) {
            if (polyHas(polys[k], lat, lng)) {
                area = (b[2] - b[0]) * Math.min(360, b[3] - b[1]);
                if (area < bestA) {
                    bestA = area;
                    best = reg.id;
                }
                break;
            }
        }
    }
    if (!snap)
        return best;
    var near = null, nearD = snap, nearA = 1e18, dlt;
    for (i = 0; i < list.length; i++) {
        reg = list[i];
        b = reg.b;
        if (!b)
            continue;
        wraps = b && (b[3] - b[1]) > 180;
        if (lat < b[0] - snap || lat > b[2] + snap)
            continue;
        if (!wraps && (lng < b[1] - snap || lng > b[3] + snap))
            continue;
        dlt = regionEdgeDist(reg, lat, lng);
        area = (b[2] - b[0]) * Math.min(360, Math.abs(b[3] - b[1]));
        if (dlt <= snap && (dlt < nearD - 1e-6 || (Math.abs(dlt - nearD) < 0.02 && area < nearA))) {
            nearD = dlt;
            near = reg.id;
            nearA = area;
        }
    }
    if (near && (!best || nearA < bestA * 0.5))
        return near;
    return best;
}
function regionAt(lat, lng) { return regionAtList(RUSSIA_REGIONS, lat, lng, 0.11); }
function chinaRegionAt(lat, lng) { return regionAtList(CHINA_REGIONS, lat, lng, 0.11); }
function regionsFor(code) {
    return (typeof REGIONS_BY !== "undefined" && REGIONS_BY && REGIONS_BY[code]) || null;
}
export function regionIn(code, lat, lng) {
    var list = regionsFor(code);
    if (!list)
        return null;
    return regionAtList(list, lat, lng, 0.2);
}
function foldName(s) {
    return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}
function regionCovers(reg, lat, lng) {
    if (!reg)
        return false;
    var b = reg.b, wraps = b && (b[3] - b[1]) > 180;
    if (b) {
        if (lat < b[0] || lat > b[2])
            return false;
        if (!wraps && (lng < b[1] || lng > b[3]))
            return false;
    }
    var polys = polysOf(reg), k;
    for (k = 0; k < polys.length; k++)
        if (polyHas(polys[k], lat, lng))
            return true;
    return false;
}
var AIRPORT_CELL = null;
function airportsNear(lat, lng) {
    if (typeof AIRPORTS === "undefined" || !AIRPORTS)
        return [];
    if (!AIRPORT_CELL) {
        AIRPORT_CELL = {};
        AIRPORTS.forEach(function (a) {
            if (!a || a.lat == null || a.lng == null)
                return;
            var key = Math.round(a.lat) + ":" + Math.round(a.lng);
            (AIRPORT_CELL[key] = AIRPORT_CELL[key] || []).push(a);
        });
    }
    var out = [], la = Math.round(lat), lo = Math.round(lng), dla, dlo, list, i, a, d;
    for (dla = -1; dla <= 1; dla++)
        for (dlo = -1; dlo <= 1; dlo++) {
            list = AIRPORT_CELL[(la + dla) + ":" + (lo + dlo)];
            if (!list)
                continue;
            for (i = 0; i < list.length; i++) {
                a = list[i];
                d = Math.hypot(a.lat - lat, (a.lng - lng));
                if (d <= 0.04)
                    out.push({ a: a, d: d });
            }
        }
    out.sort(function (x, y) { return x.d - y.d; });
    return out;
}
var REGION_NAME_INDEX = null, REGION_NAME_N = -1;
function regionNameIndex() {
    var n = 0, code;
    if (typeof REGIONS_BY !== "undefined" && REGIONS_BY) {
        for (code in REGIONS_BY)
            n += (REGIONS_BY[code] || []).length;
    }
    if (REGION_NAME_INDEX && REGION_NAME_N === n && n)
        return REGION_NAME_INDEX;
    var idx = {};
    if (typeof REGIONS_BY !== "undefined" && REGIONS_BY) {
        for (code in REGIONS_BY)
            (REGIONS_BY[code] || []).forEach(function (reg) {
                var rn = foldName(reg && reg.n);
                if (rn.length < 4)
                    return;
                (idx[rn] = idx[rn] || []).push(reg);
            });
    }
    REGION_NAME_INDEX = idx;
    REGION_NAME_N = n;
    return idx;
}
function regionForAirportName(raw, lat, lng, country) {
    var idx = regionNameIndex();
    var parts = foldName(raw).split(" ");
    var k, phrase, regs, i, reg, c, d, best = null, bestLen = 0;
    if (!parts[0])
        return null;
    for (k = parts.length; k >= 1; k--) {
        phrase = parts.slice(0, k).join(" ");
        if (phrase.length < 4)
            break;
        regs = idx[phrase];
        if (!regs)
            continue;
        for (i = 0; i < regs.length; i++) {
            reg = regs[i];
            c = reg.c || (String(reg.id || "").indexOf(":") > 0 ? String(reg.id).split(":")[0] : "");
            if (country && c && c !== country)
                continue;
            d = regionCovers(reg, lat, lng) ? 0 : regionEdgeDist(reg, lat, lng);
            if (d > 0.5)
                continue;
            if (!best || phrase.length > bestLen || (phrase.length === bestLen && d < best.d)) {
                best = { reg: reg, d: d };
                bestLen = phrase.length;
            }
        }
        if (best)
            break;
    }
    return best ? best.reg : null;
}
function snapRegion(lat, lng, code, maxD) {
    var list = regionsFor(code);
    if (!list)
        return null;
    var best = null, bd = maxD, i, reg, d, b, wraps;
    for (i = 0; i < list.length; i++) {
        reg = list[i];
        b = reg.b;
        if (!b)
            continue;
        wraps = (b[3] - b[1]) > 180;
        if (lat < b[0] - maxD || lat > b[2] + maxD)
            continue;
        if (!wraps && (lng < b[1] - maxD || lng > b[3] + maxD))
            continue;
        if (regionCovers(reg, lat, lng))
            return reg.id;
        d = regionEdgeDist(reg, lat, lng);
        if (d < bd) {
            bd = d;
            best = reg;
        }
    }
    return best ? best.id : null;
}
function regionCountry(reg) {
    if (!reg)
        return "";
    if (reg.c)
        return reg.c;
    var s = String(reg.id || ""), cut = s.indexOf(":");
    return cut > 0 ? s.slice(0, cut) : "";
}
function eachRegion(fn) {
    var code, list, i;
    if (typeof REGIONS_BY === "undefined" || !REGIONS_BY)
        return;
    for (code in REGIONS_BY) {
        list = REGIONS_BY[code] || [];
        for (i = 0; i < list.length; i++)
            fn(list[i]);
    }
}
function regionHit(lat, lng) {
    var best = null, bestA = 1e18;
    eachRegion(function (reg) {
        if (!regionCovers(reg, lat, lng))
            return;
        var b = reg.b || [0, 0, 0, 0];
        var area = Math.max(1e-6, (b[2] - b[0]) * Math.min(360, Math.abs((b[3] - b[1]))));
        if (area < bestA) {
            bestA = area;
            best = reg;
        }
    });
    return best;
}
function nearestCountry(lat, lng, maxD) {
    if (typeof COUNTRY_LIST === "undefined" || !COUNTRY_LIST)
        return null;
    var best = null, bd = maxD, i, c, d, polys, k;
    for (i = 0; i < COUNTRY_LIST.length; i++) {
        c = COUNTRY_LIST[i];
        if (!c || !c.b)
            continue;
        if (lat < c.b[0] - maxD || lat > c.b[2] + maxD || lng < c.b[1] - maxD || lng > c.b[3] + maxD)
            continue;
        if (c.i !== "RU") {
            polys = polysOf(c);
            for (k = 0; k < polys.length; k++)
                if (polyHas(polys[k], lat, lng))
                    return c.i;
        }
        d = regionEdgeDist(c, lat, lng);
        if (d < bd) {
            bd = d;
            best = c.i;
        }
    }
    return best;
}
function nearestRegion(lat, lng, maxD) {
    var best = null, bd = maxD;
    eachRegion(function (reg) {
        var b = reg.b;
        if (!b)
            return;
        if (lat < b[0] - maxD || lat > b[2] + maxD || lng < b[1] - maxD || lng > b[3] + maxD)
            return;
        var d = regionCovers(reg, lat, lng) ? 0 : regionEdgeDist(reg, lat, lng);
        if (d < bd) {
            bd = d;
            best = reg;
        }
    });
    return best;
}
function resolveVisitPoint(lat, lng) {
    var id = null, rid = null;
    if (typeof countryAt === "function")
        id = countryAt(lat, lng);
    if (id)
        rid = regionIn(id, lat, lng);
    if (!rid && typeof regionAt === "function") {
        var ru = regionAt(lat, lng);
        if (ru) {
            rid = ru;
            if (!id)
                id = "RU";
        }
    }
    if (!rid && typeof chinaRegionAt === "function") {
        var cn = chinaRegionAt(lat, lng);
        if (cn) {
            rid = cn;
            if (!id)
                id = "CN";
        }
    }
    if ((!id || !rid) && typeof map !== "undefined" && map && map.regionAt) {
        var h = map.regionAt(lat, lng);
        if (h && h.layer && h.layer !== "W" && h.name) {
            if (!id) {
                if (h.sub === "Россия" || h.layer === "R")
                    id = "RU";
                else if (h.sub === "Китай" || h.layer === "C")
                    id = "CN";
                else if (h.iso)
                    id = h.iso;
                else if (h.sub && typeof COUNTRY_LIST !== "undefined" && COUNTRY_LIST) {
                    for (var ci = 0; ci < COUNTRY_LIST.length; ci++)
                        if (COUNTRY_LIST[ci].n === h.sub) {
                            id = COUNTRY_LIST[ci].i;
                            break;
                        }
                }
            }
            if (!rid && id) {
                var list = regionsFor(id), ri, rn, want = foldName(h.name);
                if (list)
                    for (ri = 0; ri < list.length; ri++) {
                        rn = foldName(list[ri].n);
                        if (rn === want || (want.length >= 4 && (rn.indexOf(want) >= 0 || want.indexOf(rn) >= 0))) {
                            rid = list[ri].id;
                            break;
                        }
                    }
            }
        }
    }
    var nearA = airportsNear(lat, lng), ai, named;
    for (ai = 0; ai < nearA.length; ai++) {
        named = regionForAirportName(nearA[ai].a.n, lat, lng, id);
        if (!named)
            continue;
        rid = named.id;
        if (named.c)
            id = named.c;
        else if (!id)
            id = countryOfRid(named.id);
        break;
    }
    if (!rid && id) {
        var snapped = snapRegion(lat, lng, id, 0.35);
        if (snapped)
            rid = snapped;
    }
    if (!rid) {
        var held = regionHit(lat, lng);
        if (held) {
            var hc = regionCountry(held) || countryOfRid(held.id);
            if (!id || !hc || hc === id) {
                rid = held.id;
                if (!id)
                    id = hc;
            }
        }
    }
    if (!rid) {
        var nearR = nearestRegion(lat, lng, 0.55);
        if (nearR) {
            var rc = regionCountry(nearR) || countryOfRid(nearR.id);
            var nc = id || nearestCountry(lat, lng, 0.7);
            if (!nc || !rc || nc === rc) {
                rid = nearR.id;
                if (!id)
                    id = rc;
            }
        }
    }
    return { id: id, rid: rid };
}
var hoverLayer = null, hoverKey = "", pendingVisit = null;
function ensureHoverLayer() {
    if (!hoverLayer && map && map.group)
        hoverLayer = map.group().addTo(map);
    return hoverLayer;
}
export function countryRecord(id) {
    if (!COUNTRY_LIST)
        return null;
    for (var i = 0; i < COUNTRY_LIST.length; i++)
        if (COUNTRY_LIST[i].i === id)
            return COUNTRY_LIST[i];
    return null;
}
function regionRecord(id) {
    if (!id || typeof REGIONS_BY === "undefined" || !REGIONS_BY)
        return null;
    var code, list, j;
    for (code in REGIONS_BY) {
        list = REGIONS_BY[code];
        for (j = 0; j < list.length; j++)
            if (list[j].id === id)
                return list[j];
    }
    return null;
}
function showMapHover(lat, lng, containerPoint) {
    if (map && map._isAtlas)
        return;
    var cid = countryAt(lat, lng);
    var been = visited && visited.indexOf(cid) >= 0;
    var rid = been && cid ? regionIn(cid, lat, lng) : null;
    var key = (cid || "") + "|" + (rid || "");
    var label = document.getElementById("map-hover-label");
    if (key === hoverKey) {
        if (label && cid && containerPoint) {
            label.style.display = "block";
            label.style.left = (containerPoint.x + 14) + "px";
            label.style.top = (containerPoint.y + 14) + "px";
        }
        return;
    }
    hoverKey = key;
    var hl = ensureHoverLayer();
    if (hl)
        hl.clearLayers();
    if (!cid) {
        if (label)
            label.style.display = "none";
        return;
    }
    var c = countryRecord(cid);
    var cStyle = { color: "#78b9ff", weight: 0, opacity: 0, fillColor: "#5ba3ff", fillOpacity: .10, lineJoin: "round", interactive: false, smoothFactor: 0 };
    if (c && hl && typeof polysOf === "function")
        polysOf(c).forEach(function (poly) { paintOn(hl, poly, cStyle, true); });
    var reg = rid ? regionRecord(rid) : null;
    if (reg && hl) {
        var rStyle = { color: "#72c6ff", weight: 0, opacity: 0, fillColor: "#3189ff", fillOpacity: .43, lineJoin: "round", interactive: false, smoothFactor: 0 };
        polysOf(reg).forEach(function (poly) { paintOn(hl, poly, rStyle, true); });
    }
    if (label) {
        label.textContent = reg ? (regionLabel(reg.n) + " · " + (c ? countryLabel(c) : cid)) : (c ? countryLabel(c) : cid);
        label.style.display = "block";
        if (containerPoint) {
            label.style.left = (containerPoint.x + 14) + "px";
            label.style.top = (containerPoint.y + 14) + "px";
        }
    }
    /* Keep route strokes above the hover polygons; labels may sit above routes. */
    try {
        if (typeof layer !== "undefined" && layer)
            layer.bringToFront();
    }
    catch (e) { }
}
function openVisitPrompt(lat, lng) {
    if (pickTarget || !COUNTRY_LIST || !COUNTRY_LIST.length)
        return;
    var cid = countryAt(lat, lng);
    var hit = map && map.regionAt ? map.regionAt(lat, lng) : null;
    if (hit && hit.layer === "W") {
        var atlasId = hit.iso || "";
        if (hit.name === "Украина")
            atlasId = "UA";
        if (!atlasId && hit.name) {
            var ci;
            for (ci = 0; ci < COUNTRY_LIST.length; ci++)
                if (COUNTRY_LIST[ci].n === hit.name) {
                    atlasId = COUNTRY_LIST[ci].i;
                    break;
                }
        }
        if (atlasId)
            cid = atlasId;
    }
    if (!cid)
        return;
    var been = visited && visited.indexOf(cid) >= 0;
    var regs = regionsFor(cid);
    var rid = been && regs ? regionIn(cid, lat, lng) : null;
    if (been && !rid && hit && hit.layer && hit.layer !== "W" && hit.name && cid)
        rid = cid + ":" + hit.name;
    if (rid && visitedRegions && visitedRegions.indexOf(rid) >= 0)
        return;
    if (!rid && been)
        return;
    var c = countryRecord(cid), reg = rid ? regionRecord(rid) : null;
    var placeName = reg ? (regionLabel(reg.n) + " · " + (c ? countryLabel(c) : cid)) : (c ? countryLabel(c) : cid);
    if (!reg && rid && hit && hit.layer && hit.layer !== "W" && hit.name)
        placeName = hit.name + " · " + (c ? countryLabel(c) : placeName);
    pendingVisit = { countryId: cid, regionId: rid, name: placeName };
    var modal = document.getElementById("visit-confirm");
    var title = document.getElementById("visit-confirm-title");
    var desc = document.getElementById("visit-confirm-desc");
    if (title)
        title.textContent = t("Вы были тут?");
    if (desc)
        desc.textContent = pendingVisit.name;
    if (modal)
        modal.classList.add("on");
}
function closeVisitPrompt() {
    var modal = document.getElementById("visit-confirm");
    if (modal)
        modal.classList.remove("on");
    pendingVisit = null;
}
function confirmVisitedPlace() {
    if (!pendingVisit)
        return;
    var cid = pendingVisit.countryId, rid = pendingVisit.regionId;
    if (rid) {
        offRegions = offRegions.filter(function (id) { return id !== rid; });
        if (manualRegions.indexOf(rid) < 0)
            manualRegions.push(rid);
        if (manualCountries.indexOf(cid) < 0)
            manualCountries.push(cid);
    }
    else if (manualCountries.indexOf(cid) < 0)
        manualCountries.push(cid);
    offCountries = offCountries.filter(function (id) { return id !== cid; });
    saveSets();
    if (activeTab !== "past") {
        activeTab = "past";
        var tabs = document.querySelectorAll(".tab");
        for (var ti = 0; ti < tabs.length; ti++)
            tabs[ti].classList.toggle("on", tabs[ti].getAttribute("data-tab") === "past");
    }
    syncVisited();
    closeVisitPrompt();
    hoverKey = "";
    if (typeof drawCountries === "function")
        drawCountries();
    if (typeof renderCountryUi === "function")
        renderCountryUi();
    if (typeof render === "function")
        render();
}
function countryHint(label) {
    var n = String(label || "").toLowerCase().replace(/ё/g, "е");
    if (!n)
        return "";
    if (/абхаз|сухум|гагра|пицунд|гудаут|очамчир|ткварчел|новый афон/.test(n))
        return "AB";
    if (/южн\S* осет|цхинвал/.test(n))
        return "OS";
    return "";
}
export function syncVisited() {
    if (!COUNTRY_LIST)
        return;
    var geoMark = (COUNTRY_LIST ? COUNTRY_LIST.length : 0) + "/" + (typeof REGIONS_BY !== "undefined" && REGIONS_BY ? Object.keys(REGIONS_BY).length : 0);
    var visitKey = placesVisitKey({
        tab: activeTab,
        selectedTripId: selectedTripId || "",
        manualCountries: manualCountries,
        manualRegions: manualRegions,
        offCountries: offCountries,
        offRegions: offRegions,
        routes: typeof ROUTES !== "undefined" ? ROUTES : [],
        trips: typeof loadTrips === "function" ? loadTrips() : [],
        geo: geoGeneration + "|" + geoMark
    });
    if (syncVisited.memo && syncVisited.memo.key === visitKey) {
        visited = syncVisited.memo.visited;
        visitedRegions = syncVisited.memo.regions;
        autoCountries = syncVisited.memo.autoC;
        autoRegions = syncVisited.memo.autoR;
        return;
    }
    var rows = [];
    (typeof ROUTES !== "undefined" ? ROUTES : []).forEach(function (r) {
        var bag = endpointBag(r);
        rows.push({ id: r.id, date: r.date, time: r.time, arrDate: r.arrDate, arrTime: r.arrTime, countries: bag.countries, regions: bag.regions });
    });
    var marks = marksForTab({
        tab: activeTab === "future" ? "future" : "past",
        routes: rows,
        trips: typeof loadTrips === "function" ? loadTrips() : [],
        manualCountries: manualCountries,
        manualRegions: manualRegions,
        offCountries: offCountries,
        offRegions: offRegions,
        selectedTripId: selectedTripId || "",
        countryOf: countryOfRid
    });
    var autoC = {}, autoR = {};
    rows.forEach(function (r) {
        var show = activeTab === "future" ? isFuture(r) : datedPast(r);
        if (!show)
            return;
        (r.countries || []).forEach(function (id) { autoC[id] = 1; });
        (r.regions || []).forEach(function (id) { autoR[id] = 1; });
    });
    visited = marks.countries;
    visitedRegions = marks.regions;
    autoCountries = autoC;
    autoRegions = autoR;
    syncVisited.memo = { key: visitKey, visited: visited.slice(), regions: visitedRegions.slice(), autoC: autoC, autoR: autoR };
}
function paintPoly(poly, style) {
    if (!poly || !poly[0])
        return;
    var latlngs = poly.map(function (ring) {
        return ring.map(function (pt) { return [pt[1], pt[0]]; });
    });
    map.polygon(latlngs, style).addTo(countryLayer);
}
export function drawCountries() {
    if (map && map._isAtlas && map.setVisited) {
        if (countryLayer)
            countryLayer.clearLayers();
        map.setVisited(visited || [], visitedRegions || [], activeTab === "future" ? "future" : "past", offRegions || []);
        return;
    }
    countryLayer.clearLayers();
    var on = {}, i;
    for (i = 0; i < visited.length; i++)
        on[visited[i]] = 1;
    var amber = { color: "rgba(70,100,120,.35)", weight: 0, opacity: 0, lineJoin: "round", fillColor: "#5d7e96", fillOpacity: .22, interactive: false, smoothFactor: 0 };
    var gold = { color: "#9a4d00", weight: 0, opacity: 0, lineJoin: "round", fillColor: "#c4622d", fillOpacity: .34, interactive: false, smoothFactor: 0 };
    var regional = {};
    if (typeof REGIONS_BY !== "undefined" && REGIONS_BY)
        Object.keys(REGIONS_BY).forEach(function (code) { if (REGIONS_BY[code] && REGIONS_BY[code].length)
            regional[code] = 1; });
    COUNTRY_LIST.forEach(function (c) {
        var been = !!on[c.i];
        if (!been && regional[c.i] && visitedRegions) {
            for (var ri = 0; ri < visitedRegions.length; ri++)
                if (countryOfRid(visitedRegions[ri]) === c.i) {
                    been = true;
                    break;
                }
        }
        if (!been)
            return;
        polysOf(c).forEach(function (poly) { paintPoly(poly, amber); });
    });
    function paintVisited(list) {
        if (!list || !visitedRegions.length)
            return;
        var ron = {};
        visitedRegions.forEach(function (id) { ron[id] = 1; });
        list.forEach(function (reg) {
            if (!ron[reg.id])
                return;
            polysOf(reg).forEach(function (poly) { paintPoly(poly, gold); });
        });
    }
    if (typeof REGIONS_BY !== "undefined" && REGIONS_BY) {
        Object.keys(REGIONS_BY).forEach(function (code) { paintVisited(REGIONS_BY[code]); });
    }
    else {
        paintVisited(RUSSIA_REGIONS);
        paintVisited(CHINA_REGIONS);
    }
    try {
        if (worldLayer)
            worldLayer.bringToBack();
        countryLayer.bringToFront();
    }
    catch (e) { }
    if (typeof stackMapLayers === "function")
        stackMapLayers();
}
function countVisitedRegions(list) {
    var total = list ? list.length : 0, got = 0, i;
    if (list)
        for (i = 0; i < list.length; i++)
            if (visitedRegions && visitedRegions.indexOf(list[i].id) >= 0)
                got++;
    return { total: total, got: got };
}
function regionStatsFor(code) {
    return countVisitedRegions(regionsFor(code));
}
function regionStats() {
    return countVisitedRegions(RUSSIA_REGIONS);
}
function chinaStats() {
    return countVisitedRegions(CHINA_REGIONS);
}
function regionMatches(r, q) {
    if (!q)
        return "";
    if (r.n.toLowerCase().indexOf(q) >= 0)
        return "";
    var cs = r._cities || [], i, loose = null, name;
    for (i = 0; i < cs.length; i++) {
        name = cs[i].toLowerCase();
        if (name.indexOf(q) < 0)
            continue;
        if (name === q || name.indexOf(q) === 0)
            return cs[i];
        if (!loose)
            loose = cs[i];
    }
    if (loose)
        return loose;
    if (q.length >= 2) {
        var wm = worldRegionMap(q);
        if (wm && wm[r.id])
            return wm[r.id];
    }
    return null;
}
function pctOf(got, total) {
    if (!total)
        return "0%";
    return Math.round(100 * got / total) + "%";
}
function renderCountryUi() {
    if (typeof visited === "undefined" || !visited)
        return;
    var count = document.getElementById("countries-count");
    var st = regionStats();
    var cst = chinaStats();
    if (count)
        count.textContent = String(activeTab === "future" ? futurePlaces().countries.length : visited.length);
    var countryTotal = COUNTRY_LIST ? COUNTRY_LIST.length : 0;
    var countryPct = pctOf(visited.length, countryTotal);
    var pctSub = ofCount(visited.length, countryTotal, t("стран"));
    var pctHtml = "<b>" + countryPct + "</b><span>" + pctSub + "</span>";
    var pctEl = document.getElementById("countries-pct");
    if (pctEl)
        pctEl.innerHTML = pctHtml;
    var topPct = document.getElementById("top-pct");
    if (topPct)
        topPct.innerHTML = "<b>" + countryPct + "</b><span>" + pctSub + "</span>";
    var cp = document.getElementById("countries-progress");
    if (cp)
        cp.textContent = countryPct + " · " + pctSub;
    var rp = document.getElementById("region-progress");
    var line = document.getElementById("visit-line");
    var stats = document.getElementById("visit-stats");
    var title = document.getElementById("countries-title");
    var hint = document.getElementById("countries-hint");
    var back = document.getElementById("regions-back");
    var qEl = document.getElementById("country-q");
    var picked = document.getElementById("country-picked");
    var list = document.getElementById("country-list");
    var regions = document.getElementById("region-list");
    var fromBtn = document.getElementById("countries-from-routes");
    var scopeList = regionScope ? regionsFor(regionScope) : null;
    var scopeStats = regionScope ? regionStatsFor(regionScope) : st;
    if (back)
        back.hidden = !regionScope;
    if (title) {
        var scopeCountry = regionScope ? countryRecord(regionScope) : null;
        title.textContent = regionScope ? (scopeCountry ? countryLabel(scopeCountry) : regionScope) : t("Посещённые страны");
    }
    if (regionScope) {
        var scopeNoun = t("регионов");
        var scopeLine = ofCount(scopeStats.got, scopeStats.total, scopeNoun);
        if (hint)
            hint.textContent = scopeLine + " · " + t("Можно найти по городу.");
        if (stats) {
            stats.hidden = false;
            stats.innerHTML = "<b>" + pctOf(scopeStats.got, scopeStats.total) + "</b><span>" + scopeLine + "</span>";
        }
        if (rp)
            rp.textContent = scopeLine;
        if (line)
            line.textContent = pctOf(scopeStats.got, scopeStats.total) + " · " + scopeLine;
    }
    else {
        if (hint)
            hint.textContent = t("Нажмите крестик, чтобы убрать страну или регион из посещённых.");
        if (stats) {
            stats.hidden = false;
            stats.innerHTML = pctHtml;
        }
        if (rp)
            rp.textContent = "";
        if (line)
            line.textContent = countryPct + " · " + pctSub;
    }
    if (qEl && document.activeElement !== qEl)
        qEl.placeholder = regionScope ? t("Регион или город…") : t("Найти страну…");
    else if (qEl && !qEl.value)
        qEl.placeholder = regionScope ? t("Регион или город…") : t("Найти страну…");
    if (picked)
        picked.style.display = regionScope ? "none" : "";
    if (list)
        list.style.display = regionScope ? "none" : "";
    if (regions)
        regions.style.display = regionScope ? "block" : "none";
    if (fromBtn)
        fromBtn.style.display = regionScope ? "none" : "";
    if (!COUNTRY_LIST)
        return;
    var openLabel = document.querySelector("#countries-open span");
    var sec = document.body.getAttribute("data-section");
    if (openLabel)
        openLabel.textContent = (sec !== "stats" && activeTab === "future") ? t("Страны, ожидающие вас") : t("Посещённые страны");
    var countriesPanel = document.getElementById("countries-panel");
    if (!countriesPanel || !countriesPanel.classList.contains("on"))
        return;
    if (activeTab === "future") {
        if (title)
            title.textContent = t("Страны, ожидающие вас");
        if (hint)
            hint.textContent = t("Страны и регионы из будущих маршрутов.");
        if (picked)
            picked.style.display = "none";
        if (regions)
            regions.style.display = "none";
        if (list) {
            var fp = futurePlaces();
            var block = countriesBlock(fp.countries, fp.regions, true);
            list.style.display = "block";
            list.innerHTML = block.html || '<p class="hint">' + t("Пока пусто") + '</p>';
        }
        return;
    }
    var q = (qEl && qEl.value || "").trim().toLowerCase();
    if (regionScope && regions && scopeList) {
        var rowsR = scopeList.filter(function (r) { return regionMatches(r, q) !== null; });
        rowsR.sort(function (a, b) {
            var as = visitedRegions.indexOf(a.id) >= 0 ? 0 : 1, bs = visitedRegions.indexOf(b.id) >= 0 ? 0 : 1;
            if (as !== bs)
                return as - bs;
            return regionLabel(a.n).localeCompare(regionLabel(b.n), currentLang() === "zh" ? "zh" : currentLang());
        });
        regions.innerHTML = rowsR.map(function (r) {
            var on = visitedRegions.indexOf(r.id) >= 0;
            var city = q ? regionMatches(r, q) : "";
            var sub = city ? '<small style="display:block;color:var(--muted);font-weight:500">' + city + '</small>' : "";
            return '<button type="button" class="' + (on ? "on" : "") + '" data-reg="' + r.id + '"><span>' + regionLabel(r.n) + sub + '</span><span' + (on ? ' data-drop-reg="' + r.id + '"' : "") + '>' + (on ? icoX() : "") + '</span></button>';
        }).join("") || '<p class="hint">' + t("Ничего не найдено") + '</p>';
        return;
    }
    if (!picked || !list)
        return;
    var shown = {};
    visited.forEach(function (id) { shown[id] = 1; });
    (visitedRegions || []).forEach(function (id) {
        var c = countryOfRid(id);
        if (c)
            shown[c] = 1;
    });
    var by = {};
    COUNTRY_LIST.forEach(function (c) { by[c.i] = countryLabel(c); });
    var chipIds = visited.filter(function (id) { return shown[id]; });
    COUNTRY_LIST.forEach(function (c) {
        if (shown[c.i] && chipIds.indexOf(c.i) < 0)
            chipIds.push(c.i);
    });
    picked.innerHTML = chipIds.map(function (id) {
        return '<button type="button" data-drop="' + id + '">' + (by[id] || id) + " " + icoX() + "</button>";
    }).join("");
    var rows = COUNTRY_LIST.filter(function (c) {
        if (!q)
            return true;
        return (c.n || "").toLowerCase().indexOf(q) >= 0 || countryLabel(c).toLowerCase().indexOf(q) >= 0 || c.i.toLowerCase().indexOf(q) >= 0;
    });
    rows.sort(function (a, b) {
        var as = shown[a.i] ? 0 : 1, bs = shown[b.i] ? 0 : 1;
        if (as !== bs)
            return as - bs;
        if (a.i === "RU")
            return -1;
        if (b.i === "RU")
            return 1;
        if (a.i === "CN")
            return -1;
        if (b.i === "CN")
            return 1;
        return countryLabel(a).localeCompare(countryLabel(b), currentLang() === "zh" ? "zh" : currentLang());
    });
    if (q)
        rows = rows.slice(0, 80);
    list.innerHTML = rows.map(function (c) {
        var on = !!shown[c.i];
        var regs = regionsFor(c.i);
        if (regs && regs.length) {
            var rs = regionStatsFor(c.i);
            var side = (on ? icoX() + " · " : "") + pctOf(rs.got, rs.total) + " · " + ofCount(rs.got, rs.total, t("регионов"));
            return '<button type="button" class="' + (on ? "on" : "") + '" data-open="' + c.i + '"><span>' + countryLabel(c) + '</span><span' + (on ? ' data-off="' + c.i + '"' : "") + '>' + side + '</span></button>';
        }
        return '<button type="button" class="' + (on ? "on" : "") + '" data-iso="' + c.i + '"><span>' + countryLabel(c) + '</span><span' + (on ? ' data-off="' + c.i + '"' : "") + '>' + (on ? icoX() : "") + '</span></button>';
    }).join("") || '<p class="hint">' + t("Ничего не найдено") + '</p>';
}
function refreshVisitUi() {
    syncVisited();
    drawCountries();
    renderCountryUi();
    if (globeOn && typeof scheduleGlobe === "function")
        scheduleGlobe();
}
function toggleCountry(id) {
    if (!id)
        return;
    if (visited.indexOf(id) >= 0) {
        if (offCountries.indexOf(id) < 0)
            offCountries.push(id);
        manualCountries = manualCountries.filter(function (x) { return x !== id; });
    }
    else {
        offCountries = offCountries.filter(function (x) { return x !== id; });
        if (manualCountries.indexOf(id) < 0)
            manualCountries.push(id);
    }
    saveSets();
    refreshVisitUi();
}
function unvisitCountry(id) {
    if (!id)
        return;
    if (offCountries.indexOf(id) < 0)
        offCountries.push(id);
    manualCountries = manualCountries.filter(function (x) { return x !== id; });
    var seen = {}, regs = regionsFor(id) || [], i, rid;
    for (i = 0; i < regs.length; i++)
        seen[regs[i].id] = 1;
    (visitedRegions || []).forEach(function (x) { if (countryOfRid(x) === id)
        seen[x] = 1; });
    for (rid in seen)
        if (offRegions.indexOf(rid) < 0)
            offRegions.push(rid);
    manualRegions = manualRegions.filter(function (x) { return countryOfRid(x) !== id; });
    saveSets();
    refreshVisitUi();
    if (typeof render === "function")
        render();
}
function toggleRegion(id) {
    if (!id)
        return;
    if (visitedRegions.indexOf(id) >= 0) {
        if (offRegions.indexOf(id) < 0)
            offRegions.push(id);
        manualRegions = manualRegions.filter(function (x) { return x !== id; });
    }
    else {
        offRegions = offRegions.filter(function (x) { return x !== id; });
        if (manualRegions.indexOf(id) < 0)
            manualRegions.push(id);
        var parent = countryOfRid(id);
        if (parent)
            offCountries = offCountries.filter(function (x) { return x !== parent; });
    }
    saveSets();
    refreshVisitUi();
}
function countriesFromRoutes() {
    refreshVisitUi();
    return visited.length;
}
var PLACE_CITIES = [
    { n: "Донецк", lat: 48.0159, lng: 37.8028 }, { n: "Луганск", lat: 48.574, lng: 39.3078 },
    { n: "Мариуполь", lat: 47.097, lng: 37.543 }, { n: "Мелитополь", lat: 46.849, lng: 35.366 },
    { n: "Херсон", lat: 46.635, lng: 32.617 }, { n: "Геническ", lat: 46.175, lng: 34.799 },
    { n: "Бердянск", lat: 46.767, lng: 36.783 }, { n: "Запорожье", lat: 47.839, lng: 35.140 },
    { n: "Гуанчжоу", lat: 23.13, lng: 113.26 }, { n: "Чэнду", lat: 30.67, lng: 104.07 },
    { n: "Сиань", lat: 34.34, lng: 108.94 }, { n: "Ухань", lat: 30.59, lng: 114.31 },
    { n: "Харбин", lat: 45.80, lng: 126.53 }, { n: "Шэньян", lat: 41.81, lng: 123.43 },
    { n: "Чунцин", lat: 29.56, lng: 106.55 }, { n: "Тяньцзинь", lat: 39.13, lng: 117.20 },
    { n: "Нанкин", lat: 32.06, lng: 118.80 }, { n: "Ханчжоу", lat: 30.27, lng: 120.15 },
    { n: "Куньмин", lat: 25.04, lng: 102.71 }, { n: "Урумчи", lat: 43.83, lng: 87.62 },
    { n: "Лхаса", lat: 29.65, lng: 91.12 }, { n: "Хайкоу", lat: 20.02, lng: 110.35 },
    { n: "Наньнин", lat: 22.82, lng: 108.32 }, { n: "Чанша", lat: 28.23, lng: 112.94 },
    { n: "Чжэнчжоу", lat: 34.75, lng: 113.65 }, { n: "Цзинань", lat: 36.65, lng: 117.12 },
    { n: "Фучжоу", lat: 26.07, lng: 119.30 }, { n: "Хэфэй", lat: 31.82, lng: 117.23 },
    { n: "Наньчан", lat: 28.68, lng: 115.86 }, { n: "Тайюань", lat: 37.87, lng: 112.55 },
    { n: "Хух-Хото", lat: 40.84, lng: 111.75 }, { n: "Иньчуань", lat: 38.49, lng: 106.23 },
    { n: "Синин", lat: 36.62, lng: 101.78 }, { n: "Ланьчжоу", lat: 36.06, lng: 103.83 },
    { n: "Гуйян", lat: 26.65, lng: 106.63 }, { n: "Шицзячжуан", lat: 38.04, lng: 114.51 },
    { n: "Чанчунь", lat: 43.82, lng: 125.32 }, { n: "Тайбэй", lat: 25.03, lng: 121.57 },
    { n: "Циндао", lat: 36.10, lng: 120.30 }, { n: "Сямэнь", lat: 24.48, lng: 118.09 },
    { n: "Далянь", lat: 38.91, lng: 121.61 }, { n: "Сучжоу", lat: 31.30, lng: 120.59 },
    { n: "Шэньчжэнь", lat: 22.63, lng: 114.12 }, { n: "Пекин", lat: 39.90, lng: 116.41 },
    { n: "Шанхай", lat: 31.23, lng: 121.47 }
];
function normalizeCountries(items) {
    var iso = { "FRA": "FR", "NOR": "NO" };
    return (items || []).map(function (c) {
        if (iso[c.i])
            c.i = iso[c.i];
        if (c.i === "CN")
            c.n = "Китай";
        return c;
    }).filter(function (c) { return c && c.i && c.i !== "KOS" && c.i !== "TW" && c.i !== "TWN"; });
}
function bindRegionCities() {
    var lists = [], code;
    if (typeof REGIONS_BY !== "undefined" && REGIONS_BY) {
        for (code in REGIONS_BY)
            lists.push(REGIONS_BY[code]);
    }
    else
        lists = [RUSSIA_REGIONS, CHINA_REGIONS];
    var i, by = {};
    for (i = 0; i < lists.length; i++) {
        if (!lists[i])
            continue;
        lists[i].forEach(function (r) { r._cities = []; by[r.id] = r; });
    }
    var seen = {};
    var queue = [];
    function put(raw, lat, lng) {
        if (!raw || lat == null || lng == null || isNaN(lat) || isNaN(lng))
            return;
        var cid = typeof countryAt === "function" ? countryAt(lat, lng) : null;
        var id = cid ? regionIn(cid, lat, lng) : (regionAt(lat, lng) || chinaRegionAt(lat, lng));
        var reg = id && by[id];
        if (!reg || reg._cities.length >= 48)
            return;
        var full = String(raw).replace(/\s+/g, " ").trim();
        var names = [full];
        var cut = full.split(/\s+/)[0];
        if (cut && cut.length >= 3 && cut !== full)
            names.push(cut);
        names.forEach(function (name) {
            var key = id + "|" + name.toLowerCase();
            if (seen[key] || name.toLowerCase() === reg.n.toLowerCase())
                return;
            seen[key] = 1;
            if (reg._cities.length < 48)
                reg._cities.push(name);
        });
    }
    function add(raw, lat, lng) {
        if (!raw || lat == null || lng == null || isNaN(lat) || isNaN(lng))
            return;
        queue.push([raw, lat, lng]);
    }
    function walk(arr, key) {
        if (!arr)
            return;
        for (var j = 0; j < arr.length; j++)
            add(arr[j][key] || arr[j].n || arr[j].name, arr[j].lat, arr[j].lng);
    }
    walk(PLACE_CITIES, "n");
    walk(typeof CITIES !== "undefined" ? CITIES : null, "n");
    walk(typeof CITY_LABELS !== "undefined" ? CITY_LABELS : null, "name");
    walk(typeof AIRPORTS !== "undefined" ? AIRPORTS : null, "n");
    walk(typeof STATIONS !== "undefined" ? STATIONS : null, "n");
    var qi = 0;
    (function step() {
        var t0 = Date.now();
        while (qi < queue.length && Date.now() - t0 < 12) {
            put(queue[qi][0], queue[qi][1], queue[qi][2]);
            qi++;
        }
        if (qi < queue.length)
            setTimeout(step, 0);
    })();
}
function loadGeo(url) {
    return fetch(url).then(function (r) {
        if (!r.ok)
            throw new Error(url);
        return r.json();
    });
}
var PLACE_LABELS = [];
var WORLD_REGIONS = null;
var REGIONS_BY = {};
function indexRegions() {
    REGIONS_BY = {};
    function add(list, code) {
        (list || []).forEach(function (r) {
            if (!r.c)
                r.c = code || (String(r.id).indexOf(":") > 0 ? String(r.id).split(":")[0] : code);
            if (!r.c)
                return;
            (REGIONS_BY[r.c] = REGIONS_BY[r.c] || []).push(r);
        });
    }
    add(RUSSIA_REGIONS, "RU");
    add(CHINA_REGIONS, "CN");
    add(WORLD_REGIONS, "");
    if (map && map.collectRegions) {
        var have = {}, code;
        for (code in REGIONS_BY)
            if (REGIONS_BY[code] && REGIONS_BY[code].length)
                have[code] = 1;
        map.collectRegions(have).forEach(function (r) {
            if (!r || !r.c || have[r.c])
                return;
            (REGIONS_BY[r.c] = REGIONS_BY[r.c] || []).push(r);
        });
    }
}
function bootGeo() {
    var left = 5;
    function finish() {
        if (--left > 0)
            return;
        indexRegions();
        geoGeneration++;
        bindRegionCities();
        syncVisited();
        if (typeof drawWorld === "function")
            drawWorld();
        drawCountries();
        renderCountryUi();
        if (typeof drawCityLabels === "function")
            drawCityLabels();
        if (detailId && workspace?.visible("journey"))
            paintJourney();
        if (workspace?.visible("stats"))
            fillAnalytics();
        if (typeof absorbRoute === "function" && tw && document.getElementById("trip-window") && document.getElementById("trip-window").classList.contains("on")) {
            if (tw.routes)
                tw.routes.forEach(function (r) { absorbRoute(routeById(r.id) || r); });
            if (typeof previewTripPlaces === "function")
                previewTripPlaces();
            else if (typeof paintTripWindow === "function")
                paintTripWindow();
        }
        globeLand = null;
        if (globeOn && typeof scheduleGlobe === "function")
            scheduleGlobe();
        if (typeof scheduleNet === "function")
            scheduleNet();
        if (window.__fillAccount && document.getElementById("account-panel") && document.getElementById("account-panel").classList.contains("on"))
            window.__fillAccount();
    }
    hideBoot();
    if (!countryLayer && map && map.group)
        countryLayer = map.group().addTo(map);
    ensureHoverLayer();
    globeLand = null;
    loadGeo("./geo/countries.json?v=10").then(function (data) {
        COUNTRY_LIST = normalizeCountries(data && data.items);
        if (map && map.setCountryList)
            map.setCountryList(COUNTRY_LIST);
        finish();
        if (typeof render === "function")
            render();
    }).catch(function () { COUNTRY_LIST = COUNTRY_LIST || []; if (map && map.setCountryList)
        map.setCountryList(COUNTRY_LIST); finish(); });
    var rest = function () {
        loadGeo("./geo/russia.json?v=8").then(function (data) {
            RUSSIA_REGIONS = ((data && data.items) || []).map(function (r) { r.id = r.id || r.n; r.c = "RU"; return r; });
            finish();
        }).catch(function () { RUSSIA_REGIONS = []; finish(); });
        loadGeo("./geo/china.json?v=8").then(function (data) {
            CHINA_REGIONS = ((data && data.items) || []).map(function (r) { r.id = r.id || ("CN:" + r.n); r.c = "CN"; return r; });
            finish();
        }).catch(function () { CHINA_REGIONS = []; finish(); });
        loadGeo("./geo/regions.json?v=8").then(function (data) {
            WORLD_REGIONS = ((data && data.items) || []).map(function (r) { r.id = r.id || ((r.c || "") + " " + r.n); return r; });
            finish();
        }).catch(function () { WORLD_REGIONS = []; finish(); });
        loadGeo("./geo/labels.json?v=1").then(function (data) {
            PLACE_LABELS = Array.isArray(data) ? data : ((data && data.items) || []);
            finish();
        }).catch(function () { PLACE_LABELS = []; finish(); });
    };
    if (typeof requestIdleCallback === "function")
        requestIdleCallback(rest, { timeout: 900 });
    else
        setTimeout(rest, 300);
}
function hideBoot() {
    var boot = document.getElementById("boot-screen");
    if (!boot || boot.classList.contains("hide"))
        return;
    boot.classList.add("hide");
    setTimeout(function () { if (boot.parentNode)
        boot.parentNode.removeChild(boot); }, 400);
}
bootGeo();
setTimeout(loadWorldPlaces, 5000);
function syncMapSwitch() {
    var sw = document.getElementById("map-switch");
    if (!sw)
        return;
    sw.classList.toggle("globe", !!globeOn);
    var buttons = sw.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
        var on = buttons[i].getAttribute("data-view") === (globeOn ? "globe" : "map");
        buttons[i].classList.toggle("on", on);
        buttons[i].setAttribute("aria-pressed", on ? "true" : "false");
    }
}
function setMapView(globe) {
    globeOn = !!globe;
    nightOn = true;
    saveMapPrefs();
    syncMapSwitch();
    var settings = document.getElementById("settings-panel");
    if (settings)
        settings.classList.remove("on");
    if (typeof applyGlobeEffect === "function")
        applyGlobeEffect();
    if (globeOn && selectedTripId && !tripPlay.on)
        fitAll();
    if (typeof updateNightLayer === "function")
        updateNightLayer();
}
function setRouteNetwork(opts) {
    if (!map || !map.setNetwork)
        return;
    map.setNetwork(opts || {});
    var roads = document.getElementById("net-roads");
    var rails = document.getElementById("net-rails");
    if (roads && opts && "roads" in opts)
        roads.classList.toggle("on", !!opts.roads);
    if (rails && opts && "rails" in opts)
        rails.classList.toggle("on", !!opts.rails);
}
function bindNetToggles() {
    var roads = document.getElementById("net-roads");
    var rails = document.getElementById("net-rails");
    if (roads)
        roads.onclick = function (e) {
            e.stopPropagation();
            setRouteNetwork({ roads: !roads.classList.contains("on") });
        };
    if (rails)
        rails.onclick = function (e) {
            e.stopPropagation();
            setRouteNetwork({ rails: !rails.classList.contains("on") });
        };
}
bindNetToggles();
var mapSwitch = document.getElementById("map-switch");
if (mapSwitch)
    mapSwitch.onclick = function (e) {
        var b = e.target.closest("button");
        if (!b)
            return;
        setMapView(b.getAttribute("data-view") === "globe");
    };
syncMapSwitch();
function openLegal(which) {
    var panel = document.getElementById("legal-panel");
    if (!panel)
        return;
    panel.classList.add("on");
    var terms = document.getElementById("legal-terms");
    var privacy = document.getElementById("legal-privacy");
    if (terms)
        terms.hidden = which === "privacy";
    if (privacy)
        privacy.hidden = which !== "privacy";
    var title = document.getElementById("legal-title");
    if (title)
        title.textContent = which === "privacy" ? t("Обработка данных") : t("Пользовательское соглашение");
}
document.querySelectorAll("[data-legal]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        openLegal(btn.getAttribute("data-legal"));
    });
});
var legalClose = document.getElementById("legal-close");
if (legalClose)
    legalClose.onclick = function () { document.getElementById("legal-panel").classList.remove("on"); };
var legalOk = document.getElementById("legal-ok");
if (legalOk)
    legalOk.onclick = function () {
        var box = document.getElementById("file-login-legal");
        if (box) {
            box.checked = true;
            box.dispatchEvent(new Event("change", { bubbles: true }));
        }
        document.getElementById("legal-panel").classList.remove("on");
    };
var countriesOpen = document.getElementById("countries-open");
if (countriesOpen)
    countriesOpen.onclick = function (e) {
        e.stopPropagation();
        regionScope = "";
        var p = document.getElementById("countries-panel");
        if (p)
            p.classList.add("on");
        var s = document.getElementById("settings-panel");
        if (s)
            s.classList.remove("on");
        var t = document.getElementById("track-panel");
        if (t)
            t.classList.remove("on");
        renderCountryUi();
    };
var countriesClose = document.getElementById("countries-close");
if (countriesClose)
    countriesClose.onclick = function () {
        regionScope = "";
        document.getElementById("countries-panel").classList.remove("on");
    };
var regionsBack = document.getElementById("regions-back");
if (regionsBack)
    regionsBack.onclick = function () {
        regionScope = "";
        var qEl = document.getElementById("country-q");
        if (qEl)
            qEl.value = "";
        renderCountryUi();
    };
var countryQ = document.getElementById("country-q");
if (countryQ)
    countryQ.oninput = function () { renderCountryUi(); };
var countryList = document.getElementById("country-list");
if (countryList)
    countryList.onclick = function (e) {
        var off = e.target.closest("[data-off]");
        if (off) {
            unvisitCountry(off.getAttribute("data-off"));
            return;
        }
        var open = e.target.closest("[data-open]");
        if (open) {
            var oid = open.getAttribute("data-open") || "RU";
            if (visited.indexOf(oid) < 0) {
                toggleCountry(oid);
                return;
            }
            regionScope = oid;
            var qEl = document.getElementById("country-q");
            if (qEl)
                qEl.value = "";
            renderCountryUi();
            return;
        }
        var b = e.target.closest("[data-iso]");
        if (!b)
            return;
        toggleCountry(b.getAttribute("data-iso"));
    };
if (countryList) {
    var swipe = null;
    countryList.addEventListener("pointerdown", function (e) {
        var row = e.target.closest("button.on");
        if (!row)
            return;
        swipe = { row: row, x: e.clientX, y: e.clientY, dx: 0, id: row.getAttribute("data-iso") || row.getAttribute("data-open") };
    });
    countryList.addEventListener("pointermove", function (e) {
        if (!swipe)
            return;
        var dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
            swipe.row.style.transform = "";
            swipe = null;
            return;
        }
        if (dx > 0)
            dx = 0;
        if (dx < -110)
            dx = -110;
        swipe.dx = dx;
        swipe.row.style.transform = "translateX(" + dx + "px)";
    });
    function endSwipe() {
        if (!swipe)
            return;
        var id = swipe.id, dx = swipe.dx, row = swipe.row;
        swipe = null;
        if (dx < -64 && id) {
            countryList._swiped = 1;
            unvisitCountry(id);
            return;
        }
        row.style.transform = "";
    }
    countryList.addEventListener("pointerup", endSwipe);
    countryList.addEventListener("pointercancel", endSwipe);
    countryList.addEventListener("click", function (e) {
        if (!countryList._swiped)
            return;
        countryList._swiped = 0;
        e.preventDefault();
        e.stopPropagation();
    }, true);
}
var regionList = document.getElementById("region-list");
if (regionList)
    regionList.onclick = function (e) {
        var off = e.target.closest("[data-drop-reg]");
        if (off) {
            var rid = off.getAttribute("data-drop-reg");
            if (rid && visitedRegions.indexOf(rid) >= 0)
                toggleRegion(rid);
            return;
        }
        var b = e.target.closest("[data-reg]");
        if (!b)
            return;
        toggleRegion(b.getAttribute("data-reg"));
    };
var countryPicked = document.getElementById("country-picked");
if (countryPicked)
    countryPicked.onclick = function (e) {
        var b = e.target.closest("button");
        if (!b)
            return;
        unvisitCountry(b.getAttribute("data-drop"));
    };
var fromRoutes = document.getElementById("countries-from-routes");
if (fromRoutes)
    fromRoutes.onclick = function () {
        var n = countriesFromRoutes();
        var st = regionStats();
        var cst = chinaStats();
        alert("По маршрутам: " + n + " стран" + (st.total ? (", Россия " + st.got + " из " + st.total) : "") + (cst.total ? (", Китай " + cst.got + " из " + cst.total) : ""));
    };
window.__travelekStats = function () {
    var kmP = 0, kmT = 0, kmC = 0, i, r, g;
    for (i = 0; i < (ROUTES || []).length; i++) {
        r = ROUTES[i];
        g = typeof buildGeoSync === "function" ? buildGeoSync(r) : null;
        if (!g)
            continue;
        if (r.mode === "plane")
            kmP += g.km || 0;
        else if (r.mode === "car")
            kmC += g.km || 0;
        else
            kmT += g.km || 0;
    }
    var st = regionStats();
    return { routes: ROUTES.length, countries: visited.length, regions: st, plane: Math.round(kmP), train: Math.round(kmT), car: Math.round(kmC) };
};
window.__packStats = function (pack) {
    function arr(key) {
        try {
            var a = JSON.parse((pack && pack[key]) || "[]");
            return Array.isArray(a) ? a : [];
        }
        catch (e) {
            return [];
        }
    }
    var del = arr("travelek-del");
    var routes = arr("travelek-extra").filter(function (r) { return r && del.indexOf(r.id) < 0; });
    var kmP = 0, kmT = 0, kmC = 0, autoC = {}, autoR = {};
    function hit(lat, lng) {
        if (typeof countryAt !== "function")
            return;
        var id = countryAt(lat, lng);
        if (!id)
            return;
        autoC[id] = 1;
        if (id === "RU" && typeof regionAt === "function") {
            var rid = regionAt(lat, lng);
            if (rid)
                autoR[rid] = 1;
        }
        else if (id === "CN" && typeof chinaRegionAt === "function") {
            var cid = chinaRegionAt(lat, lng);
            if (cid)
                autoR[cid] = 1;
        }
    }
    routes.forEach(function (r) {
        var g = typeof buildGeoSync === "function" ? buildGeoSync(r) : null;
        if (g) {
            if (r.mode === "plane")
                kmP += g.km || 0;
            else if (r.mode === "car")
                kmC += g.km || 0;
            else
                kmT += g.km || 0;
            if (g.coords) {
                var step = Math.max(1, Math.floor(g.coords.length / 24));
                for (var i = 0; i < g.coords.length; i += step)
                    hit(g.coords[i][0], g.coords[i][1]);
            }
        }
        if (typeof place === "function") {
            var a = place(r.from, r.fromCode), b = place(r.to, r.toCode);
            if (a)
                hit(a.lat, a.lng);
            if (b)
                hit(b.lat, b.lng);
        }
    });
    var offC = arr("travelek-countries-off"), offR = arr("travelek-regions-off");
    var countries = {}, regions = {};
    Object.keys(autoC).forEach(function (id) { if (offC.indexOf(id) < 0)
        countries[id] = 1; });
    arr("travelek-countries").forEach(function (id) { if (offC.indexOf(id) < 0)
        countries[id] = 1; });
    Object.keys(autoR).forEach(function (id) { if (offR.indexOf(id) < 0)
        regions[id] = 1; });
    arr("travelek-regions").forEach(function (id) { if (offR.indexOf(id) < 0)
        regions[id] = 1; });
    var ruRegs = 0;
    Object.keys(regions).forEach(function (id) {
        if (String(id).indexOf("CN:") === 0) {
            if (offC.indexOf("CN") < 0)
                countries.CN = 1;
        }
        else
            ruRegs++;
    });
    if (ruRegs && offC.indexOf("RU") < 0)
        countries.RU = 1;
    return {
        routesList: routes,
        routes: routes.length,
        countries: Object.keys(countries).length,
        regions: ruRegs,
        kmPlane: Math.round(kmP),
        kmTrain: Math.round(kmT),
        kmCar: Math.round(kmC)
    };
};
export function loadTrips() {
    try {
        var a = JSON.parse(localStorage.getItem("travelek-trips") || "[]");
        return Array.isArray(a) ? a : [];
    }
    catch (e) {
        return [];
    }
}
function saveTrips(list) {
    if (typeof safeSetItem === "function")
        safeSetItem("travelek-trips", JSON.stringify(list || []));
    else
        try {
            localStorage.setItem("travelek-trips", JSON.stringify(list || []));
        }
        catch (e) { }
}
function countryOfRid(rid) {
    var rec = typeof regionRecord === "function" ? regionRecord(rid) : null;
    if (rec && rec.c)
        return rec.c;
    var s = String(rid || ""), cut = s.indexOf(":");
    return cut > 0 ? s.slice(0, cut) : "RU";
}
function futurePlaces() {
    var countries = [], regions = [], sc = {}, sr = {};
    (ROUTES || []).forEach(function (r) {
        if (typeof isFuture === "function" && !isFuture(r))
            return;
        var bag = endpointBag(r);
        bag.countries.forEach(function (id) { if (!sc[id]) {
            sc[id] = 1;
            countries.push(id);
        } });
        bag.regions.forEach(function (id) { if (!sr[id]) {
            sr[id] = 1;
            regions.push(id);
        } });
    });
    return { countries: countries, regions: regions };
}
function endpointBag(r) {
    if (!r)
        return { countries: [], regions: [] };
    var bagKey = geoGeneration + "|" + routeBagKey(r);
    if (r._bag && r._bagKey === bagKey && COUNTRY_LIST)
        return r._bag;
    var countries = [], regions = [], sc = {}, sr = {};
    function hit(lat, lng) {
        if (lat == null || lng == null || isNaN(lat) || isNaN(lng) || typeof countryAt !== "function")
            return;
        lat = +lat;
        lng = +lng;
        var got = resolveVisitPoint(lat, lng);
        var cid = got.id, rid = got.rid;
        if (!cid && rid && typeof countryOfRid === "function")
            cid = countryOfRid(rid);
        if (cid && !sc[cid]) {
            sc[cid] = 1;
            countries.push(cid);
        }
        if (rid && !sr[rid]) {
            sr[rid] = 1;
            regions.push(rid);
        }
    }
    function hitPt(pt) { if (pt)
        hit(pt.lat, pt.lng); }
    function hitPair(p) {
        if (!p)
            return;
        if (p.lat != null)
            hit(p.lat, p.lng);
        else
            hit(p[0], p[1]);
    }
    (r.waypoints || []).forEach(hitPair);
    if (r && r.coords && r.coords.length) {
        hitPair(r.coords[0]);
        hitPair(r.coords[r.coords.length - 1]);
    }
    if (typeof buildGeoSync === "function") {
        try {
            var g = buildGeoSync(r);
            if (g) {
                hitPt(g.a);
                hitPt(g.b);
            }
        }
        catch (e) { }
    }
    if (typeof place === "function") {
        hitPt(place(r.from, r.fromCode));
        hitPt(place(r.to, r.toCode));
        var ha = countryHint(r.from), hb = countryHint(r.to);
        if (ha && !sc[ha]) {
            sc[ha] = 1;
            countries.push(ha);
        }
        if (hb && !sc[hb]) {
            sc[hb] = 1;
            countries.push(hb);
        }
    }
    // Incheon lies on reclaimed land outside the simplified coast polygon.
    // Airport metadata may supply the country without editing atlas geometry.
    for (const [code, label] of [[r.fromCode, r.from], [r.toCode, r.to]]) {
        const iata = String(code || String(label || "").match(/(?:^|\()([a-z]{3})\)?$/i)?.[1] || "").toUpperCase();
        if (iata === "ICN" && !sc.KR) {
            sc.KR = 1;
            countries.push("KR");
        }
    }
    var bag = { countries: countries, regions: regions };
    if (COUNTRY_LIST) {
        r._bag = bag;
        r._bagKey = bagKey;
    }
    return bag;
}
function placeRows(tab) {
    var rows = [], seen = {};
    function add(key, title, sub) {
        if (!key || seen[key])
            return;
        seen[key] = 1;
        rows.push({ key: key, title: title, sub: sub || "" });
    }
    if (tab === "future") {
        (ROUTES || []).forEach(function (r) {
            if (typeof isFuture === "function" && !isFuture(r))
                return;
            var bag = endpointBag(r);
            bag.regions.forEach(function (rid) {
                var rec = regionRecord(rid), c = countryRecord(countryOfRid(rid));
                add(rid, rec ? regionLabel(rec.n) : rid, c ? countryLabel(c) : "");
            });
            bag.countries.forEach(function (cid) {
                var has = bag.regions.some(function (rid) { return countryOfRid(rid) === cid; });
                if (has)
                    return;
                var c = countryRecord(cid);
                add(cid, c ? countryLabel(c) : cid, "");
            });
        });
        return rows;
    }
    (visitedRegions || []).forEach(function (rid) {
        var rec = regionRecord(rid), c = countryRecord(countryOfRid(rid));
        add(rid, rec ? regionLabel(rec.n) : rid, c ? countryLabel(c) : "");
    });
    (visited || []).forEach(function (cid) {
        var has = false, i;
        for (i = 0; i < (visitedRegions || []).length; i++)
            if (countryOfRid(visitedRegions[i]) === cid) {
                has = true;
                break;
            }
        if (has)
            return;
        var c = countryRecord(cid);
        add(cid, c ? countryLabel(c) : cid, "");
    });
    return rows;
}
function modeColor(mode) { return (typeof COLORS !== "undefined" && COLORS[mode]) || "#1d4ed8"; }
function realFlight(r) {
    if (!r || r.mode !== "plane")
        return false;
    var no = String(r.flight || "").trim();
    if (!no || no === "Flight")
        return false;
    return !!(r.airline || r.aircraft || r.airMin);
}
function icoX() {
    return '<svg class="ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>';
}
function icoCheck() {
    return '<svg class="ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12.5 9.2 17 19 7" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function icoEdit() {
    return '<svg class="ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 16.5V20h3.5L18.8 8.7l-3.5-3.5L4 16.5z" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/></svg>';
}
function modeMark(mode) {
    var d = mode === "train"
        ? "M8 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm-1 3v4h10V6a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1zm3 12 2 3h-4l2-3zm4 0 2 3h-4l2-3z"
        : mode === "car"
            ? "M5 13 7 8a2 2 0 0 1 2-1h6a2 2 0 0 1 2 1l2 5v4h-2a1.5 1.5 0 0 1-1.5-1.5h-7A1.5 1.5 0 0 1 7 17H5v-4zm2.2.2a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6zm9.6 0a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6z"
            : "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z";
    if (mode !== "plane" && mode !== "train" && mode !== "car")
        return "";
    return '<svg class="mode-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
}
function cmpDate(a, b) { return ((a && a.date || "") + " " + (a && a.time || "")).localeCompare((b && b.date || "") + " " + (b && b.time || "")); }
function routeText(r) {
    return '<div class="route-line' + (realFlight(r) ? " real" : "") + '" data-route-edit="' + r.id + '">' +
        '<button type="button" class="route-x icon-btn" data-route-del="' + r.id + '" data-i18n-title="Удалить" aria-label="' + t("Удалить") + '" title="' + t("Удалить") + '"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg></button>' +
        modeMark(r.mode) + '<span>' + escLabel(shownPlace(r.from || "") + " → " + shownPlace(r.to || "")) + (r.date ? " · " + escLabel(r.date) : "") + '</span></div>';
}
var undoTimer = null, undoId = null, undoRecord = null;
function showUndo(id) {
    undoId = id;
    var toast = document.getElementById("undo-toast");
    if (!toast)
        return;
    toast.hidden = false;
    if (undoTimer)
        clearTimeout(undoTimer);
    undoTimer = setTimeout(function () { toast.hidden = true; undoId = null; undoRecord = null; }, 5000);
}
function undoDelete() {
    if (!undoId)
        return;
    var id = undoId;
    if (!undoRecord || undoRecord.owner !== localStorage.getItem("travelek-session"))
        return;
    const { route, at, links } = undoRecord;
    const extra = loadExtra(), trips = loadTrips();
    if (route && !extra.some(r => r.id === id)) {
        extra.splice(at, 0, route);
        saveExtra(extra);
    }
    for (const trip of trips) {
        if (links.has(trip.id) && !trip.routes.includes(id))
            trip.routes.splice(links.get(trip.id), 0, id);
    }
    if (links.size)
        saveTrips(trips);
    undoRecord = null;
    var i = deleted.indexOf(id);
    if (i >= 0)
        deleted.splice(i, 1);
    saveDeleted(deleted);
    setRoutes(assembleRoutes());
    undoId = null;
    var toast = document.getElementById("undo-toast");
    if (toast)
        toast.hidden = true;
    render();
}
function deleteRoute(id) {
    if (!id)
        return;
    if (!formAsk("Удалить маршрут?"))
        return;
    rememberDeleted(deleted, id).forEach(function (x) { if (deleted.indexOf(x) < 0)
        deleted.push(x); });
    saveDeleted(deleted);
    const extra = loadExtra(), at = extra.findIndex(r => r.id === id);
    var trips = loadTrips(), changed = false, ti, left;
    const links = new Map();
    for (const tp of trips) {
        const index = (tp.routes || []).indexOf(id);
        if (index >= 0)
            links.set(tp.id, index);
    }
    undoRecord = { owner: localStorage.getItem("travelek-session"), route: extra[at], at, links };
    saveExtra(withoutRoute(extra, id));
    for (ti = 0; ti < trips.length; ti++) {
        left = (trips[ti].routes || []).filter(function (x) { return x !== id; });
        if (left.length !== (trips[ti].routes || []).length) {
            trips[ti].routes = left;
            changed = true;
        }
    }
    if (changed)
        saveTrips(trips);
    setRoutes(assembleRoutes());
    if (selectedId === id)
        selectedId = null;
    showUndo(id);
    if (typeof layer !== "undefined" && layer && layer.clearLayers)
        layer.clearLayers();
    render();
}
function routeCardHtml(r) {
    var fut = isFuture(r), g = buildGeoSync(r), km = g ? Math.round(g.km) : 0;
    var bc = r.mode === "plane" ? "pl" : (r.mode === "car" ? "car" : (r.mode === "walk" ? "wk" : (r.mode === "bike" ? "bk" : (r.mode === "ship" ? "sh" : "tr"))));
    var fromL = g && g.a ? shortPlaceLabel(r.from, g.a.lat, g.a.lng) : shortPlaceLabel(r.from);
    var toL = g && g.b ? shortPlaceLabel(r.to, g.b.lat, g.b.lng) : shortPlaceLabel(r.to);
    var dur = formatTripDuration(r, km);
    var kmNote = g && g.railMiss ? (" · " + t("Железнодорожный путь не подтверждён")) : (g && g.roadMiss ? (" · " + t("Автомобильный путь не подтверждён")) : (km ? " · " + km.toLocaleString(currentLang() === "en" ? "en" : "ru-RU") + " " + t("км") : ""));
    var air = "";
    if (r.mode === "plane") {
        var code = airlineCode(r.airline, r.flight, r.airlineIata);
        var logo = code ? '<img class="card-logo" alt="" src="https://pics.avs.io/al_square/64/64/' + code + '.png">' : "";
        var title = airlineTitle(r.airline, r.flight, r.airlineIata);
        var model = String(r.aircraft || "").trim();
        var text = [title, model].filter(Boolean).join(" · ") || "Нет данных рейса";
        air = '<div class="card-air">' + logo + planeSvg(planeKind(model)) + "<b>" + escLabel(text) + "</b></div>";
    }
    return '<div class="row ' + (selectedId === r.id ? "on " : "") + (fut ? "future " : "") + (realFlight(r) ? "real" : "") + '" data-id="' + r.id + '">' +
        '<button type="button" class="edit icon-btn" data-edit="' + r.id + '" data-i18n-title="Изменить" aria-label="' + t("Изменить") + '" title="' + t("Изменить") + '">' + icoEdit() + '</button>' +
        '<button type="button" class="del icon-btn" data-del="' + r.id + '" data-i18n-title="Удалить" aria-label="' + t("Удалить") + '" title="' + t("Удалить") + '">' + icoX() + '</button>' +
        '<div class="title">' + modeMark(r.mode) + '<span>' + fromL + " → " + toL + "</span></div>" +
        '<div class="meta"><span class="badge ' + bc + '">' + (r.flight || r.mode) + "</span>" +
        (fut ? '<span class="badge fut">' + t("скоро") + '</span>' : "") + " " + (r.date || "") +
        (r.time ? " · " + r.time : "") + kmNote + (dur ? " · " + dur : "") + "</div>" + air + "</div>";
}
function tripYear(tp, tab) {
    var routes = tripRoutesFor(tp, tab), y = "", i, d;
    for (i = 0; i < routes.length; i++) {
        d = (routes[i].date || "").slice(0, 4);
        if (d && (!y || (tab === "future" ? d < y : d > y)))
            y = d;
    }
    return y;
}
function tripSortKey(tp, tab) {
    var routes = tripRoutesFor(tp, tab === "trips" ? null : tab), d = "", i;
    for (i = 0; i < routes.length; i++)
        if (routes[i].date && (!d || routes[i].date < d))
            d = routes[i].date;
    return d || "9999-99-99";
}
function paintSheetList(el, list) {
    if (!el)
        return;
    var qEl = document.getElementById("diary-q"), mEl = document.getElementById("diary-mode");
    var q = qEl ? String(qEl.value || "").trim().toLowerCase() : "";
    var mf = mEl ? mEl.value : "";
    if (q || mf) {
        list = list.filter(function (r) {
            if (mf && r.mode !== mf)
                return false;
            if (q) {
                var hay = ((r.from || "") + " " + (r.to || "") + " " + (r.date || "")).toLowerCase();
                if (hay.indexOf(q) < 0)
                    return false;
            }
            return true;
        });
    }
    var tab = activeTab;
    var nowY = String(new Date().getFullYear());
    var yf = typeof yearFilter !== "undefined" ? yearFilter : "all";
    const matchingIds = new Set(list.map(r => r.id));
    var trips = loadTrips().filter(function (tp) {
        if (tab !== "trips" && !tripInTab(tp, tab))
            return false;
        if ((q || mf || modeFilter !== "all") && !(tp.routes || []).some(id => matchingIds.has(id)) && !(q && !mf && modeFilter === "all" && String(tp.title || "").toLowerCase().includes(q)))
            return false;
        if (yf && yf !== "all" && tripYear(tp, tab) !== yf)
            return false;
        return true;
    });
    var groups = {}, order = [], html = "", i, tp, y;
    for (i = 0; i < trips.length; i++) {
        tp = trips[i];
        y = tripYear(tp, tab) || nowY;
        if (tab === "future" && y < nowY)
            continue;
        if (!groups[y]) {
            groups[y] = [];
            order.push(y);
        }
        groups[y].push(tp);
    }
    order.sort(function (a, b) { return tab === "future" ? a.localeCompare(b) : b.localeCompare(a); });
    var looseBy = {}, usedIds = tab === "trips" ? null : usedRouteIds();
    if (usedIds) {
        list.forEach(function (r) {
            if (usedIds[r.id])
                return;
            var ry = (r.date || "").slice(0, 4) || nowY;
            if (tab === "future" && ry < nowY)
                return;
            if (!groups[ry]) {
                groups[ry] = [];
                order.push(ry);
            }
            (looseBy[ry] = looseBy[ry] || []).push(r);
        });
        order.sort(function (a, b) { return tab === "future" ? a.localeCompare(b) : b.localeCompare(a); });
    }
    for (i = 0; i < order.length; i++) {
        y = order[i];
        groups[y].sort(function (a, b) { return tripSortKey(a, tab).localeCompare(tripSortKey(b, tab)); });
        html += '<div class="year">' + y + '</div>';
        groups[y].forEach(function (one) { html += tripCard(one, tab === "trips" ? null : tab); });
        (looseBy[y] || []).sort(cmpDate).forEach(function (r) { html += routeText(r); });
    }
    var loose = tab === "trips" ? "" : looseBlock(tab, list);
    if (!html && !loose) {
        el._signature = null;
        if (!(ROUTES || []).length) {
            el.innerHTML = '<div class="empty-hero"><h3>' + t("Пока нет поездок") + '</h3><p>' + t("Добавьте первый маршрут — самолёт, поезд или авто.") + '</p><button type="button" id="empty-add">' + t("Добавить первую поездку") + '</button></div>';
        }
        else {
            el.innerHTML = '<div class="empty"><p>' + (tab === "future" ? t("Нет предстоящих маршрутов. Откройте «Прошлые» или добавьте новый.") : (tab === "trips" ? t("Поездок пока нет") : t("В прошлых пока пусто"))) + '</p><button type="button" id="empty-add">' + t("Добавить поездку") + '</button></div>';
        }
        var ea = document.getElementById("empty-add");
        if (ea)
            ea.onclick = function () { openTripWindow(); };
        return;
    }
    if (el._signature === html + loose && el.firstElementChild)
        return;
    el._signature = html + loose;
    el.innerHTML = html + loose;
    var ids = [], rows = el.querySelectorAll(".row[data-id]"), ri;
    for (ri = 0; ri < rows.length; ri++)
        ids.push(rows[ri].getAttribute("data-id"));
    var sig = ids.join(",");
    if (sig !== (el.getAttribute("data-ids") || "")) {
        el.setAttribute("data-ids", sig);
        for (ri = 0; ri < rows.length; ri++) {
            rows[ri].style.animationDelay = Math.min(ri, 10) * 35 + "ms";
            rows[ri].classList.add("card-in");
        }
    }
    el.querySelectorAll(".row[data-id]").forEach(function (row) {
        row.addEventListener("click", function (ev) {
            if (ev.target.closest(".edit,.del,[data-route-del],[data-route-edit]"))
                return;
            var id = row.getAttribute("data-id");
            selectedId = id;
            workspace.desktop();
            render();
            try {
                var r = null, i;
                for (i = 0; i < (ROUTES || []).length; i++)
                    if (ROUTES[i].id === id)
                        r = ROUTES[i];
                if (r) {
                    var g = buildGeoSync(r);
                    if (g && g.coords && g.coords.length)
                        map.fitBounds(g.coords, { padding: [60, 80], maxZoom: 6 });
                }
            }
            catch (e) { }
        });
    });
    el.querySelectorAll(".edit[data-edit]").forEach(function (btn) {
        btn.onclick = function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
            openEdit(btn.getAttribute("data-edit"));
        };
    });
    el.querySelectorAll(".row .del[data-del]").forEach(function (btn) {
        btn.onclick = function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
            deleteRoute(btn.getAttribute("data-del"));
        };
    });
    el.querySelectorAll("[data-route-edit]").forEach(function (line) {
        line.onclick = function (ev) {
            if (ev.target.closest("[data-route-del]"))
                return;
            ev.stopPropagation();
            openEdit(line.getAttribute("data-route-edit"));
        };
    });
    el.querySelectorAll("[data-route-del]").forEach(function (btn) {
        btn.onclick = function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
            deleteRoute(btn.getAttribute("data-route-del"));
        };
    });
    el.querySelectorAll("[data-all]").forEach(function (btn) {
        btn.onclick = function (ev) {
            ev.stopPropagation();
            var card = btn.closest("[data-card]");
            cardMore[card ? card.getAttribute("data-card") : ""] = true;
            render();
        };
    });
    el.querySelectorAll("button[data-card]").forEach(card => {
        card.onclick = () => openJourney(card.dataset.card);
    });
}
var indexedRoutes, routesById;
function routeById(id) {
    if (indexedRoutes !== ROUTES || !routesById) {
        indexedRoutes = ROUTES;
        routesById = new Map((ROUTES || []).map(r => [r.id, r]));
    }
    return routesById.get(id);
}
function routeKm(r) {
    if (!r)
        return 0;
    return buildGeoSync(r)?.km || 0;
}
function usedRouteIds() {
    var set = {}, trips = loadTrips(), i, j, ids;
    for (i = 0; i < trips.length; i++) {
        ids = trips[i].routes || [];
        for (j = 0; j < ids.length; j++)
            set[ids[j]] = 1;
    }
    return set;
}
function kmOf(routes) {
    var p = 0, t = 0, c = 0, i, r, km;
    for (i = 0; i < routes.length; i++) {
        r = routes[i];
        km = routeKm(r);
        if (r.mode === "plane")
            p += km;
        else if (r.mode === "car" || r.mode === "walk" || r.mode === "bike")
            c += km;
        else
            t += km;
    }
    return { plane: Math.round(p), train: Math.round(t), car: Math.round(c) };
}
function tripRoutesFor(tp, tab) {
    var ids = tp.routes || [], out = [], i, r;
    for (i = 0; i < ids.length; i++) {
        r = routeById(ids[i]);
        if (!r)
            continue;
        if (tab === "future" && !isFuture(r))
            continue;
        if (tab === "past" && isFuture(r))
            continue;
        out.push(r);
    }
    return out;
}
function tripInTab(tp, tab) {
    if (tripRoutesFor(tp, tab).length)
        return true;
    if ((tp.routes || []).length)
        return false;
    return tab === "past" && ((tp.countries || []).length || (tp.regions || []).length);
}
function tripPlaces(tp, routes, onlyRoutes) {
    var countries = onlyRoutes ? [] : (tp.countries || []).slice(), regions = onlyRoutes ? [] : (tp.regions || []).slice(), i, bag;
    for (i = 0; i < routes.length; i++) {
        bag = endpointBag(routes[i]);
        bag.countries.forEach(function (id) { if (countries.indexOf(id) < 0)
            countries.push(id); });
        bag.regions.forEach(function (id) { if (regions.indexOf(id) < 0)
            regions.push(id); });
    }
    return { countries: countries, regions: regions };
}
function fmtKm(n) { return n.toLocaleString(currentLang() === "en" ? "en" : "ru-RU"); }
function statRow(km) {
    function cell(n, label) { return '<div><b>' + fmtKm(n) + '</b><span>' + label + '</span></div>'; }
    const values = [km.plane && cell(km.plane, t("самолет, км")), km.train && cell(km.train, t("поезд, км")), km.car && cell(km.car, t("авто, км"))].filter(Boolean);
    return values.length ? '<div class="f-kms">' + values.join("") + '</div>' : "";
}
function countriesBlock(countries, regions, expanded) {
    var groups = {}, order = [], i, id, g, rid, cid;
    function ensure(code) {
        if (!code)
            return null;
        if (!groups[code]) {
            groups[code] = { id: code, regs: [] };
            order.push(code);
        }
        return groups[code];
    }
    for (i = 0; i < countries.length; i++)
        ensure(countries[i]);
    for (i = 0; i < (regions || []).length; i++) {
        rid = regions[i];
        cid = countryOfRid(rid);
        g = ensure(cid);
        if (g && g.regs.indexOf(rid) < 0)
            g.regs.push(rid);
    }
    var html = "", shown = 0, rec, regs, ri, names, cut;
    for (i = 0; i < order.length; i++) {
        if (!expanded && shown >= 3) {
            html += '<button type="button" class="more-link" data-all="1">' + t("Смотреть все") + '</button>';
            break;
        }
        id = order[i];
        rec = countryRecord(id);
        regs = groups[id].regs;
        html += '<div class="f-country">' + escLabel(rec ? countryLabel(rec) : id) + '</div>';
        if (regs.length) {
            cut = expanded ? regs.length : Math.min(3, regs.length);
            names = [];
            for (ri = 0; ri < cut; ri++) {
                var rr = regionRecord(regs[ri]);
                names.push(escLabel(rr ? regionLabel(rr.n) : regs[ri]));
            }
            if (!expanded && regs.length > 3)
                html += '<button type="button" class="more-link" data-all="1">' + t("Смотреть все") + '</button>';
            html += '<div class="f-regs">' + names.join("<br>") + '</div>';
        }
        shown++;
    }
    return { html: html, n: order.length };
}
function tripCover(tp, routes) {
    const title = tp.title || "";
    if (tp.countries?.includes("IT") || /италия|венец|italy|venice/i.test(title))
        return "venice";
    if (tp.countries?.includes("CN") || /китай|шанхай|china|shanghai/i.test(title))
        return "shanghai";
    return routes.some(r => r.mode === "plane") ? "flight" : "land";
}
function prettyDate(date) {
    if (!date)
        return "";
    const d = new Date(date + "T00:00:00Z");
    if (!Number.isFinite(+d))
        return date;
    const lang = currentLang();
    if (!dateLabels.has(lang))
        dateLabels.set(lang, new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }));
    return dateLabels.get(lang).format(d);
}
function rangeLabel(start, end) {
    return [prettyDate(start), end && end !== start ? prettyDate(end) : ""].filter(Boolean).join(" — ");
}
function tripCard(tp, tab) {
    const routes = tripRoutesFor(tp, tab).sort(cmpDate);
    const a = routes[0], b = routes.at(-1), km = Math.round(routes.reduce((n, r) => n + routeKm(r), 0));
    const places = routes.length > 2 ? [a.from, a.to, "…", b.to] : [a?.from, a?.to, routes.length === 2 && b.to].filter(Boolean);
    const caption = places.map(p => p === "…" ? p : escLabel(shownPlace(p))).join(" → ");
    return `<button type="button" class="f-card journey-card" data-card="${escLabel(tp.id)}">
    <span class="journey-cover ${tripCover(tp, routes)}" aria-hidden="true"></span>
    <span class="card-copy"><small>${escLabel(rangeLabel(a?.date, b?.arrDate || b?.date) || t("Без дат"))}</small>
    <strong>${escLabel(tp.title || t("Поездка"))}</strong>
    <span>${caption || escLabel(t("Открыть поездку"))}</span>
    <span class="card-foot">${modeMark(a?.mode)}${t("Маршруты")} · ${routes.length}${km ? "  ·  " + fmtKm(km) + " " + t("км") : ""}</span></span>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>`;
}
var detailId;
var workspace;
function openJourney(id) {
    if (!loadTrips().some(tp => tp.id === id))
        return;
    detailId = id;
    if (workspace.visible("journey"))
        paintJourney();
    workspace.open("journey");
    const content = document.getElementById("journey-body");
    content.scrollTop = 0;
    document.getElementById("journey-window").focus({ preventScroll: true });
}
function paintJourney() {
    const tp = loadTrips().find(item => item.id === detailId);
    if (!tp) {
        workspace.close("journey");
        return;
    }
    const routes = tripRoutesFor(tp, null);
    const summary = describeTrip(routes, routeKm);
    const { history, km, start, end, days, minutes, modes, future, unknown } = summary;
    const places = tripPlaces(tp, routes, false);
    const block = countriesBlock(places.countries, places.regions, true);
    const title = tp.title || t("Поездка");
    workspace.setTitle(title);
    const readOnly = window.__TRAVELEK_READONLY || document.body.matches(".ro,.foreign-diary");
    const metric = (v, label) => `<div><b>${v}</b><span>${t(label)}</span></div>`;
    const length = n => n ? fmtKm(Math.round(n)) + " " + t("км") : "—";
    const timeline = history.map(({ r, km, later }) => {
        const route = [r.from, r.to].map(p => escLabel(shownPlace(p || ""))).join(" → ");
        const flight = [r.flight && r.flight !== "Flight" && r.flight, r.airline, r.aircraft, r.fromCode && r.toCode && r.fromCode + " → " + r.toCode].filter(Boolean);
        const time = [prettyDate(r.date), r.time].filter(Boolean).join(" ");
        const arrival = [r.arrDate !== r.date && prettyDate(r.arrDate), r.arrTime].filter(Boolean).join(" ");
        const noPath = !km && (r.mode === "train" || r.mode === "car");
        const meta = [t(transports[r.mode] || r.mode), noPath ? t("Путь не подтверждён") : km && length(km), r.airMin ? fmtKm(Number(r.airMin)) + " " + t("мин") : r.duration].filter(Boolean);
        return `<li class="${later ? "planned" : ""}">
      <div class="leg-meta">${escLabel([time, arrival].filter(Boolean).join(" → ") || t("Без дат"))}${later ? " · " + t("В планах") : ""}</div>
      <strong>${route}</strong><div>${escLabel(meta.join(" · "))}</div>
      ${flight.length ? "<div>" + escLabel(flight.join(" · ")) + "</div>" : ""}
      ${readOnly ? "" : `<button data-leg="${escLabel(r.id)}">${t("Редактировать")}</button><button class="remove-leg" data-remove="${escLabel(r.id)}">${t("Удалить")}</button>`}
    </li>`;
    }).join("");
    const breakdown = [...modes].map(([key, v]) => `<div class="transport"><span>${modeMark(key)}${escLabel(t(transports[key] || key))} · ${v.count}</span><b>${length(v.km)}</b></div>`).join("");
    const html = `<div class="journey-hero journey-cover ${tripCover(tp, routes)}"><div><span>${escLabel(rangeLabel(start, end))}</span><h2>${escLabel(title)}</h2></div></div>
    <div class="trip-actions">
    ${readOnly ? "" : `<button data-action="add">+ ${t("Добавить маршрут")}</button><button data-action="manage">${t("Изменить поездку")}</button>`}
    ${history.length ? `<button data-action="view">${t("На карте")}</button><button data-action="play" aria-label="${t("Показать поездку")}" title="${t("Показать поездку")}">▶</button>` : ""}</div>
    <div class="trip-body">
    <div class="trip-metrics">${metric(km ? fmtKm(Math.round(km)) : "—", "км")}${metric(days || "—", "Дни")}${metric(history.length, "Маршруты")}${metric(block.n, "Страны")}</div>
    ${unknown ? `<p>${t("Без данных о расстоянии")} · ${unknown}</p>` : ""}
    ${breakdown ? `<div class="trip-breakdown">${breakdown}${minutes ? `<div class="transport"><span>${t("Время в полёте")}</span><b>${Math.floor(minutes / 60)} ${t("ч")} ${Math.round(minutes % 60)} ${t("мин")}</b></div>` : ""}</div>` : ""}
    <h3>${t("История поездки")}</h3>
    ${timeline ? `<p>${t("Пунктов")} · ${summary.places}  ·  ${t("В планах")} · ${future}</p><ol class="timeline">${timeline}</ol>` : `<p>${t("Нет маршрутов")}</p>`}
    ${block.n ? `<details class="trip-places"><summary>${t("Страны и регионы")} · ${block.n}</summary>${block.html}</details>` : ""}</div>`;
    const body = document.getElementById("journey-body");
    if (body._signature !== html) {
        const wasOpen = body.querySelector("details")?.open;
        body.innerHTML = html;
        body._signature = html;
        if (wasOpen && body.querySelector("details"))
            body.querySelector("details").open = true;
    }
}
function journeyAction(ev) {
    const b = ev.target.closest("button");
    if (!b || !detailId)
        return;
    if (b.dataset.action === "view" || b.dataset.action === "play") {
        const id = detailId;
        workspace.desktop();
        selectedTripId = id;
        setModeFilter("all");
        modeFilterEl.querySelectorAll("button").forEach(el => el.classList.toggle("on", el.dataset.mode === "all"));
        render();
        document.getElementById("upcoming").classList.add("collapsed");
        document.querySelector("#upcoming .up-head").setAttribute("aria-expanded", "false");
        fitAll();
        if (b.dataset.action === "play")
            startTripPlay();
        return;
    }
    if (window.__TRAVELEK_READONLY || document.body.matches(".ro,.foreign-diary"))
        return;
    if (b.dataset.leg)
        openEdit(b.dataset.leg);
    else if (b.dataset.remove)
        deleteRoute(b.dataset.remove);
    else if (b.dataset.action === "add" || b.dataset.action === "manage")
        openTripWindow({ tripId: detailId, manage: b.dataset.action === "manage" });
}
function looseBlock(tab, list) {
    var used = usedRouteIds(), routes = [], i, tripCountries = {}, countries = [], regions = [], seen = {};
    loadTrips().forEach(function (tp) { (tp.countries || []).forEach(function (id) { tripCountries[id] = 1; }); (tp.regions || []).forEach(function (id) { tripCountries[id] = 1; }); });
    for (i = 0; i < list.length; i++)
        if (!used[list[i].id])
            routes.push(list[i]);
    if (tab === "past") {
        (visited || []).forEach(function (id) { if (!tripCountries[id])
            countries.push(id); });
        (visitedRegions || []).forEach(function (id) { if (!tripCountries[id] && !tripCountries[countryOfRid(id)])
            regions.push(id); });
    }
    routes.forEach(function (r) {
        var bag = endpointBag(r);
        bag.countries.forEach(function (id) { if (!tripCountries[id] && countries.indexOf(id) < 0 && !seen[id]) {
            seen[id] = 1;
            countries.push(id);
        } });
        bag.regions.forEach(function (id) { if (!tripCountries[id] && regions.indexOf(id) < 0)
            regions.push(id); });
    });
    if (!routes.length && !countries.length)
        return "";
    var block = countriesBlock(countries, regions, !!cardMore.loose);
    return '<article class="f-card" data-card="loose"><h4>' + t("Вне поездок") + '</h4>' + statRow(kmOf(routes)) + block.html + '</article>';
}
var tw = { id: null, title: "", routes: [], countries: [], regions: [], focus: "" };
function closeTripWindow() {
    var w = document.getElementById("trip-window");
    if (w)
        w.classList.remove("on");
    var adsbBox = document.getElementById("tw-adsb");
    if (adsbBox) {
        adsbBox.hidden = true;
        adsbBox.innerHTML = "";
    }
    if (selectedTripId) {
        selectedTripId = null;
        stopTripPlay();
        render();
    }
}
function openTripWindow(seed) {
    seed = seed || {};
    var existing = null, all = loadTrips(), i;
    if (seed.tripId) {
        for (i = 0; i < all.length; i++)
            if (all[i].id === seed.tripId)
                existing = all[i];
    }
    tw = { id: existing ? existing.id : null, title: existing ? (existing.title || "") : "", routes: [], countries: (existing && existing.countries || []).slice(), regions: (existing && existing.regions || []).slice(), focus: "", freeAll: false, editId: seed.editRoute ? seed.editRoute.id : null, looseEdit: !!(seed.editRoute && !existing) };
    if (existing) {
        (existing.routes || []).forEach(function (id) {
            var r = routeById(id);
            if (r)
                tw.routes.push({ saved: true, id: r.id, mode: r.mode, from: r.from, to: r.to, date: r.date, time: r.time || "", fromCode: r.fromCode || "", toCode: r.toCode || "", coords: r.coords || null });
        });
        tw.routes.forEach(function (r) { absorbRoute(routeById(r.id) || r); });
    }
    var name = document.getElementById("tw-name");
    if (name)
        name.value = tw.title || "";
    ["tw-from", "tw-to", "tw-time", "tw-flight"].forEach(function (id) { var n = document.getElementById(id); if (n)
        n.value = ""; });
    var both = document.getElementById("tw-both");
    var backDate = document.getElementById("tw-date-back");
    if (both)
        both.checked = false;
    if (backDate)
        backDate.hidden = true;
    var dt = document.getElementById("tw-date");
    if (dt)
        dt.value = "";
    if (backDate)
        backDate.value = "";
    twPick = null;
    pickedAir = null;
    carWaypoints = [];
    editingId = null;
    if (seed.editRoute) {
        var er = seed.editRoute;
        editingId = er.id;
        var modeEl = document.getElementById("tw-mode");
        if (modeEl)
            modeEl.value = er.mode || "plane";
        var fromEl = document.getElementById("tw-from");
        var toEl = document.getElementById("tw-to");
        if (fromEl)
            fromEl.value = er.from || "";
        if (toEl)
            toEl.value = er.to || "";
        if (dt)
            dt.value = er.date || "";
        var timeEl = document.getElementById("tw-time");
        if (timeEl)
            timeEl.value = er.time || "";
        var flightEl = document.getElementById("tw-flight");
        if (flightEl)
            flightEl.value = er.flight && er.flight !== "Flight" ? er.flight : "";
        fMode.value = er.mode || "plane";
        fFrom.value = er.from || "";
        fTo.value = er.to || "";
        var carPath = document.getElementById("f-car-path");
        if (carPath)
            carPath.value = er.carPath || (er.waypoints && er.waypoints.length ? "offroad" : "road");
        carWaypoints = (er.waypoints && er.waypoints.slice()) || [];
        if (typeof updateLabels === "function")
            updateLabels();
    }
    var del = document.getElementById("tw-delete");
    if (del)
        del.hidden = !existing || !seed.manage;
    var title = document.getElementById("tw-title");
    if (title)
        title.textContent = seed.editRoute ? t("Редактировать") : existing ? t(seed.manage ? "Изменить поездку" : "Добавить маршрут") : t("Добавить поездку");
    paintTripWindow();
    window.showTwStep(seed.manage ? 3 : 1);
    var w = document.getElementById("trip-window");
    if (w) {
        w.classList.toggle("tw-loose", !!tw.looseEdit);
        w.classList.add("on");
        document.getElementById("tw-close").focus({ preventScroll: true });
    }
    formWarnKey = "";
    formNote("");
    if (typeof loadTripSchedule === "function")
        loadTripSchedule();
    if (typeof applyI18n === "function")
        applyI18n();
}
function paintTripWindow() {
    var taken = {}, trips = loadTrips(), ti, tj, ids;
    for (ti = 0; ti < trips.length; ti++) {
        if (tw.id && trips[ti].id === tw.id)
            continue;
        ids = trips[ti].routes || [];
        for (tj = 0; tj < ids.length; tj++)
            taken[ids[tj]] = 1;
    }
    var free = (ROUTES || []).filter(function (r) {
        if (taken[r.id])
            return false;
        return !tw.routes.some(function (x) { return x.id === r.id; });
    });
    free.sort(cmpDate);
    var show = tw.freeAll ? free : free.slice(0, 2);
    var freeBox = document.getElementById("tw-free");
    if (freeBox) {
        freeBox.innerHTML = show.map(function (r) {
            return '<button type="button" data-take="' + r.id + '" class="' + (realFlight(r) ? "real" : "") + '">' + modeMark(r.mode) + escLabel(shownPlace(r.from || "") + " → " + shownPlace(r.to || "")) + '<div class="meta">' + (r.date || "") + "</div></button>";
        }).join("");
    }
    var more = document.getElementById("tw-free-more");
    if (more)
        more.hidden = !!tw.freeAll || free.length <= 2;
    var box = document.getElementById("tw-routes");
    if (box) {
        var ordered = tw.routes.map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) { return cmpDate(a.r, b.r); });
        box.innerHTML = ordered.map(function (item) {
            var r = item.r;
            return '<button type="button" data-drop-route="' + item.i + '" class="' + (realFlight(r) ? "real" : "") + '">' + modeMark(r.mode) + escLabel(shownPlace(r.from || "") + " → " + shownPlace(r.to || "")) + '<div class="meta">' + (r.date || "") + "</div></button>";
        }).join("");
    }
    var picked = document.getElementById("tw-picked");
    if (picked) {
        var bits = tw.countries.map(function (id) {
            var c = countryRecord(id);
            return '<button type="button" data-drop-c="' + id + '">' + escLabel(c ? countryLabel(c) : id) + " " + icoX() + "</button>";
        });
        tw.regions.forEach(function (id) {
            var rec = regionRecord(id);
            bits.push('<button type="button" class="on" data-drop-r="' + escLabel(id) + '">' + escLabel(rec ? regionLabel(rec.n) : id) + " " + icoX() + "</button>");
        });
        picked.innerHTML = bits.join("");
    }
    var row = document.getElementById("tw-regions");
    var regs = tw.focus && typeof regionsFor === "function" ? regionsFor(tw.focus) : null;
    if (row) {
        if (!regs || !regs.length) {
            row.hidden = true;
            row.innerHTML = "";
        }
        else {
            row.hidden = false;
            row.innerHTML = regs.map(function (r) {
                var on = tw.regions.indexOf(r.id) >= 0;
                return '<button type="button" class="' + (on ? "on" : "") + '" data-reg="' + escLabel(r.id) + '">' + escLabel(regionLabel(r.n)) + (on ? " " + icoCheck() : "") + "</button>";
            }).join("");
        }
    }
}
function previewTripPlaces() {
    var fromEl = document.getElementById("tw-from"), toEl = document.getElementById("tw-to");
    if (!fromEl || !toEl)
        return;
    var from = fromEl.value.trim(), to = toEl.value.trim();
    if (!from || !to)
        return;
    absorbRoute({ from: from, to: to });
    paintTripWindow();
}
function absorbRoute(r) {
    var bag = endpointBag(r);
    bag.countries.forEach(function (id) { if (tw.countries.indexOf(id) < 0)
        tw.countries.push(id); });
    bag.regions.forEach(function (id) { if (tw.regions.indexOf(id) < 0)
        tw.regions.push(id); });
    if (bag.countries.length)
        tw.focus = bag.countries[bag.countries.length - 1];
    var past = typeof datedPast === "function" && datedPast(r);
    if (!past)
        return;
    var marked = false;
    bag.countries.forEach(function (id) {
        if ((visited || []).indexOf(id) >= 0 || manualCountries.indexOf(id) >= 0)
            return;
        offCountries = offCountries.filter(function (x) { return x !== id; });
        manualCountries.push(id);
        marked = true;
    });
    bag.regions.forEach(function (id) {
        if ((visitedRegions || []).indexOf(id) >= 0 || manualRegions.indexOf(id) >= 0)
            return;
        offRegions = offRegions.filter(function (x) { return x !== id; });
        manualRegions.push(id);
        marked = true;
    });
    if (marked) {
        saveSets();
        syncVisited();
        if (typeof drawCountries === "function")
            drawCountries();
        if (typeof renderCountryUi === "function")
            renderCountryUi();
    }
}
function adsbShift(date, days) {
    var p = String(date || "").split("-");
    var t = new Date(Date.UTC(+p[0], (+p[1] || 1) - 1, (+p[2] || 1) + days));
    var m = t.getUTCMonth() + 1, d = t.getUTCDate();
    return t.getUTCFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d;
}
function adsbNote(text) {
    var box = document.getElementById("tw-adsb");
    if (!box)
        return;
    box.hidden = !text;
    box.innerHTML = text ? '<p class="more-link">' + text + "</p>" : "";
}
var twPick = null;
var twSchedToken = 0;
function flightAnswer(res) {
    return res.json().then(function (data) {
        data = data || {};
        if (data.error === "backend_starting")
            data.error = "Расписание ещё открывается. Подождите и укажите дату снова.";
        return { ok: res.ok && !data.error, data: data };
    });
}
function scheduleId(from, to, date) { return from + "|" + to + "|" + date; }
function scheduleDb() {
    try {
        var db = JSON.parse(localStorage.getItem("travelek-schedules") || "{}");
        return db && typeof db === "object" ? db : {};
    }
    catch (e) {
        return {};
    }
}
function cachedSchedule(from, to, date) {
    var row = scheduleDb()[scheduleId(from, to, date)];
    return Array.isArray(row) ? row : null;
}
function rememberSchedule(from, to, date, rows) {
    var db = scheduleDb();
    db[scheduleId(from, to, date)] = rows || [];
    try {
        localStorage.setItem("travelek-schedules", JSON.stringify(db));
    }
    catch (e) { }
}
var aeroKeys = [];
var aeroAsked = false;
function ownAeroKey() {
    try {
        return String(localStorage.getItem("travelek-aero-key") || "").trim();
    }
    catch (e) {
        return "";
    }
}
function aeroStamp(key) { return key.slice(0, 6) + ":" + key.slice(-4) + ":" + key.length; }
function aeroSpent(key) {
    try {
        return (JSON.parse(localStorage.getItem("travelek-aero-spent") || "{}"))[aeroStamp(key)] || "";
    }
    catch (e) {
        return "";
    }
}
function markAeroSpent(key) {
    var db = {};
    try {
        db = JSON.parse(localStorage.getItem("travelek-aero-spent") || "{}");
    }
    catch (e) { }
    db[aeroStamp(key)] = new Date().toISOString().slice(0, 7);
    try {
        localStorage.setItem("travelek-aero-spent", JSON.stringify(db));
    }
    catch (e) { }
}
function aeroList() {
    var month = new Date().toISOString().slice(0, 7);
    var list = [];
    var own = ownAeroKey();
    if (own)
        list.push(own);
    (aeroKeys || []).forEach(function (key) { if (key && list.indexOf(key) < 0)
        list.push(key); });
    return list.filter(function (key) { return aeroSpent(key) !== month; });
}
function ensureAeroKeys() {
    if (aeroAsked)
        return Promise.resolve(aeroList());
    aeroAsked = true;
    return fetch("/api/aero-key").then(function (res) { return res.json(); }).then(function (data) {
        var keys = (data && data.keys) || [];
        if (!keys.length && data && data.key)
            keys = [data.key];
        aeroKeys = keys.map(function (key) { return String(key || "").trim(); }).filter(Boolean);
        return aeroList();
    }).catch(function () { return aeroList(); });
}
function aeroKey() {
    var list = aeroList();
    return list.length ? list[0] : "";
}
function boardText(value) {
    if (!value)
        return "";
    return typeof value === "object" ? String(value.local || value.utc || "") : String(value);
}
function boardClock(value) {
    var match = boardText(value).match(/(\d{2}):(\d{2})/);
    return match ? match[1] + ":" + match[2] : "";
}
function boardMinutes(dep, arr) {
    var left = boardText(dep).trim(), right = boardText(arr).trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(left))
        left = left.replace(" ", "T");
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(right))
        right = right.replace(" ", "T");
    var a = Date.parse(left), b = Date.parse(right);
    if (!isFinite(a) || !isFinite(b) || b <= a)
        return 0;
    return Math.round((b - a) / 60000);
}
function boardIata(side) {
    if (!side)
        return "";
    var airport = side.airport || side;
    return String(airport.iata || airport.iataCode || side.iata || "").toUpperCase();
}
function pickBoard(payload, toCode) {
    var want = String(toCode || "").toUpperCase();
    var rows = [].concat((payload && payload.departures) || [], (payload && payload.flights) || []);
    var seen = {}, out = [];
    rows.forEach(function (row) {
        if (!row)
            return;
        var arrIata = boardIata(row.arrival);
        if (!arrIata || arrIata !== want)
            return;
        var flight = row.flight || {};
        var no = String(row.number || flight.iataNumber || flight.number || "").trim();
        if (!no || seen[no])
            return;
        seen[no] = 1;
        var dep = row.departure || {}, arr = row.arrival || {};
        var depTime = dep.scheduledTime || dep.scheduledTimeLocal || "";
        var arrTime = arr.scheduledTime || arr.scheduledTimeLocal || "";
        var airline = row.airline, aircraft = row.aircraft;
        var airName = typeof airline === "string" ? airline : String((airline && airline.name) || "");
        var airIata = typeof airline === "string" ? "" : String((airline && (airline.iata || airline.iataCode)) || "").toUpperCase();
        out.push({
            flight: no,
            airline: airName,
            airlineIata: /^[A-Z0-9]{2}$/.test(airIata) ? airIata : "",
            aircraft: typeof aircraft === "string" ? aircraft : String((aircraft && (aircraft.model || aircraft.name)) || ""),
            time: boardClock(depTime),
            airMin: boardMinutes(depTime, arrTime),
            from: boardIata(dep),
            to: arrIata
        });
    });
    out.sort(function (a, b) { return String(a.time).localeCompare(String(b.time)); });
    return out;
}
function waitMs(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
function askAero(from, to, date, left) {
    from = String(from || "").toUpperCase();
    to = String(to || "").toUpperCase();
    if (left == null)
        left = 3;
    var asked = new Date(date + "T12:00:00").getTime();
    if (isFinite(asked) && Date.now() - asked > 364 * 86400000) {
        return Promise.resolve({ rows: [], error: "Расписание есть только за последний год. На эту дату AeroDataBox уже ничего не отдаёт." });
    }
    var headers = {};
    var own = ownAeroKey();
    if (own)
        headers["X-Aero-Key"] = own;
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl)
        ctrl.abort(); }, 12000);
    var opt = { headers: headers };
    if (ctrl)
        opt.signal = ctrl.signal;
    return fetch("/api/flights?from=" + encodeURIComponent(from) + "&to=" + encodeURIComponent(to) + "&date=" + encodeURIComponent(date), opt).then(function (res) {
        clearTimeout(timer);
        return res.text().then(function (raw) {
            var body = {};
            try {
                body = JSON.parse(raw || "{}");
            }
            catch (e) {
                body = { error: String(raw || "") };
            }
            var err = body && typeof body.error === "string" ? body.error : "";
            if ((err === "backend_starting" || /backend_starting/.test(raw || "")) && left > 0)
                return waitMs(1200).then(function () { return askAero(from, to, date, left - 1); });
            if (err === "backend_starting" || /backend_starting/.test(String(raw || "")))
                return { rows: [], error: "Сервер расписания ещё запускается. Нажмите «Найти рейс» ещё раз." };
            if (!res.ok)
                return { rows: [], error: err || ("Расписание не ответило (" + res.status + ")") };
            return { rows: (body && body.flights) || [], error: "" };
        });
    }).catch(function () {
        clearTimeout(timer);
        if (left > 0)
            return waitMs(1200).then(function () { return askAero(from, to, date, left - 1); });
        return { rows: [], error: "Расписание не ответило" };
    });
}
function loadTripSchedule() {
    var box = document.getElementById("tw-sched");
    var findBtn = document.getElementById("tw-find-flight");
    var modeEl = document.getElementById("tw-mode");
    var fromEl = document.getElementById("tw-from");
    var toEl = document.getElementById("tw-to");
    var dateEl = document.getElementById("tw-date");
    var mode = modeEl ? modeEl.value : "";
    if (findBtn)
        findBtn.hidden = mode !== "plane";
    if (!box)
        return;
    var date = dateEl ? dateEl.value : "";
    var from = place(fromEl ? fromEl.value.trim() : "");
    var to = place(toEl ? toEl.value.trim() : "");
    var ca = airportCodeOf(from), cb = airportCodeOf(to);
    if (mode !== "plane") {
        box.hidden = true;
        box.classList.remove("on");
        box.innerHTML = "";
        return;
    }
    if (!ca || !cb) {
        box.hidden = false;
        box.classList.add("on");
        box.innerHTML = '<div class="sched-in"><p class="more-link">' + t("Укажите аэропорты — затем «Рейсы на эту дату»") + "</p></div>";
        return;
    }
    if (!date) {
        box.hidden = false;
        box.classList.add("on");
        box.innerHTML = '<div class="sched-in"><p class="more-link">' + t("Укажите дату и нажмите «Рейсы на эту дату»") + "</p></div>";
        return;
    }
    var known = cachedSchedule(ca, cb, date);
    if (known && known.length) {
        paintTripFlights(box, known, ca, cb, date, "Из сохранённых рейсов");
        return;
    }
    box.hidden = false;
    box.classList.add("on");
    box.innerHTML = '<div class="sched-in"><p class="more-link">' + t("Нажмите «Рейсы на эту дату»") + "</p></div>";
}
function findTripFlights() {
    var box = document.getElementById("tw-sched");
    var modeEl = document.getElementById("tw-mode");
    var fromEl = document.getElementById("tw-from");
    var toEl = document.getElementById("tw-to");
    var dateEl = document.getElementById("tw-date");
    var mode = modeEl ? modeEl.value : "";
    var date = dateEl ? dateEl.value : "";
    var from = place(fromEl ? fromEl.value.trim() : "");
    var to = place(toEl ? toEl.value.trim() : "");
    var ca = airportCodeOf(from), cb = airportCodeOf(to);
    if (!box)
        return;
    if (mode !== "plane" || !ca || !cb || !date) {
        loadTripSchedule();
        return;
    }
    var token = ++twSchedToken;
    var findBtn = document.getElementById("tw-find-flight");
    if (findBtn) {
        findBtn.disabled = true;
        findBtn.textContent = t("Ищем…");
    }
    box.hidden = false;
    box.classList.add("on");
    box.innerHTML = '<div class="sched-in"><p class="more-link">' + t("Ищем реальные рейсы…") + "</p></div>";
    askAero(ca, cb, date).then(function (got) {
        if (findBtn) {
            findBtn.disabled = false;
            findBtn.textContent = t("Рейсы на эту дату");
        }
        if (token !== twSchedToken)
            return;
        if (got.error) {
            box.innerHTML = '<p class="more-link">' + escLabel(got.error) + "</p>";
            return;
        }
        rememberSchedule(ca, cb, date, got.rows);
        paintTripFlights(box, got.rows, ca, cb, date, "Расписание: AeroDataBox");
    }).catch(function () {
        if (findBtn) {
            findBtn.disabled = false;
            findBtn.textContent = t("Рейсы на эту дату");
        }
        if (token === twSchedToken)
            box.innerHTML = '<p class="more-link">Расписание не ответило</p>';
    });
}
function paintTripFlights(box, rows, ca, cb, date, note) {
    box.hidden = false;
    box.classList.add("on");
    if (!rows.length) {
        box.innerHTML = '<div class="sched-in"><p class="more-link">На эту дату рейсов нет</p></div>';
        return;
    }
    box.innerHTML = '<div class="sched-in"><p class="more-link">' + escLabel(note) + "</p>" + rows.map(function (row, i) {
        var mins = Number(row.airMin) || 0;
        var clock = mins ? (" · " + Math.floor(mins / 60) + " ч " + (mins % 60) + " мин") : "";
        return '<button type="button" data-sched="' + i + '">' + escLabel(row.flight) + " · " + escLabel(row.airline || "") + " · " + escLabel(row.aircraft || "") + " · " + escLabel(row.time || "") + clock + "</button>";
    }).join("") + "</div>";
    box.onclick = function (ev) {
        var btn = ev.target.closest && ev.target.closest("[data-sched]");
        if (!btn)
            return;
        var row = rows[Number(btn.getAttribute("data-sched"))];
        if (!row)
            return;
        twPick = { from: ca, to: cb, date: date, flight: row.flight || "", airline: row.airline || "", airlineIata: row.airlineIata || "", aircraft: row.aircraft || "", airMin: Number(row.airMin) || 0, time: row.time || "" };
        var timeEl = document.getElementById("tw-time");
        if (timeEl && row.time)
            timeEl.value = row.time;
        var typedFlight = document.getElementById("tw-flight");
        if (typedFlight && row.flight)
            typedFlight.value = row.flight;
        var hiddenFlight = document.getElementById("f-flight");
        if (hiddenFlight && row.flight)
            hiddenFlight.value = row.flight;
        box.querySelectorAll("button").forEach(function (b) { b.classList.toggle("on", b === btn); });
    };
}
function adsbFetch(url, opt) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl)
        ctrl.abort(); }, 12000);
    var o = opt || {};
    if (ctrl)
        o.signal = ctrl.signal;
    return fetch(url, o).then(function (r) {
        clearTimeout(timer);
        if (!r.ok)
            throw new Error("adsb");
        return r.json();
    }, function (e) { clearTimeout(timer); throw e; });
}
function adsbWanted(trip) {
    if (!trip || trip.mode !== "plane" || !trip.date || trip.date < "2025-01-01")
        return false;
    var now = new Date();
    var today = now.getFullYear() + "-" + (now.getMonth() < 9 ? "0" : "") + (now.getMonth() + 1) + "-" + (now.getDate() < 10 ? "0" : "") + now.getDate();
    return trip.date <= today;
}
function adsbSearch(a, b, date) {
    var body = {
        match: { and: [
                { endpoint_within: { mode: "start", geometry: { type: "Circle", coordinates: [a.lng, a.lat], radius: 20000 } } },
                { endpoint_within: { mode: "end", geometry: { type: "Circle", coordinates: [b.lng, b.lat], radius: 20000 } } }
            ] },
        start_from: adsbShift(date, -1) + "T00:00:00Z",
        end_date: adsbShift(date, 2) + "T00:00:00Z",
        window_days: 3,
        limit: 15,
        include_path: false
    };
    return adsbFetch("https://adsb.aero/api/v1/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    }).then(function (data) {
        var list = (data && data.flights) || [];
        var exact = list.filter(function (f) { return String(f.start_ts || "").slice(0, 10) === date; });
        if (exact.length)
            return exact;
        var prev = adsbShift(date, -1), next = adsbShift(date, 1);
        return list.filter(function (f) {
            var d = String(f.start_ts || "").slice(0, 10);
            return d === prev || d === next;
        });
    });
}
function adsbMins(ts) {
    var m = String(ts || "").match(/T(\d{2}):(\d{2})/);
    return m ? (+m[1]) * 60 + (+m[2]) : null;
}
function adsbPath(path) {
    var segs = path && path.coordinates, pts = [], i, j, p, last;
    if (!segs)
        return null;
    for (i = 0; i < segs.length; i++) {
        for (j = 0; j < (segs[i] || []).length; j++) {
            p = segs[i][j];
            if (!p || p.length < 2 || isNaN(p[0]) || isNaN(p[1]))
                continue;
            if (last && Math.abs(last[0] - p[1]) < 0.01 && Math.abs(last[1] - p[0]) < 0.01)
                continue;
            last = [p[1], p[0]];
            pts.push(last);
        }
    }
    if (pts.length < 2)
        return null;
    if (pts.length > 100) {
        var step = Math.ceil(pts.length / 100), slim = [pts[0]], k;
        for (k = step; k < pts.length - 1; k += step)
            slim.push(pts[k]);
        slim.push(pts[pts.length - 1]);
        pts = slim;
    }
    return pts;
}
function adsbApply(trip, flight) {
    if (!flight)
        return Promise.resolve(trip);
    if (flight.callsign && !trip.flight)
        trip.flight = String(flight.callsign).trim();
    if (flight.model && !trip.aircraft)
        trip.aircraft = String(flight.model);
    if (flight.operator && !trip.airline)
        trip.airline = String(flight.operator);
    var tm = String(flight.start_ts || "").slice(11, 16);
    if (tm && !trip.time)
        trip.time = tm;
    if (flight.start_ts && flight.end_ts) {
        var ms = Date.parse(flight.end_ts) - Date.parse(flight.start_ts);
        if (ms > 0) {
            var mins = Math.round(ms / 60000);
            trip.duration = Math.floor(mins / 60) + "ч " + (mins % 60) + "м";
        }
    }
    if (!flight.flight_id)
        return Promise.resolve(trip);
    return adsbFetch("https://adsb.aero/api/v1/flights/" + encodeURI(flight.flight_id)).then(function (full) {
        var body = (full && full.flight) || full || {};
        if (body.model && !trip.aircraft)
            trip.aircraft = String(body.model);
        if (body.operator && !trip.airline)
            trip.airline = String(body.operator);
        var coords = adsbPath(body.path || full.path);
        if (coords)
            trip.coords = coords;
        return trip;
    }).catch(function () { return trip; });
}
function adsbChoose(list, time) {
    if (!list.length)
        return Promise.resolve(null);
    var best = null, bestD = 1e9, i, tm, d, want;
    if (list.length === 1)
        return Promise.resolve(list[0]);
    if (time) {
        want = time.split(":");
        want = (+want[0]) * 60 + (+want[1] || 0);
        for (i = 0; i < list.length; i++) {
            tm = adsbMins(list[i].start_ts);
            if (tm == null)
                continue;
            d = Math.abs(tm - want);
            if (d > 720)
                d = 1440 - d;
            if (d < bestD) {
                bestD = d;
                best = list[i];
            }
        }
        if (best && bestD <= 180)
            return Promise.resolve(best);
    }
    var box = document.getElementById("tw-adsb");
    if (!box)
        return Promise.resolve(list[0]);
    return new Promise(function (resolve) {
        var html = "<p class=\"more-link\">Несколько рейсов. Выберите свой или оставьте свой маршрут.</p>";
        list.slice(0, 8).forEach(function (f, n) {
            var when = String(f.start_ts || "").slice(11, 16);
            html += '<button type="button" data-adsb="' + n + '">' + escLabel(f.callsign || "Рейс") + (when ? " · " + when + " UTC" : "") + "</button>";
        });
        html += '<button type="button" data-adsb="mine">Оставить как я указал</button>';
        box.innerHTML = html;
        box.hidden = false;
        box.onclick = function (e) {
            var b = e.target.closest && e.target.closest("[data-adsb]");
            if (!b || !box.contains(b))
                return;
            var key = b.getAttribute("data-adsb");
            box.onclick = null;
            box.hidden = true;
            box.innerHTML = "";
            resolve(key === "mine" ? null : list[+key] || null);
        };
    });
}
function fillFlightFacts(trip) {
    if (!trip || trip.mode !== "plane" || (trip.airline && trip.aircraft) || !trip.flight || !trip.date)
        return Promise.resolve(trip);
    return fetch("/api/flight?number=" + encodeURIComponent(String(trip.flight).replace(/\s+/g, "")) + "&date=" + encodeURIComponent(trip.date)).then(function (res) {
        return res.json().catch(function () { return {}; });
    }).then(function (body) {
        var info = body && body.flight;
        if (!info)
            return trip;
        if (info.airline && !trip.airline)
            trip.airline = info.airline;
        if (info.airlineIata && !trip.airlineIata)
            trip.airlineIata = info.airlineIata;
        if (info.aircraft && !trip.aircraft)
            trip.aircraft = info.aircraft;
        if (Number(info.airMin) > 0 && !trip.airMin)
            trip.airMin = Number(info.airMin);
        return trip;
    }).catch(function () { return trip; });
}
var airAsked = {};
function fillMissingAir(routes) {
    var left = 2;
    (routes || []).forEach(function (r) {
        if (left <= 0 || !r || !r.id || airAsked[r.id] || (r.airline && r.aircraft))
            return;
        airAsked[r.id] = 1;
        left--;
        fillFlightFacts(r).then(function (done) {
            if (!done.airline && !done.aircraft)
                return;
            var extra = loadExtra(), i, hit = false;
            for (i = 0; i < extra.length; i++) {
                if (extra[i].id !== r.id)
                    continue;
                extra[i].airline = done.airline || extra[i].airline;
                extra[i].airlineIata = done.airlineIata || extra[i].airlineIata;
                extra[i].aircraft = done.aircraft || extra[i].aircraft;
                if (done.airMin)
                    extra[i].airMin = done.airMin;
                hit = true;
            }
            if (!hit)
                return;
            saveExtra(extra);
            setRoutes(assembleRoutes());
            render();
        });
    });
}
function enrichFlight(trip) {
    return fillFlightFacts(trip).then(function (ready) { return enrichFlightRest(ready); });
}
function enrichFlightRest(trip) {
    if (!adsbWanted(trip))
        return Promise.resolve(trip);
    var a = place(trip.from, trip.fromCode), b = place(trip.to, trip.toCode);
    if (!a || !b)
        return Promise.resolve(trip);
    var btn = document.getElementById("tw-add-route");
    var old = btn ? btn.textContent : "";
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Ищем рейс…";
    }
    return adsbSearch(a, b, trip.date).catch(function () { return []; }).then(function (list) {
        if (btn) {
            btn.disabled = false;
            btn.textContent = old || "Добавить маршрут в поездку";
        }
        if (!list || !list.length) {
            adsbNote("В архиве такого рейса нет — оставлен ваш маршрут");
            return trip;
        }
        return adsbChoose(list, trip.time).then(function (flight) {
            if (!flight) {
                adsbNote("Оставлен ваш маршрут");
                return trip;
            }
            return adsbApply(trip, flight).then(function (done) {
                adsbNote("Взят рейс " + (done.flight || ""));
                return done;
            });
        });
    });
}
function bindTripWindow() {
    var w = document.getElementById("trip-window");
    if (!w || w._bound)
        return;
    w._bound = 1;
    function syncTwModeUi() {
        var modeEl = document.getElementById("tw-mode");
        var bar = document.getElementById("tw-mode-ui");
        if (!modeEl || !bar)
            return;
        var buttons = bar.querySelectorAll("button"), i;
        for (i = 0; i < buttons.length; i++)
            buttons[i].classList.toggle("on", buttons[i].getAttribute("data-v") === modeEl.value);
    }
    function showTwStep(n) {
        n = Math.max(1, Math.min(3, n || 1));
        w.querySelector(".tw-body").scrollTop = 0;
        document.querySelectorAll(".tw-pane").forEach(function (pane) {
            if (String(pane.getAttribute("data-pane")) === String(n))
                pane.removeAttribute("hidden");
            else
                pane.setAttribute("hidden", "");
        });
        document.querySelectorAll("#tw-steps span").forEach(function (step) {
            step.classList.toggle("on", String(step.getAttribute("data-step")) === String(n));
        });
        var back = document.getElementById("tw-back");
        var next = document.getElementById("tw-next");
        if (back)
            back.hidden = n === 1;
        if (next)
            next.hidden = n === 3;
        var modeEl = document.getElementById("tw-mode");
        var mode = modeEl ? modeEl.value : "plane";
        if (fMode)
            fMode.value = mode;
        syncTwModeUi();
        var showPick = mode === "car";
        ["tw-pick-from", "tw-pick-to"].forEach(function (id) {
            var pin = document.getElementById(id);
            if (pin)
                pin.hidden = !showPick;
        });
        if (n === 2) {
            if (typeof updateLabels === "function")
                updateLabels();
            var plane = mode === "plane", train = mode === "train";
            var flightLabel = document.getElementById("tw-flight-label");
            var flightInput = document.getElementById("tw-flight");
            var find = document.getElementById("tw-find-flight");
            var labelKey = plane ? "Номер рейса" : "Поезд / номер";
            if (flightLabel) {
                flightLabel.hidden = !(plane || train);
                flightLabel.setAttribute("data-i18n", labelKey);
                flightLabel.textContent = t(labelKey);
            }
            if (flightInput)
                flightInput.hidden = !(plane || train);
            if (find) {
                find.hidden = !plane;
                if (!find.disabled)
                    find.textContent = t("Рейсы на эту дату");
            }
            if (typeof syncWpPanel === "function")
                syncWpPanel();
            if (typeof loadTripSchedule === "function")
                loadTripSchedule();
        }
        window.__twStep = n;
    }
    window.showTwStep = showTwStep;
    function armPick(which) {
        window.__pickReturn = "trip";
        var modeEl = document.getElementById("tw-mode");
        if (modeEl && fMode)
            fMode.value = modeEl.value || "car";
        var tripWin = document.getElementById("trip-window");
        if (tripWin)
            tripWin.classList.remove("on");
        startPick(which);
    }
    var modeUi = document.getElementById("tw-mode-ui");
    if (modeUi)
        modeUi.addEventListener("click", function (e) {
            var b = e.target.closest && e.target.closest("button");
            if (!b || !modeUi.contains(b))
                return;
            var modeEl = document.getElementById("tw-mode");
            if (modeEl)
                modeEl.value = b.getAttribute("data-v") || "plane";
            if (fMode && modeEl)
                fMode.value = modeEl.value;
            ["tw-pick-from", "tw-pick-to"].forEach(function (id) {
                var pin = document.getElementById(id);
                if (pin)
                    pin.hidden = !modeEl || modeEl.value !== "car";
            });
            if (window.__twStep === 2)
                showTwStep(2);
            else
                syncTwModeUi();
        });
    var pickFrom = document.getElementById("tw-pick-from");
    var pickTo = document.getElementById("tw-pick-to");
    if (pickFrom)
        pickFrom.onclick = function () { armPick("from"); };
    if (pickTo)
        pickTo.onclick = function () { armPick("to"); };
    var backBtn = document.getElementById("tw-back");
    var nextBtn = document.getElementById("tw-next");
    if (backBtn)
        backBtn.onclick = function () { showTwStep((window.__twStep || 1) - 1); };
    if (nextBtn)
        nextBtn.onclick = function () {
            var cur = window.__twStep || 1;
            if (cur === 2) {
                addDraftRoute().then(function (ok) { if (!ok)
                    return; paintTripWindow(); showTwStep(3); });
                return;
            }
            showTwStep(cur + 1);
        };
    var statsAdd = document.getElementById("stats-empty-add");
    if (statsAdd)
        statsAdd.onclick = function () { openTripWindow(); };
    function sug(input, box, modeOf, which) {
        input.addEventListener("input", function () {
            var mode = modeOf();
            var hint = which === "to" ? (document.getElementById("tw-from") || {}).value : null;
            var items = searchCatalog(mode, input.value, hint);
            if (!items.length) {
                box.classList.remove("on");
                box.innerHTML = "";
                return;
            }
            box.innerHTML = items.map(function (it) {
                var code = it.code ? '<span class="code">' + it.code + "</span>" : "";
                return '<div data-v="' + String(it.value).replace(/"/g, "&quot;") + '">' + code + it.label + "</div>";
            }).join("");
            box.classList.add("on");
            box.querySelectorAll("div").forEach(function (d) {
                d.addEventListener("pointerdown", function (ev) {
                    ev.preventDefault();
                    input.value = d.getAttribute("data-v");
                    box.classList.remove("on");
                    if (typeof previewTripPlaces === "function")
                        previewTripPlaces();
                    loadTripSchedule();
                });
            });
        });
        input.addEventListener("blur", function () { setTimeout(function () { box.classList.remove("on"); previewTripPlaces(); }, 180); });
    }
    sug(document.getElementById("tw-from"), document.getElementById("tw-sug-from"), function () { return document.getElementById("tw-mode").value; }, "from");
    sug(document.getElementById("tw-to"), document.getElementById("tw-sug-to"), function () { return document.getElementById("tw-mode").value; }, "to");
    ["tw-from", "tw-to", "tw-date", "tw-mode"].forEach(function (id) {
        var node = document.getElementById(id);
        if (node)
            node.addEventListener("change", loadTripSchedule);
        if (node && node.tagName === "INPUT")
            node.addEventListener("input", loadTripSchedule);
    });
    var cIn = document.getElementById("tw-country"), cBox = document.getElementById("tw-sug-country");
    cIn.addEventListener("input", function () {
        var q = cIn.value.trim().toLowerCase();
        var items = !q || !COUNTRY_LIST ? [] : COUNTRY_LIST.filter(function (c) {
            return countryLabel(c).toLowerCase().indexOf(q) >= 0 || String(c.i).toLowerCase().indexOf(q) >= 0;
        }).slice(0, 8);
        if (!items.length) {
            cBox.classList.remove("on");
            cBox.innerHTML = "";
            return;
        }
        cBox.innerHTML = items.map(function (c) { return '<div data-iso="' + c.i + '">' + escLabel(countryLabel(c)) + "</div>"; }).join("");
        cBox.classList.add("on");
        cBox.querySelectorAll("div").forEach(function (d) {
            d.addEventListener("pointerdown", function (ev) {
                ev.preventDefault();
                var id = d.getAttribute("data-iso");
                if (tw.countries.indexOf(id) < 0)
                    tw.countries.push(id);
                tw.focus = id;
                cIn.value = "";
                cBox.classList.remove("on");
                paintTripWindow();
            });
        });
    });
    function addDraftRoute() {
        var fromEl = document.getElementById("tw-from"), toEl = document.getElementById("tw-to");
        var from = fromEl ? fromEl.value.trim() : "", to = toEl ? toEl.value.trim() : "";
        var dateEl = document.getElementById("tw-date");
        var date = dateEl ? dateEl.value : "";
        if (!from && !to && !date)
            return Promise.resolve(true);
        editingId = tw && tw.editId ? tw.editId : null;
        fMode.value = document.getElementById("tw-mode").value;
        fFrom.value = from;
        fTo.value = to;
        document.getElementById("f-date").value = date;
        document.getElementById("f-time").value = document.getElementById("tw-time").value;
        var typedFlight = document.getElementById("tw-flight");
        document.getElementById("f-flight").value = typedFlight ? typedFlight.value.trim() : "";
        var made = buildRouteFromForm();
        if (!made)
            return Promise.resolve(false);
        if (twPick && made.mode === "plane" && twPick.date === date && twPick.from === made.fromCode && twPick.to === made.toCode) {
            made.flight = twPick.flight || made.flight;
            if (twPick.airline)
                made.airline = twPick.airline;
            if (twPick.airlineIata)
                made.airlineIata = twPick.airlineIata;
            if (twPick.aircraft)
                made.aircraft = twPick.aircraft;
            if (twPick.airMin)
                made.airMin = twPick.airMin;
            if (twPick.time)
                made.time = twPick.time;
        }
        var both = document.getElementById("tw-both");
        var backDateEl = document.getElementById("tw-date-back");
        if (both && both.checked && !(backDateEl && backDateEl.value)) {
            formStop("Укажите дату обратно");
            return Promise.resolve(false);
        }
        function pushOne(m) {
            tw.routes = tw.routes.filter(function (x) { return x.id !== m.id; });
            tw.routes.push(m);
            absorbRoute(m);
        }
        function clearFields() {
            if (fromEl)
                fromEl.value = "";
            if (toEl)
                toEl.value = "";
            var typed = document.getElementById("tw-flight");
            if (typed)
                typed.value = "";
            if (dateEl)
                dateEl.value = "";
            document.getElementById("tw-time").value = "";
            if (both)
                both.checked = false;
            if (backDateEl) {
                backDateEl.hidden = true;
                backDateEl.value = "";
            }
            if (tw)
                tw.editId = null;
            editingId = null;
        }
        return enrichFlight(made).then(function (out) {
            pushOne(out);
            if (!(both && both.checked)) {
                clearFields();
                return true;
            }
            var back = { id: "u" + (Date.now() + 1), mode: out.mode, flight: out.mode === "plane" ? "Flight" : out.flight, from: out.to, to: out.from, date: backDateEl.value };
            if (out.toCode)
                back.fromCode = out.toCode;
            if (out.fromCode)
                back.toCode = out.fromCode;
            return enrichFlight(back).then(function (ret) {
                pushOne(ret);
                clearFields();
                return true;
            });
        });
    }
    document.getElementById("tw-add-route").onclick = function () {
        addDraftRoute().then(function (ok) {
            if (!ok)
                return;
            paintTripWindow();
            if (typeof window.showTwStep === "function")
                window.showTwStep(1);
        });
    };
    var findFlight = document.getElementById("tw-find-flight");
    if (findFlight)
        findFlight.onclick = function () { findTripFlights(); };
    w.addEventListener("click", function (e) {
        var take = e.target.closest && e.target.closest("[data-take]");
        var rr = e.target.closest && e.target.closest("[data-drop-route]");
        var cc = e.target.closest && e.target.closest("[data-drop-c]");
        var rg = e.target.closest && e.target.closest("[data-drop-r]");
        var reg = e.target.closest && e.target.closest("[data-reg]");
        if (take) {
            var got = routeById(take.getAttribute("data-take"));
            if (got) {
                tw.routes.push({ saved: true, id: got.id, mode: got.mode, from: got.from, to: got.to, date: got.date, time: got.time || "", fromCode: got.fromCode || "", toCode: got.toCode || "", coords: got.coords || null });
                absorbRoute(got);
                paintTripWindow();
            }
        }
        else if (rr) {
            var idx = +rr.getAttribute("data-drop-route");
            var gone = tw.routes[idx];
            if (gone && gone.saved && gone.id) {
                deleteRoute(gone.id);
                if (deleted.indexOf(gone.id) < 0)
                    return;
            }
            tw.routes.splice(idx, 1);
            paintTripWindow();
        }
        else if (cc) {
            var id = cc.getAttribute("data-drop-c");
            tw.countries = tw.countries.filter(function (x) { return x !== id; });
            tw.regions = tw.regions.filter(function (rid) { return countryOfRid(rid) !== id; });
            if (tw.focus === id)
                tw.focus = tw.countries.length ? tw.countries[tw.countries.length - 1] : "";
            paintTripWindow();
        }
        else if (rg) {
            var rid = rg.getAttribute("data-drop-r");
            tw.regions = tw.regions.filter(function (x) { return x !== rid; });
            paintTripWindow();
        }
        else if (reg) {
            var idr = reg.getAttribute("data-reg");
            var at = tw.regions.indexOf(idr);
            if (at >= 0)
                tw.regions.splice(at, 1);
            else
                tw.regions.push(idr);
            paintTripWindow();
        }
    });
    document.getElementById("tw-close").onclick = closeTripWindow;
    var bothBox = document.getElementById("tw-both"), backDate = document.getElementById("tw-date-back");
    if (bothBox && backDate)
        bothBox.onchange = function () { backDate.hidden = !bothBox.checked; };
    var freeMore = document.getElementById("tw-free-more");
    if (freeMore)
        freeMore.onclick = function () { tw.freeAll = true; paintTripWindow(); };
    document.getElementById("tw-save").onclick = function () {
        addDraftRoute().then(function (ok) {
            if (!ok)
                return;
            if (!tw.routes.length && !tw.countries.length && !tw.regions.length) {
                formStop("Отметьте страну, регион или маршрут");
                return;
            }
            var ids = [], i, bag;
            for (i = 0; i < tw.routes.length; i++) {
                if (tw.routes[i].saved) {
                    ids.push(tw.routes[i].id);
                    continue;
                }
                var id = commitRoute(tw.routes[i]);
                if (id)
                    ids.push(id);
            }
            for (i = 0; i < tw.routes.length; i++) {
                bag = endpointBag(routeById(tw.routes[i].id) || tw.routes[i]);
                bag.countries.forEach(function (cid) { if (tw.countries.indexOf(cid) < 0)
                    tw.countries.push(cid); });
                bag.regions.forEach(function (rid) { if (tw.regions.indexOf(rid) < 0)
                    tw.regions.push(rid); });
            }
            var nameEl = document.getElementById("tw-name");
            var title = nameEl ? nameEl.value.trim() : "";
            if (!title) {
                title = tw.countries.map(function (id) { var c = countryRecord(id); return c ? countryLabel(c) : id; }).slice(0, 3).join(", ");
                if (!title && tw.routes.length)
                    title = (tw.routes[0].from || "") + " → " + (tw.routes[0].to || "");
                if (!title)
                    title = t("Поездка");
            }
            var tid = tw.id || ("j" + Date.now());
            if (!(tw.looseEdit && !tw.id))
                saveTrips(upsertTrip(loadTrips(), { id: tid, title: title, countries: tw.countries.slice(), regions: tw.regions.slice(), routes: ids }));
            closeTripWindow();
            render();
            if (!tw.looseEdit)
                openJourney(tid);
        });
    };
    document.getElementById("tw-delete").onclick = function () {
        if (!tw.id)
            return;
        if (!formAsk("Удалить поездку"))
            return;
        saveTrips(removeTrip(loadTrips(), tw.id));
        if (selectedTripId === tw.id)
            selectedTripId = null;
        closeTripWindow();
        render();
    };
}
bindTripWindow();
(function accountUi() {
    if (window.__TRAVELEK_READONLY)
        document.body.classList.add("ro");
    var banner = document.getElementById("view-banner");
    if (banner && window.__TRAVELEK_READONLY) {
        banner.hidden = false;
        banner.innerHTML = '<span>' + t("Дневник: ") + (window.__TRAVELEK_VIEW_NAME || t("Пользователь")) + '</span>';
        var back = document.createElement("button");
        back.type = "button";
        back.textContent = t("К своей карте");
        back.onclick = function () { if (window.__exitView)
            window.__exitView(); };
        banner.appendChild(back);
    }
    var panel = document.getElementById("account-panel");
    var btn = document.getElementById("account-btn");
    if (btn && panel)
        btn.onclick = function (e) {
            e.stopPropagation();
            var s = document.getElementById("settings-panel");
            if (s)
                s.classList.remove("on");
            panel.classList.add("on");
            fillAccount();
        };
    var close = document.getElementById("account-close");
    if (close && panel)
        close.onclick = function () { panel.classList.remove("on"); };
    function statBox(n, label) { return '<div><b>' + n + '</b><span>' + label + '</span></div>'; }
    function diaryTotals() {
        try {
            if (typeof window.__travelekStats === "function")
                return window.__travelekStats();
        }
        catch (e) { }
        return { routes: 0, countries: 0, regions: { got: 0, total: 0 }, plane: 0, train: 0, car: 0 };
    }
    function paintAccounts() {
        if (typeof window.__paintAccounts === "function")
            window.__paintAccounts();
    }
    function fillAccount() {
        if (window.__ensureOwner)
            window.__ensureOwner();
        var me = window.__TRAVELEK_ME || {};
        var loginNow = String(me.login || me.email || me.name || "").toLowerCase().replace(/@travelek\.app$/, "");
        var adminOk = me.role === "admin" || loginNow === "admin";
        if (!adminOk) {
            try {
                var stored = JSON.parse(localStorage.getItem("travelek-users") || "[]");
                for (var si = 0; si < stored.length; si++) {
                    if (!stored[si])
                        continue;
                    var storedLogin = String(stored[si].login || stored[si].email || "").toLowerCase().replace(/@travelek\.app$/, "");
                    var same = stored[si].id === me.id || storedLogin === loginNow;
                    if (same && (stored[si].role === "admin" || storedLogin === "admin"))
                        adminOk = true;
                }
            }
            catch (e) { }
        }
        var usersBox = document.getElementById("users-box");
        if (usersBox)
            usersBox.style.display = adminOk ? "block" : "none";
        var aeroBox = document.getElementById("admin-aero");
        if (aeroBox)
            aeroBox.hidden = !adminOk;
        var accountsCard = document.getElementById("accounts-card");
        if (accountsCard)
            accountsCard.style.display = adminOk ? "block" : "none";
        var openAcc = document.getElementById("open-accounts");
        if (openAcc)
            openAcc.style.display = "flex";
        var err = document.getElementById("acct-err");
        if (err && !adminOk)
            err.textContent = "";
        var who = document.getElementById("account-who");
        if (who)
            who.textContent = (me.role === "admin" ? t("Администратор") : t("Пользователь")) + (me.email ? (" · " + String(me.email).replace(/@travelek\.app$/, "")) : "");
        if (adminOk)
            paintAccounts();
        var nowLine = document.getElementById("acc-pass-now");
        if (nowLine && nowLine.closest(".passline"))
            nowLine.closest(".passline").hidden = me.role === "admin";
        var name = document.getElementById("acc-name");
        if (name && !name.value)
            name.value = me.name || "";
        var tot = diaryTotals();
        var box = document.getElementById("account-stats");
        try {
            if (box)
                box.innerHTML = statBox(tot.countries, t("стран")) + statBox(ofCount((tot.regions && tot.regions.got) || 0, (tot.regions && tot.regions.total) || 0, "").replace(/\s+$/, ""), t("регионов РФ")) + statBox((tot.plane || 0).toLocaleString(currentLang() === "en" ? "en" : "ru-RU"), t("самолет, км")) + statBox((tot.train || 0).toLocaleString(currentLang() === "en" ? "en" : "ru-RU"), t("поезд, км")) + statBox((tot.car || 0).toLocaleString(currentLang() === "en" ? "en" : "ru-RU"), t("авто, км")) + statBox(String(tot.routes), t("маршрутов"));
        }
        catch (e) { }
    }
    window.__fillAccount = fillAccount;
    paintAccounts();
    var must = document.getElementById("must-pass");
    if (must && window.__TRAVELEK_ME && window.__TRAVELEK_ME.mustChange)
        must.classList.add("on");
    var mustSave = document.getElementById("must-pass-save");
    if (mustSave)
        mustSave.onclick = function () {
            var a = document.getElementById("must-pass-1").value;
            var b = document.getElementById("must-pass-2").value;
            var err = document.getElementById("must-pass-err");
            if (a.length < 8) {
                if (err)
                    err.textContent = "Минимум 8 символов";
                return;
            }
            if (a !== b) {
                if (err)
                    err.textContent = "Пароли не совпадают";
                return;
            }
            if (!window.__setOwnPassword)
                return;
            window.__setOwnPassword(a).then(function () { if (must)
                must.classList.remove("on"); }).catch(function () { if (err)
                err.textContent = "Не удалось сохранить"; });
        };
    var list = document.getElementById("admin-list");
    if (list)
        list.onclick = function (e) {
            var del = e.target.closest("[data-del]");
            if (del) {
                e.preventDefault();
                e.stopPropagation();
                var who = del.getAttribute("data-login") || "этот аккаунт";
                if (!confirm("Удалить " + who + "? Его дневник тоже сотрётся."))
                    return;
                if (!window.__adminDelete)
                    return;
                window.__adminDelete(del.getAttribute("data-del")).then(function () { fillAccount(); }).catch(function (err) { alert(err && err.message ? err.message : "Не удалось удалить"); });
                return;
            }
            var pass = e.target.closest("[data-pass]");
            if (pass) {
                e.preventDefault();
                e.stopPropagation();
                var login = pass.getAttribute("data-login") || "пользователя";
                var p1 = window.prompt("Новый пароль для " + login + ". Минимум 8 символов");
                if (!p1)
                    return;
                var p2 = window.prompt("Повторите пароль для " + login);
                if (p1 !== p2) {
                    alert("Пароли не совпадают");
                    return;
                }
                if (!window.__adminSetPassword)
                    return;
                window.__adminSetPassword(pass.getAttribute("data-pass"), p1).then(function () {
                    alert("Пароль для " + login + " изменён. Со следующего входа действует новый.");
                }).catch(function (err) { alert(err && err.message ? err.message : "Не удалось сменить пароль"); });
                return;
            }
            var b = e.target.closest("[data-user]");
            if (!b || !window.__openDiary)
                return;
            window.__openDiary(b.getAttribute("data-user"));
        };
    var nameSave = document.getElementById("acc-name-save");
    if (nameSave)
        nameSave.onclick = function () {
            var name = (document.getElementById("acc-name").value || "").trim();
            if (!name || typeof window.__cloudRename !== "function")
                return;
            window.__cloudRename(name).then(function () {
                if (window.__TRAVELEK_ME)
                    window.__TRAVELEK_ME.name = name;
                alert("Имя сохранено");
            }).catch(function (e) { alert(e && e.message ? e.message : "Не сохранилось"); });
        };
    var passSave = document.getElementById("acc-pass-save");
    if (passSave)
        passSave.onclick = function () {
            var now = document.getElementById("acc-pass-now").value;
            var next = document.getElementById("acc-pass").value;
            var next2 = document.getElementById("acc-pass2").value;
            if (next !== next2) {
                alert("Новые пароли не совпадают");
                return;
            }
            if ((window.__TRAVELEK_ME && window.__TRAVELEK_ME.role) === "admin" && window.__setOwnPassword) {
                window.__setOwnPassword(next).then(function () {
                    document.getElementById("acc-pass").value = "";
                    document.getElementById("acc-pass2").value = "";
                    alert(t("Пароль изменён"));
                }).catch(function () { alert("Пароль короче 8 символов"); });
                return;
            }
            if (!window.__changePassword)
                return;
            window.__changePassword(now, next).then(function () {
                document.getElementById("acc-pass-now").value = "";
                document.getElementById("acc-pass").value = "";
                document.getElementById("acc-pass2").value = "";
                alert(t("Пароль изменён"));
            }).catch(function () { alert(t("Не удалось сменить пароль. Проверьте текущий.")); });
        };
    var create = document.getElementById("new-user");
    if (create)
        create.onclick = function () {
            if (typeof window.__cloudCreate !== "function") {
                alert(t("Список аккаунтов не загрузился."));
                return;
            }
            var login = document.getElementById("new-login").value;
            var pass = document.getElementById("new-pass").value;
            var pass2 = document.getElementById("new-pass2").value;
            if (pass !== pass2) {
                alert("Пароли не совпадают");
                return;
            }
            window.__cloudCreate(login, pass, login).then(function () {
                document.getElementById("new-login").value = "";
                document.getElementById("new-pass").value = "";
                document.getElementById("new-pass2").value = "";
                alert(t("Аккаунт создан. Теперь по этому логину можно войти с любого телефона."));
                fillAccount();
            }).catch(function (e) {
                var msg = e && e.message ? t(e.message) : t("Не удалось создать");
                var err = document.getElementById("acct-err");
                if (err)
                    err.textContent = msg;
                alert(msg);
            });
        };
    var out = document.getElementById("account-logout");
    if (out)
        out.onclick = function () { if (window.__signOut)
            window.__signOut(); };
    var moreAcc = document.getElementById("accounts-more");
    if (moreAcc)
        moreAcc.onclick = function () {
            var box = document.getElementById("admin-list");
            if (!box)
                return;
            var on = box.classList.toggle("open");
            moreAcc.textContent = on ? t("Свернуть") : t("Показать все");
        };
    var openAccounts = document.getElementById("open-accounts");
    if (openAccounts)
        openAccounts.onclick = function () {
            var s = document.getElementById("settings-panel");
            if (s)
                s.classList.remove("on");
            var panel = document.getElementById("account-panel");
            if (panel)
                panel.classList.add("on");
            fillAccount();
        };
    document.querySelectorAll("[data-eye]").forEach(function (btn) {
        btn.addEventListener("click", function () {
            var input = document.getElementById(btn.getAttribute("data-eye"));
            if (!input)
                return;
            var show = input.type === "password";
            input.type = show ? "text" : "password";
            btn.textContent = show ? t("Скрыть") : t("Показать");
        });
    });
    if (typeof applyI18n === "function")
        applyI18n();
})();
workspace = createWorkspace({
    t, settings: openSettings, cancelEditor: closeTripWindow, journey: paintJourney,
    stats: () => { refillYears(); fillAnalytics(); },
    section: routesForSection,
    endTrip: () => { detailId = null; document.getElementById("journey-body").replaceChildren(); document.getElementById("journey-body")._signature = null; }
});
document.getElementById("journey-body").onclick = journeyAction;
document.getElementById("exit-journey").onclick = () => workspace.desktop();
