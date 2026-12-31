// The Clot mark: a drop drawn as one bar, open on the right. Shared by the home page artwork and the logo.
const N = 480, { sin, cos, PI } = Math;
let ring = Array.from({ length: N }, (_, i) => { const a = i / N * PI * 2; return [2.2 * sin(a) * Math.abs(sin(a / 2)) ** 1.15, 2.12 * cos(a) + 0.06]; });
for (let k = 0; k < 1500; k++) ring = ring.map(([x, y], i) => { const a = ring[(i + N - 1) % N], b = ring[(i + 1) % N]; return [x * 0.5 + (a[0] + b[0]) * 0.25, y * 0.5 + (a[1] + b[1]) * 0.25]; });
const MID = Math.round(N * 0.3);
export const GAP = ring[MID];
export const outline = open => { const cut = Math.round(N * open / 2 * 1.0), out = []; for (let i = MID + cut; i <= MID + N - cut; i += 4) out.push(ring[i % N]); return out; };
