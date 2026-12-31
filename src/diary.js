import { isFuture } from "./when.js?v=135";
export function upsertTrip(trips, trip) {
    return [trip].concat(trips.filter(function (item) { return item.id !== trip.id; }));
}
export function removeTrip(trips, id) {
    return trips.filter(function (item) { return item.id !== id; });
}
export function rememberDeleted(ids, id) {
    if (!id || ids.indexOf(id) >= 0)
        return ids.slice();
    return ids.concat(id);
}
export function withoutRoute(extra, id) {
    return extra.filter(function (item) { return item.id !== id; });
}
export function filterRoutes(routes, tab, opt) {
    const year = opt && opt.year && opt.year !== "all" ? opt.year : "";
    const mode = opt && opt.mode && opt.mode !== "all" ? opt.mode : "";
    const dated = tab === "future" || tab === "past";
    return routes.filter(function (route) {
        if (tab === "future" && !isFuture(route))
            return false;
        if (tab === "past" && isFuture(route))
            return false;
        if (dated && year && (route.date || "").slice(0, 4) !== year)
            return false;
        if (mode && route.mode !== mode)
            return false;
        return true;
    }).slice().sort(function (a, b) {
        return ((a.date || "") + " " + (a.time || "")).localeCompare((b.date || "") + " " + (b.time || ""));
    });
}
export function regionsOnTab(routes, tab, regionsOf) {
    const seen = {};
    const out = [];
    filterRoutes(routes, tab).forEach(function (route) {
        regionsOf(route).forEach(function (id) {
            if (!id || seen[id])
                return;
            seen[id] = true;
            out.push(id);
        });
    });
    return out;
}
// A journey can span several diary tabs and years. Its own history is never filtered.
export function describeTrip(routes, distance) {
    const unique = [...new Map(routes.map(r => [r.id, r])).values()];
    const legs = unique.sort((a, b) => ((a.date || "9999") + " " + (a.time || "")).localeCompare((b.date || "9999") + " " + (b.time || "")));
    const modes = new Map();
    const places = new Set();
    let start = "", end = "", km = 0, minutes = 0, future = 0, unknown = 0;
    const history = legs.map(r => {
        const length = distance(r);
        const known = Number.isFinite(length) && length > 0;
        const value = known ? length : 0;
        const mode = r.mode || "other", group = modes.get(mode) || { count: 0, km: 0 };
        group.count++;
        group.km += value;
        modes.set(mode, group);
        km += value;
        if (!known)
            unknown++;
        if (r.mode === "plane" && Number(r.airMin) > 0)
            minutes += Number(r.airMin);
        const later = isFuture(r);
        if (later)
            future++;
        for (const place of [r.from, r.to])
            if (place?.trim())
                places.add(place.trim().toLowerCase());
        for (const d of [r.date, r.arrDate]) {
            if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d)))
                continue;
            if (!start || d < start)
                start = d;
            if (!end || d > end)
                end = d;
        }
        return { r, km: value, later };
    });
    const days = start ? 1 + (Date.parse(end) - Date.parse(start)) / 86400000 : 0;
    return { history, km, unknown, days, minutes, start, end, places: places.size, future, modes };
}
