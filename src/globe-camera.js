const rad = Math.PI / 180;
export function wrapLon(lon) { return lon - 360 * Math.floor((lon + 180) / 360); }
// Centre the angular extent, independent of the number of vertices on each leg.
export function globeFit(points, width, height, padX, padY, cap) {
    const vectors = points.map(([lat, lon]) => {
        const a = lon * rad, b = lat * rad;
        return [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
    });
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    function farthest(a) {
        let best = vectors[0], min = Infinity;
        for (const v of vectors) {
            const d = dot(a, v);
            if (d < min) {
                min = d;
                best = v;
            }
        }
        return best;
    }
    const a = farthest(vectors[0]), b = farthest(a);
    let center = a.map((v, i) => v + b[i]);
    if (Math.hypot(...center) < 1e-6)
        center = vectors[Math.floor(vectors.length / 2)];
    const lo = Math.atan2(center[0], center[2]);
    const la = Math.max(-85 * rad, Math.min(85 * rad, Math.atan2(center[1], Math.hypot(center[0], center[2]))));
    const east = [Math.cos(lo), 0, -Math.sin(lo)];
    const north = [-Math.sin(lo) * Math.sin(la), Math.cos(la), -Math.cos(lo) * Math.sin(la)];
    const front = [Math.sin(lo) * Math.cos(la), Math.sin(la), Math.cos(lo) * Math.cos(la)];
    const w = Math.max(30, width / 2 - padX), h = Math.max(30, height / 2 - padY);
    let scale = 0;
    for (const v of vectors) {
        if (dot(front, v) <= 0) {
            scale = Infinity;
            break;
        }
        scale = Math.max(scale, Math.abs(dot(east, v)) / w, Math.abs(dot(north, v)) / h);
    }
    return { lon: lo / rad, lat: la / rad, z: Math.max(1, Math.min(cap, 1 / (scale * .45 * Math.min(width, height)))) };
}
