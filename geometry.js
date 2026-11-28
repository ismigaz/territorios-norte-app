const epsilon = 0.00001;
const close = ring => [...ring, ring[0]];
const asClipping = geometry => geometry.map(poly => poly.map(close));

export function area(ring) {
  return Math.abs(ring.reduce((total, [x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    return total + x * v - u * y;
  }, 0)) / 2;
}

function orientation([x, y], [a, b], [c, d]) {
  const w = (a - x) * (d - y) - (b - y) * (c - x);
  return Math.abs(w) < epsilon ? 0 : Math.sign(w);
}

function straddles(a, b, c, d) {
  const s1 = orientation(a, b, c);
  const s2 = orientation(a, b, d);
  if (s1 && s2) return s1 !== s2;
  return [c, d].some((p, i) => !(i ? s2 : s1) && p.every((v, j) =>
    v >= Math.min(a[j], b[j]) - epsilon && v <= Math.max(a[j], b[j]) + epsilon));
}

export function isSimple(points) {
  if (new Set(points.map(p => p.join(','))).size !== points.length) return false;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    for (let j = i + 2; j < points.length; j++) {
      const k = (j + 1) % points.length;
      if (k === i) continue;
      const c = points[j];
      const d = points[k];
      if (straddles(a, b, c, d) && straddles(c, d, a, b)) return false;
    }
  }
  return true;
}

export function outsideArea(polygon, boundary) {
  return window.polygonClipping.difference(asClipping(polygon), asClipping(boundary))
    .reduce((sum, poly) => sum + area(poly[0]) - poly.slice(1).reduce((holes, ring) => holes + area(ring), 0), 0);
}

export function containsPoint(geometry, [x, y]) {
  const inside = ring => ring.reduce((crossed, [a, b], i) => {
    const [c, d] = ring[(i + 1) % ring.length];
    return (b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a ? !crossed : crossed;
  }, false);
  return geometry.some(([outer, ...holes]) => inside(outer) && !holes.some(inside));
}
