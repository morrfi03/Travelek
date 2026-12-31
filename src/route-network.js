const rad = Math.PI / 180;
function distance(a, b) {
    const h = Math.sin((a[0] - b[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((a[1] - b[1]) * rad / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
// Match vertices at the precision of the source. Never draw the distance from
// a town centre to its nearest station as a piece of track.
export class Network {
    nodes = new Map();
    cells = new Map();
    add(lat, lng, prev) {
        if (this.components.size)
            this.components.clear();
        const id = Math.round(lat * 100) * 40000 + Math.round(lng * 100);
        let node = this.nodes.get(id);
        if (!node) {
            node = { point: [lat, lng], links: new Map() };
            this.nodes.set(id, node);
            const cell = Math.floor(lat) * 400 + Math.floor(lng);
            const bucket = this.cells.get(cell) || [];
            bucket.push(id);
            this.cells.set(cell, bucket);
        }
        if (prev != null && prev !== id) {
            const other = this.nodes.get(prev), km = distance(node.point, other.point);
            node.links.set(prev, km);
            other.links.set(id, km);
        }
        return id;
    }
    components = new Map();
    component(start) {
        if (this.components.has(start))
            return this.components.get(start);
        const stack = [start];
        this.components.set(start, start);
        while (stack.length) {
            for (const id of this.nodes.get(stack.pop()).links.keys()) {
                if (this.components.has(id))
                    continue;
                this.components.set(id, start);
                stack.push(id);
            }
        }
        return start;
    }
    nearby(p) {
        const hits = [];
        for (let i = Math.floor(p[0]) - 1; i <= Math.floor(p[0]) + 1; i++)
            for (let j = Math.floor(p[1]) - 1; j <= Math.floor(p[1]) + 1; j++)
                for (const id of this.cells.get(i * 400 + j) || []) {
                    const d = distance(p, this.nodes.get(id).point);
                    if (d <= 10)
                        hits.push({ id, d });
                }
        return hits.sort((a, b) => a.d - b.d);
    }
    trace(from, to) {
        // A city can have several termini. Select the closest connected pair
        // without joining any of the otherwise disconnected tracks.
        let start, goal, best = Math.min(21, distance(from, to) * .65);
        const ends = this.nearby(to);
        for (const a of this.nearby(from))
            for (const b of ends) {
                if (a.id === b.id || a.d + b.d >= best)
                    continue;
                if (this.component(a.id) !== this.component(b.id))
                    continue;
                start = a.id;
                goal = b.id;
                best = a.d + b.d;
            }
        if (start == null || goal == null || start === goal)
            return null;
        const dest = this.nodes.get(goal).point, limit = distance(from, to) * 3 + 15;
        const costs = new Map([[start, 0]]), parent = new Map();
        const queue = [{ id: start, cost: 0, rank: 0 }];
        while (queue.length) {
            const cur = queue[0], last = queue.pop();
            if (queue.length) {
                let i = 0;
                while (i * 2 + 1 < queue.length) {
                    let j = i * 2 + 1;
                    if (j + 1 < queue.length && queue[j + 1].rank < queue[j].rank)
                        j++;
                    if (queue[j].rank >= last.rank)
                        break;
                    queue[i] = queue[j];
                    i = j;
                }
                queue[i] = last;
            }
            if (cur.cost !== costs.get(cur.id))
                continue;
            if (cur.id === goal) {
                const path = [];
                for (let id = goal; id != null; id = parent.get(id))
                    path.push(this.nodes.get(id).point);
                return path.reverse();
            }
            for (const [id, d] of this.nodes.get(cur.id).links) {
                const cost = cur.cost + d;
                if (cost >= (costs.get(id) ?? Infinity))
                    continue;
                const rank = cost + distance(this.nodes.get(id).point, dest);
                if (rank > limit)
                    continue;
                parent.set(id, cur.id);
                costs.set(id, cost);
                let i = queue.length;
                while (i > 0) {
                    const j = (i - 1) >> 1;
                    if (queue[j].rank <= rank)
                        break;
                    queue[i] = queue[j];
                    i = j;
                }
                queue[i] = { id, cost, rank };
            }
        }
        return null;
    }
}
export function drivingPath(data, a, b) {
    const route = data?.code === "Ok" && data.routes?.[0];
    if (!Array.isArray(route?.legs) || !route.legs.length || !route.legs.every(leg => Array.isArray(leg?.steps) && leg.steps.length &&
        leg.steps.every(step => step?.mode === "driving" && !/ferry|паром/i.test(step.name || ""))))
        return null;
    const raw = route.geometry?.coordinates;
    if (!Array.isArray(raw) || raw.length < 2)
        return null;
    const path = [];
    for (const p of raw) {
        if (!Number.isFinite(p?.[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90)
            return null;
        const point = [p[1], p[0]];
        if (path.length && distance(path.at(-1), point) > 12)
            return null;
        path.push(point);
    }
    if (distance([a.lat, a.lng], path[0]) > 3 || distance([b.lat, b.lng], path.at(-1)) > 3)
        return null;
    return path;
}
// Reject sustained open water. The atlas is quantised to 0.01 degrees,
// so one isolated shoreline sample is not enough to classify a crossing.
export function crossesSea(path, isLand, maxGap = 160) {
    let water = 0;
    for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i], km = distance(a, b);
        if (km > maxGap || !Number.isFinite(km))
            return true;
        const n = Math.max(1, Math.ceil(km));
        for (let j = 0; j < n; j++) {
            const t = (j + .5) / n, lat = a[0] + (b[0] - a[0]) * t, lng = a[1] + (b[1] - a[1]) * t;
            if (isLand(lat, lng))
                water = 0;
            else if ((water += km / n) > 2)
                return true;
        }
    }
    return false;
}
