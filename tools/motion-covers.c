// RØK1N Signature Collection – Cover-Artworks (prozedural, eigene Komposition je Szene)
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef struct { float r, g, b; } c3;
static c3 C(float r, float g, float b) { c3 c = { r, g, b }; return c; }
static c3 add(c3 a, c3 b) { return C(a.r + b.r, a.g + b.g, a.b + b.b); }
static c3 mul(c3 a, float k) { return C(a.r * k, a.g * k, a.b * k); }
static c3 mulc(c3 a, c3 b) { return C(a.r * b.r, a.g * b.g, a.b * b.b); }
static c3 mixc(c3 a, c3 b, float t) { return C(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t); }
static c3 hex(unsigned h) { float r = ((h >> 16) & 255) / 255.f, g = ((h >> 8) & 255) / 255.f, b = (h & 255) / 255.f; return C(powf(r, 2.2f), powf(g, 2.2f), powf(b, 2.2f)); }
static float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static float sstep(float a, float b, float x) { float t = clampf((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
static float fract(float x) { return x - floorf(x); }
static float h21(float x, float y) { return fract(sinf(x * 127.1f + y * 311.7f) * 43758.5453f); }
static float h11(float x) { return fract(sinf(x * 91.345f) * 47453.5453f); }
static float vnoise(float x, float y) {
  float ix = floorf(x), iy = floorf(y), fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  float a = h21(ix, iy), b = h21(ix + 1, iy), c = h21(ix, iy + 1), d = h21(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
static float fbm(float x, float y, int o) { float s = 0, a = 0.5f; for (int i = 0; i < o; i++) { s += a * vnoise(x, y); x = x * 2.03f + 17.1f; y = y * 2.01f + 3.7f; a *= 0.5f; } return s; }
// Voronoi: F1, F2, Zellen-ID
static void voro(float x, float y, float *f1, float *f2, float *id, float *cx, float *cy) {
  float ix = floorf(x), iy = floorf(y); *f1 = 9; *f2 = 9;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    float gx = ix + i, gy = iy + j; float px = gx + h21(gx, gy), py = gy + h21(gy + 7.3f, gx + 1.1f);
    float d = sqrtf((x - px) * (x - px) + (y - py) * (y - py));
    if (d < *f1) { *f2 = *f1; *f1 = d; *id = h21(gx * 1.7f, gy * 2.3f); *cx = px; *cy = py; } else if (d < *f2) *f2 = d;
  }
}

// signierter Abstand zu konvexem Polygon (Punkte gegen den Uhrzeigersinn), negativ innen
static float sdPoly(float x, float y, const float *px, const float *py, int n) {
  float d = -1e9f;
  for (int i = 0; i < n; i++) { int j = (i + 1) % n; float ex = px[j] - px[i], ey = py[j] - py[i]; float l = sqrtf(ex * ex + ey * ey); float nx = ey / l, ny = -ex / l;
    float s = (x - px[i]) * nx + (y - py[i]) * ny; if (s > d) d = s; }
  return d;
}
// Splitter: gestreckte Raute um (cx,cy), Länge L, Breite B, Winkel a; liefert SDF und Lage entlang der Achse (t ∈ -1..1) sowie Seite (für Facetten)
static float shard(float x, float y, float cx, float cy, float L, float B, float a, float *t, float *side) {
  float ca = cosf(a), sa = sinf(a); float lx = (x - cx) * ca + (y - cy) * sa, ly = -(x - cx) * sa + (y - cy) * ca;
  float px[4] = { L, 0.15f * L, -L, -0.1f * L }, py[4] = { 0, B, 0, -B * 0.8f };
  *t = lx / L; *side = ly; return sdPoly(lx, ly, px, py, 4);
}
static float lumf(c3 c) { return 0.2126f * c.r + 0.7152f * c.g + 0.0722f * c.b; }
static float glow(float d, float w) { return expf(-(d * d) / (w * w)); }
static float stars(float x, float y, float dens, float scale) {
  float gx = floorf(x * scale), gy = floorf(y * scale); float s = 0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    float cx = gx + i, cy = gy + j; float h = h21(cx, cy); if (h > dens) continue;
    float px = (cx + h21(cy, cx)) / scale, py = (cy + h21(cx + 3, cy + 5)) / scale;
    float d = hypotf(x - px, y - py) * scale; float br = h21(cx + 9, cy) ; s += br * br * expf(-d * d * 60.f);
  }
  return s;
}
int W = 1600, H = 900; float PH = 0;   // PH: Schleifenphase 0…1 (nahtlos)
#define TAU 6.2831853f
static c3 motion(int k, float u, float v) {
  float A = (float)H / W, P = PH * TAU; c3 o = C(0, 0, 0);
  switch (k) {
  case 0: { // Shockwave: Energiekern, zwei Druckwellen mit Farbsaum, Funken, Bodenreflex
    float cx = 0.58f, cy = 0.30f, r = hypotf(u - cx, (v - cy) * 1.15f);
    o = mixc(hex(0x020510), hex(0x000000), sstep(0, A, v)); o = add(o, mul(hex(0x0A1A3A), fbm(u * 3, v * 3 + PH, 4) * 0.5f));
    for (int i = 0; i < 2; i++) { float f = fract(PH + i * 0.5f); float R = 0.05f + f * 0.75f; float fade = (1 - f) * (1 - f);
      o = add(o, mul(mixc(hex(0x00E5FF), hex(0x7A5CFF), f), glow(r - R, 0.006f + f * 0.02f) * 2.2f * fade));
      o = add(o, mul(hex(0x00FFC6), glow(r - R + 0.02f, 0.03f + f * 0.05f) * 0.5f * fade)); }
    o = add(o, mul(hex(0xE8FFFF), glow(r, 0.02f) * 2.5f)); o = add(o, mul(hex(0x00B8FF), glow(r, 0.09f) * 0.9f));
    for (int i = 0; i < 90; i++) { float a = h11(i * 3.7f) * TAU, sp = 0.3f + 0.7f * h11(i * 1.3f), f = fract(PH * (0.6f + sp * 0.5f) + h11(i)); float rr = 0.04f + f * 0.6f * sp;
      float px = cx + cosf(a) * rr, py = cy + sinf(a) * rr * 0.87f; o = add(o, mul(hex(0x9FF4FF), glow(hypotf(u - px, v - py), 0.0016f) * (1 - f) * 1.6f)); }
    if (v > 0.43f) { float d = v - 0.43f; o = add(o, mul(hex(0x00A8FF), glow(u - cx, 0.1f + d) * expf(-d * 18) * 0.35f)); }
    break; }
  case 1: { // Thunderstorm: Wolkentürme, weicher Blitz mit Verästelung, Regen
    float cl = fbm(u * 2.5f + cosf(P) * 0.08f, v * 3.5f + sinf(P) * 0.05f, 6); float fl = powf(fmaxf(0, sinf(P)), 6);
    o = add(mul(hex(0x020414), 1), mul(mixc(hex(0x0A1A4A), hex(0x2A1060), cl), cl * 1.2f));
    float bx = 0.46f; float best = 1, br = 1;
    for (int i = 0; i < 40; i++) { float y0 = i / 40.f * 0.5f, y1 = (i + 1) / 40.f * 0.5f; float x0 = bx + (fbm(y0 * 7, 3.1f, 4) - 0.5f) * 0.25f, x1 = bx + (fbm(y1 * 7, 3.1f, 4) - 0.5f) * 0.25f;
      float sx = x1 - x0, sy = y1 - y0, t = clampf(((u - x0) * sx + (v - y0) * sy) / (sx * sx + sy * sy), 0, 1); best = fminf(best, hypotf(u - x0 - sx * t, v - y0 - sy * t)); }
    for (int i = 0; i < 20; i++) { float a0 = i / 20.f, a1 = (i + 1) / 20.f; float y0 = 0.18f + a0 * 0.25f, y1 = 0.18f + a1 * 0.25f; float x0 = bx + 0.02f + a0 * 0.15f + (fbm(y0 * 9, 7.7f, 3) - 0.5f) * 0.1f, x1 = bx + 0.02f + a1 * 0.15f + (fbm(y1 * 9, 7.7f, 3) - 0.5f) * 0.1f;
      float sx = x1 - x0, sy = y1 - y0, t = clampf(((u - x0) * sx + (v - y0) * sy) / (sx * sx + sy * sy), 0, 1); br = fminf(br, hypotf(u - x0 - sx * t, v - y0 - sy * t)); }
    o = add(o, mul(hex(0xDDE8FF), (glow(best, 0.0018f) * 2.8f + glow(br, 0.0013f) * 1.4f) * (0.2f + 0.8f * fl)));
    o = add(o, mul(hex(0x6A4AFF), (glow(best, 0.04f) * 0.6f + glow(hypotf(u - bx, v - 0.05f), 0.25f) * 0.5f) * (0.3f + 0.7f * fl) * cl));
    { float ru = u * 220 + v * 50; float rc = floorf(ru); float ry = fract(v * 5 + h11(rc) * 7 + PH * 3); float rain = glow(fract(ru) - 0.5f, 0.05f) * (h11(rc) > 0.8f) * sstep(0, 0.1f, ry) * (1 - sstep(0.2f, 0.4f, ry)); o = add(o, mul(hex(0x9AB8FF), rain * 0.12f)); }
    break; }
  case 2: { // Hyperspace: Sternstreifen aus dem Fluchtpunkt, Länge folgt der Beschleunigung
    float cx = 0.5f, cy = 0.28f; float dx = u - cx, dy = v - cy, r = hypotf(dx, dy), a = atan2f(dy, dx); float sp = 0.5f - 0.5f * cosf(P);
    o = mul(hex(0x01030A), 1);
    for (int L = 0; L < 3; L++) { float n = 90 + L * 60; float lane = floorf((a + 3.1416f) / TAU * n); float h = h21(lane, L);
      float head = fract(h + PH * (1 + L * 0.5f) * (0.6f + h)) * 0.9f; float len = 0.01f + 0.22f * sp * (0.4f + h); float d = head - r;
      float s = d >= 0 && d < len ? (1 - d / len) : 0; float wd = fabsf(fract((a + 3.1416f) / TAU * n) - 0.5f);
      o = add(o, mul(mixc(hex(0xBFEFFF), hex(0x8A5CFF), h * 0.6f), s * glow(wd, 0.08f + 0.1f * L) * (0.6f + 1.6f * sp) * (r * 3)));
    }
    o = add(o, mul(hex(0xDFF6FF), glow(r, 0.012f + 0.03f * sp) * (1.5f + 2 * sp))); o = add(o, mul(hex(0x2050FF), glow(r, 0.2f) * 0.5f * sp));
    break; }
  case 3: { // Molten Core: Lavaströme, Kruste mit glühenden Rissen
    float ox = cosf(P) * 0.15f, oy = sinf(P) * 0.15f; float q = fbm(u * 3 + ox, v * 3 + oy, 5); float h = fbm(u * 4 + 1.8f * q + ox * 0.5f, v * 5 + 1.8f * q - oy * 0.5f, 6);
    float f1, f2, id, ccx, ccy; voro(u * 9 + ox, v * 9 + oy, &f1, &f2, &id, &ccx, &ccy); float crack = 1 - sstep(0.0f, 0.06f, f2 - f1);
    float heat = clampf(sstep(0.38f, 0.72f, h) + crack * 0.35f * sstep(0.35f, 0.6f, h) * (0.5f + fbm(u * 6, v * 6, 3)), 0, 1.2f);
    c3 col = heat < 0.35f ? mixc(hex(0x050000), hex(0x5A0400), heat / 0.35f) : heat < 0.7f ? mixc(hex(0x5A0400), hex(0xFF3A10), (heat - 0.35f) / 0.35f) : mixc(hex(0xFF8A1A), hex(0xFFE08A), (heat - 0.7f) / 0.5f);
    o = mul(col, 0.25f + 0.95f * heat); o = add(o, mul(hex(0x1A0602), 0.2f + 0.3f * fbm(u * 2, v * 2, 3)));
    break; }
  case 4: { // Sentience: Netz aus Lichtfasern, Herzschlag aus der Mitte
    float ph = fract(PH * 2); float beat = glow(ph - 0.1f, 0.05f) + 0.55f * glow(ph - 0.3f, 0.06f);
    float n1 = fbm(u * 4 + 1.3f, v * 4, 5), n2 = fbm(u * 7 + 7.1f, v * 7 + 2.2f, 4); float edge = powf(1 - fabsf(2 * n1 - 1), 18) + 0.6f * powf(1 - fabsf(2 * n2 - 1), 24); float node = powf(1 - fabsf(2 * n1 - 1), 60) * powf(1 - fabsf(2 * n2 - 1), 30) * 4;
    float r = hypotf(u - 0.5f, (v - 0.28f) * 1.2f); float wave = glow(r - fract(PH * 2) * 0.7f, 0.05f) * (1 - fract(PH * 2));
    o = mul(hex(0x01080A), 1); c3 c1 = hex(0x00B8A9), c2 = hex(0x7AF5FF);
    o = add(o, mul(mixc(c1, c2, wave), edge * (0.35f + 1.4f * wave) * (0.4f + 0.6f * fbm(u * 3, v * 3 + PH, 3))));
    o = add(o, mul(c2, node * (0.4f + wave * 1.5f) * 0.8f)); o = add(o, mul(hex(0xC8FFFF), glow(r, 0.05f + beat * 0.03f) * (0.8f + beat * 2)));
    break; }
  case 5: { // Collision: zwei Wellen, Begegnung, Mischfarbe, auslaufende Impulse
    float cyc = 0.5f - 0.5f * cosf(P); float xl = -0.1f + cyc * 0.6f, xr = 1.1f - cyc * 0.6f; float yc = 0.28f + (fbm(u * 3, PH, 3) - 0.5f) * 0.05f;
    o = mul(hex(0x020308), 1); c3 ca = hex(0x00E5FF), cb = hex(0xFF2E88);
    float bandY = glow(v - yc, 0.09f);
    o = add(o, mul(ca, (glow(u - xl, 0.012f) * 2 + (u < xl ? expf(-(xl - u) * 6) * 0.35f : 0)) * bandY));
    o = add(o, mul(cb, (glow(u - xr, 0.012f) * 2 + (u > xr ? expf(-(u - xr) * 6) * 0.35f : 0)) * bandY));
    float meet = sstep(0.85f, 1, cyc); float r = hypotf(u - 0.5f, (v - yc) * 1.3f);
    o = add(o, mul(mixc(hex(0xB070FF), hex(0xFFFFFF), 0.4f), (glow(r, 0.03f) * 3 + glow(r - (1 - cyc) * 0.1f - 0.05f, 0.01f) * 1.5f) * meet));
    for (int i = 0; i < 60; i++) { float a = h11(i) * TAU, rr = 0.03f + h11(i * 2.1f) * 0.25f * meet; o = add(o, mul(hex(0xFFD0FF), glow(hypotf(u - 0.5f - cosf(a) * rr, v - yc - sinf(a) * rr * 0.6f), 0.0016f) * meet * 1.2f)); }
    break; }
  case 6: { // Eclipse: dunkle Scheibe vor leuchtender Korona, Lichtsaum
    float cx = 0.5f + 0.03f * sinf(P), cy = 0.27f; float dx = u - cx, dy = v - cy, r = hypotf(dx, dy), a = atan2f(dy, dx); float R = 0.13f;
    o = mul(hex(0x02040A), 1); o = add(o, stars(u, v, 0.0015f, 380) > 0 ? mul(hex(0x9FB8FF), stars(u, v, 0.0015f, 380) * 0.4f) : C(0,0,0));
    float streams = fbm(a * 3 + cosf(P) * 0.5f, r * 10 - PH * 2, 4); float cor = expf(-(r - R) * 14) * (r > R) * (0.4f + 0.9f * streams);
    o = add(o, mul(mixc(hex(0x2A6BFF), hex(0x00E5FF), streams), cor * 1.4f));
    float rim = glow(r - R, 0.004f) * (0.6f + 0.4f * sinf(a * 2 + P)); o = add(o, mul(hex(0xFFC46A), rim * 2.4f));
    float bead = glow(hypotf(u - (cx + cosf(-0.6f + P * 0.05f) * R), v - (cy + sinf(-0.6f) * R)), 0.012f); o = add(o, mul(hex(0xFFF2D0), bead * 3));
    if (r < R - 0.003f) o = mul(o, 0.02f);
    break; }
  case 7: { // System Glitch: segmentierte Lichtbahnen, versetzte Zeilen, Farbkanal-Versatz
    float st = floorf(PH * 8); o = mul(hex(0x030308), 1);
    for (int ch = 0; ch < 3; ch++) {
      float off = (ch - 1) * 0.006f; float vv = v; float row = floorf(vv * 34); float shift = (h21(row, st) > 0.72f) ? (h21(row, st + 3) - 0.5f) * 0.18f : 0;
      float uu = u + shift + off; float rc = fract(vv * 34); float seg = floorf(uu * (6 + 10 * h21(row, 9))); float on = h21(seg, row) > 0.45f ? 1 : 0;
      float line = glow(rc - 0.5f, 0.12f) * on * (0.4f + 0.6f * h21(seg, row + 2)) * sstep(0.02f, 0.15f, v) * (1 - sstep(0.45f, 0.56f, v));
      c3 col = h21(row, 5) > 0.5f ? hex(0x00E5FF) : hex(0xFF2E88); float k = ch == 0 ? col.r : ch == 1 ? col.g : col.b;
      if (ch == 0) o.r += line * k * 1.4f; else if (ch == 1) o.g += line * k * 1.4f; else o.b += line * k * 1.4f;
    }
    o = add(o, mul(hex(0x2A0A4A), fbm(u * 2, v * 3, 4) * 0.4f));
    float blk = (h21(floorf(u * 40), floorf(v * 24) + st * 5) > 0.985f) ? 1 : 0; o = add(o, mul(hex(0xB8FF3C), blk * 0.4f));
    o = mul(o, 0.85f + 0.15f * (fract(v * 450) > 0.5f));
    break; }
  case 8: { // Bioluminescence: Tiefsee, schwebende Lichtpartikel, die sich zu Gruppen sammeln
    o = mixc(hex(0x011A1E), hex(0x00060A), sstep(0, A, v)); o = add(o, mul(hex(0x003A40), fbm(u * 2 + PH * 0.2f, v * 3, 4) * 0.3f));
    float g = 0.5f - 0.5f * cosf(P);
    for (int i = 0; i < 80; i++) { float bx = h11(i * 1.7f), by = h11(i * 2.9f) * A, ph = h11(i * 4.1f) * TAU; float gx = 0.35f + 0.3f * (i % 3) / 2.f, gy = 0.2f + 0.12f * ((i / 3) % 2);
      float px = bx + 0.03f * cosf(P + ph) + (gx - bx) * g * 0.6f, py = by + 0.02f * sinf(2 * P + ph) + (gy - by) * g * 0.6f; float dep = h11(i * 7.3f); float rr = 0.0015f + (1 - dep) * 0.012f;
      c3 pc = mixc(hex(0x00FFC6), hex(0x7A5CFF), h11(i * 5.5f)); float d = hypotf(u - px, v - py);
      o = add(o, mul(pc, glow(d, rr) * (0.5f + 1.0f * dep) + glow(d, rr * 3.5f) * 0.05f)); }
    break; }
  case 9: { // Midas Touch: goldene Impulse aus einem Tastendruck über schwarzer Seide
    float s = fbm(u * 2.2f, v * 6 + sinf(u * 6) * 0.3f, 5); o = add(mul(hex(0x050302), 1), mul(hex(0x3A2408), powf(s, 2.2f) * 1.2f));
    float cx = 0.42f, cy = 0.33f, r = hypotf(u - cx, (v - cy) * 1.3f);
    for (int i = 0; i < 3; i++) { float f = fract(PH + i / 3.f); o = add(o, mul(mixc(hex(0xFFE6A0), hex(0xFFB020), f), glow(r - f * 0.6f, 0.004f + f * 0.02f) * (1 - f) * 2.2f)); }
    o = add(o, mul(hex(0xFFF0C0), glow(r, 0.012f) * 2.6f)); o = add(o, mul(hex(0xFFB020), glow(r, 0.07f) * 0.6f));
    for (int i = 0; i < 70; i++) { float px = h11(i * 3.3f), py = h11(i * 5.1f) * A + 0.01f * sinf(P + i); o = add(o, mul(hex(0xFFD37A), glow(hypotf(u - px, v - py), 0.0014f) * 0.9f)); }
    break; }
  case 10: { // System Scanner: Scan-Ebene über Raster und Staub, Nachleuchten
    float hz = 0.33f; float xs = 0.12f + 0.76f * (0.5f - 0.5f * cosf(P)); float dir = sinf(P) >= 0 ? 1 : -1;
    o = mixc(hex(0x02050C), hex(0x000000), sstep(0, A, v));
    if (v > hz) { float z = 0.25f / (v - hz + 0.004f); float gx = (u - 0.5f) * z * 7, gz = z * 3; float ln = fmaxf(glow(fract(gx) - 0.5f, 0.03f * z), glow(fract(gz) - 0.5f, 0.03f * z)) * expf(-z * 0.25f); o = add(o, mul(hex(0x0A4A6A), ln * 0.6f)); }
    float d = (u - xs - (v - 0.28f) * 0.15f) * dir; o = add(o, mul(hex(0xD8FCFF), glow(d, 0.003f) * 2.2f)); o = add(o, mul(hex(0x00E5FF), glow(d, 0.03f) * 0.7f));
    if (d < 0) o = add(o, mul(hex(0x0077FF), expf(d * 9) * 0.35f));
    for (int i = 0; i < 80; i++) { float px = h11(i * 2.3f), py = h11(i * 4.7f) * A; float lit = expf(-fabsf(px - xs) * 12); o = add(o, mul(hex(0x7AF5FF), glow(hypotf(u - px, v - py), 0.0016f) * (0.2f + 1.5f * lit))); }
    break; }
  case 11: { // Gravity Well: Akkretionswirbel mit rotierenden Spiralarmen
    float cx = 0.5f, cy = 0.28f; float dx = u - cx, dy = (v - cy) * 1.6f, r = hypotf(dx, dy), a = atan2f(dy, dx);
    o = mul(hex(0x020108), 1);
    float arms = 0.5f + 0.5f * cosf(3 * a - logf(r + 0.01f) * 6 + P); float disk = expf(-r * 5) * (r > 0.04f);
    float tex = fbm(a * 2 + P * 0.3f, r * 12 - PH * 3, 5);
    o = add(o, mul(mixc(hex(0x7A5CFF), hex(0x00E5FF), clampf(r * 3, 0, 1)), powf(arms, 3) * disk * (0.6f + tex) * 1.6f));
    o = add(o, mul(hex(0xFF2E88), powf(arms, 6) * expf(-r * 9) * 0.8f)); o = add(o, mul(hex(0xFFE8FF), glow(r - 0.045f, 0.006f) * 2.4f));
    if (r < 0.04f) o = mul(o, 0.05f);
    for (int i = 0; i < 70; i++) { float rr = 0.05f + h11(i) * 0.35f, aa = h11(i * 2.7f) * TAU + P * (0.08f / rr); o = add(o, mul(hex(0xBFD8FF), glow(hypotf(u - cx - cosf(aa) * rr, (v - cy) * 1.6f - sinf(aa) * rr), 0.0022f) * 0.9f)); }
    break; }
  }
  return o;
}
typedef struct { float lx, ly, rays, bloom, exp; unsigned sh, hi; float sat; } Grade;
static const Grade G[12] = {
  {0.58f,0.30f,0.35f,0.6f,1.1f,0x020A1A,0xE0FCFF,1.05f}, {0.46f,0.05f,0.40f,0.55f,1.1f,0x04021A,0xE0E8FF,1.0f}, {0.50f,0.28f,0.30f,0.6f,1.05f,0x02041A,0xE8F4FF,1.0f},
  {0.50f,0.30f,0.15f,0.6f,1.05f,0x0C0200,0xFFE0B0,1.05f}, {0.50f,0.28f,0.25f,0.55f,1.1f,0x001410,0xD8FFF8,1.0f}, {0.50f,0.28f,0.35f,0.6f,1.05f,0x08021A,0xFFE0FF,1.05f},
  {0.50f,0.27f,0.40f,0.55f,1.1f,0x02041A,0xFFF0D8,1.0f}, {0.50f,0.28f,0.10f,0.5f,1.05f,0x0A0418,0xE8FFF0,1.05f}, {0.50f,0.25f,0.25f,0.6f,1.1f,0x001418,0xD8FFF4,1.05f},
  {0.42f,0.33f,0.35f,0.6f,1.1f,0x0C0802,0xFFF0C8,1.05f}, {0.50f,0.28f,0.30f,0.55f,1.1f,0x001018,0xE0FCFF,1.0f}, {0.50f,0.28f,0.35f,0.6f,1.05f,0x0A0218,0xFFE8FF,1.05f} };
static float aces(float x) { return clampf((x * (2.51f * x + 0.03f)) / (x * (2.43f * x + 0.59f) + 0.14f), 0, 1); }
static void blur(float *b, int w, int h, int r) {       // separabler Gauß (3 Kanäle)
  if (r < 1) return; float *t = malloc(sizeof(float) * w * h * 3); float sg = r / 2.f; float k[129]; float ks = 0; for (int i = -r; i <= r; i++) { k[i + r] = expf(-i * i / (2 * sg * sg)); ks += k[i + r]; }
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) for (int c = 0; c < 3; c++) { float s = 0; for (int i = -r; i <= r; i++) { int xx = x + i; xx = xx < 0 ? 0 : xx >= w ? w - 1 : xx; s += b[(y * w + xx) * 3 + c] * k[i + r]; } t[(y * w + x) * 3 + c] = s / ks; }
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) for (int c = 0; c < 3; c++) { float s = 0; for (int i = -r; i <= r; i++) { int yy = y + i; yy = yy < 0 ? 0 : yy >= h ? h - 1 : yy; s += t[(yy * w + x) * 3 + c] * k[i + r]; } b[(y * w + x) * 3 + c] = s / ks; }
  free(t);
}
static c3 sampleq(const float *b, int w, int h, float x, float y) {   // bilinear, Koordinaten in Pixeln der kleinen Ebene
  x = clampf(x, 0, w - 1.001f); y = clampf(y, 0, h - 1.001f); int x0 = (int)x, y0 = (int)y; float fx = x - x0, fy = y - y0; const float *p = b + (y0 * w + x0) * 3;
  c3 a = C(p[0], p[1], p[2]), bb = C(p[3], p[4], p[5]), c = C(p[w * 3], p[w * 3 + 1], p[w * 3 + 2]), d = C(p[w * 3 + 3], p[w * 3 + 4], p[w * 3 + 5]);
  return mixc(mixc(a, bb, fx), mixc(c, d, fx), fy);
}
static unsigned char q8(float x, float g) { x = powf(clampf(x + g, 0, 1), 1 / 2.2f); return (unsigned char)(clampf(x, 0, 1) * 255 + 0.5f); }
// Aufruf: motion <W> <H> <ss> <Bilder> [Szene]  → motion-<name>-<i>.ppm (i = Bildnummer der nahtlosen Schleife)
int main(int argc, char **argv) {
  const char *names[12] = { "shockwave", "thunderstorm", "hyperspace", "molten", "sentience", "collision", "eclipse", "glitch", "bioluminescence", "midas", "scanner", "gravity" };
  W = argc > 1 ? atoi(argv[1]) : 1600; H = argc > 2 ? atoi(argv[2]) : 900; int SS = argc > 3 ? atoi(argv[3]) : 2; int NF = argc > 4 ? atoi(argv[4]) : 1; int only = argc > 5 ? atoi(argv[5]) : -1;
  float *hdr = malloc(sizeof(float) * W * H * 3); const int QW = W / 4, QH = H / 4; float *br = malloc(sizeof(float) * QW * QH * 3), *b1 = malloc(sizeof(float) * QW * QH * 3), *b2 = malloc(sizeof(float) * QW * QH * 3), *b3 = malloc(sizeof(float) * QW * QH * 3), *ry = malloc(sizeof(float) * QW * QH * 3);
  unsigned char *img = malloc(W * H * 3); float sc = W / 1600.f;
  for (int k = 0; k < 12; k++) for (int fi = 0; fi < NF; fi++) {
    static const float STILL[12] = { 0.18f, 0.25f, 0.5f, 0.0f, 0.04f, 0.47f, 0.0f, 0.3f, 0.0f, 0.12f, 0.3f, 0.0f };
    if (only >= 0 && only != k) continue; const Grade *g = &G[k]; PH = NF == 1 ? STILL[k] : (float)fi / NF;
    #pragma omp parallel for schedule(dynamic, 8)
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      c3 s = C(0, 0, 0);
      for (int sy = 0; sy < SS; sy++) for (int sx = 0; sx < SS; sx++) { float u = (x + (sx + 0.5f) / SS) / W, v = (y + (sy + 0.5f) / SS) / W; s = add(s, motion(k, u, v)); }
      s = mul(s, 1.f / (SS * SS)); float *p = hdr + (y * W + x) * 3; p[0] = s.r; p[1] = s.g; p[2] = s.b;
    }
    for (int y = 0; y < QH; y++) for (int x = 0; x < QW; x++) { c3 s = C(0, 0, 0); for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) { float *p = hdr + ((y * 4 + j) * W + x * 4 + i) * 3; s = add(s, C(p[0], p[1], p[2])); } s = mul(s, 1 / 16.f);
      float L = lumf(s); float kk = sstep(0.35f, 1.4f, L); float *q = br + (y * QW + x) * 3; q[0] = s.r * kk; q[1] = s.g * kk; q[2] = s.b * kk; }
    memcpy(b1, br, sizeof(float) * QW * QH * 3); memcpy(b2, br, sizeof(float) * QW * QH * 3); memcpy(b3, br, sizeof(float) * QW * QH * 3);
    blur(b1, QW, QH, (int)fmaxf(1, 3 * sc)); blur(b2, QW, QH, (int)fmaxf(2, 9 * sc)); blur(b3, QW, QH, (int)fmaxf(4, 24 * sc));
    float LX = g->lx * QW, LY = g->ly / ((float)H / W) * QH; int RS = W >= 1200 ? 64 : 32;
    for (int y = 0; y < QH; y++) for (int x = 0; x < QW; x++) { c3 s = C(0, 0, 0); float dx = (LX - x) / RS, dy = (LY - y) / RS, w = 1, px = x, py = y;
      for (int i = 0; i < RS; i++) { s = add(s, mul(sampleq(b1, QW, QH, px, py), w)); px += dx; py += dy; w *= RS == 64 ? 0.965f : 0.93f; }
      float *q = ry + (y * QW + x) * 3; q[0] = s.r / RS; q[1] = s.g / RS; q[2] = s.b / RS; }
    c3 sh = hex(g->sh), hi = hex(g->hi);
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      float u = (float)x / W, v = (float)y / W; float cxo = u - 0.5f, cyo = (v - 0.28125f);
      c3 c = C(hdr[(y * W + x) * 3], hdr[(y * W + x) * 3 + 1], hdr[(y * W + x) * 3 + 2]);
      float qx = x / 4.f - 0.5f, qy = y / 4.f - 0.5f;
      c3 bl = add(add(mul(sampleq(b1, QW, QH, qx, qy), 0.5f), mul(sampleq(b2, QW, QH, qx, qy), 0.35f)), mul(sampleq(b3, QW, QH, qx, qy), 0.3f));
      c = add(c, mul(bl, g->bloom)); c = add(c, mul(sampleq(ry, QW, QH, qx, qy), g->rays * 2.2f));
      c = mul(c, g->exp * (1 - 0.42f * sstep(0.3f, 0.95f, hypotf(cxo, cyo * 1.6f))));
      c = C(aces(c.r), aces(c.g), aces(c.b));
      float L = lumf(c); c = add(c, add(mul(sh, powf(1 - L, 3) * 0.10f), mul(hi, L * L * 0.06f))); c = mixc(C(L, L, L), c, g->sat);
      float gr = (h21(x * 0.37f + k + fi * 0.13f, y * 0.71f) - 0.5f) * 0.014f;
      unsigned char *p = img + (y * W + x) * 3; p[0] = q8(c.r, gr); p[1] = q8(c.g, gr); p[2] = q8(c.b, gr);
    }
    char fn[96]; snprintf(fn, sizeof fn, "mo/motion-%s-%02d.ppm", names[k], fi); FILE *f = fopen(fn, "wb"); fprintf(f, "P6 %d %d 255\n", W, H); fwrite(img, 1, W * H * 3, f); fclose(f);
  }
  return 0;
}
