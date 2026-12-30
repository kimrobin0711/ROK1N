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
const int W = 1600, H = 900;
// u ∈ [0,1], v ∈ [0, 0.5625] (oben = 0)
static c3 scene(int k, float u, float v) {
  float A = (float)H / W; c3 o = C(0, 0, 0);
  switch (k) {
  case 0: { // RØK1N Signature: fließende Licht-Bänder in Cyan/Eisblau, violetter Haarstrich, Tiefennebel
    o = add(mul(hex(0x020814), 1.0f), mul(hex(0x06213A), glow(hypotf(u - 0.62f, v - 0.30f), 0.55f) * 0.9f));
    for (int i = 0; i < 7; i++) {
      float depth = i / 6.f; float y0 = 0.30f + 0.07f * sinf(u * (2.2f + i * 0.35f) + i * 1.7f) + 0.05f * (fbm(u * 1.6f + i * 3.1f, i * 0.7f, 4) - 0.5f) + (i - 3) * 0.018f;
      float w = 0.004f + 0.022f * (1 - depth) * (1 - depth); float d = v - y0;
      float core = glow(d, w * 0.25f) * 1.6f, halo = glow(d, w * 2.2f) * 0.35f;
      c3 col = i == 5 ? hex(0x8A5CFF) : mixc(hex(0x00E5FF), hex(0xBFF4FF), depth);
      float fade = sstep(-0.05f, 0.25f, u) * (1 - sstep(0.85f, 1.05f, u) * 0.6f) * (0.35f + 0.65f * (1 - depth * 0.6f));
      o = add(o, mul(col, (core + halo) * fade * (i == 5 ? 0.7f : 1)));
    }
    o = add(o, mul(hex(0xBFF4FF), stars(u + 0.1f * v, v, 0.06f, 70) * 0.8f));
    break; }
  case 1: { // Founder Gold: Seidenbahnen aus Gold mit Spitzlicht, feiner Cyan-Haarstrich, viel Schwarz
    o = mul(hex(0x070503), 1); o = add(o, mul(hex(0x3A2508), glow(hypotf(u - 0.6f, v - 0.32f), 0.45f) * 0.6f));
    for (int i = 0; i < 9; i++) {
      float depth = i / 8.f; float y0 = 0.36f - 0.012f * i + 0.10f * sinf(u * 2.0f + i * 0.45f + 0.6f) + 0.035f * sinf(u * 5.1f + i * 0.9f);
      float w = 0.010f + 0.028f * (1 - depth); float d = v - y0;
      float body = glow(d, w); float sheen = powf(0.5f + 0.5f * sinf(u * 9.f + i * 1.3f + d * 60.f), 6.f);
      float fade = sstep(-0.1f, 0.35f, u) * (0.4f + 0.6f * (1 - depth));
      c3 col = mixc(hex(0x8A5A14), hex(0xE9C98B), sheen);
      o = add(o, mul(col, body * fade * (0.35f + 0.9f * sheen)));
      o = add(o, mul(hex(0xFFF0D0), glow(d, w * 0.08f) * fade * 0.5f * sheen));
    }
    { float cy = 0.47f + 0.025f * sinf(u * 4.5f + 0.6f); o = add(o, mul(hex(0x00E5FF), (glow(v - cy, 0.0013f) + glow(v - cy, 0.006f) * 0.12f) * sstep(0.35f, 0.6f, u) * (1 - sstep(0.8f, 0.97f, u)))); }
    o = add(o, mul(hex(0xFFE0A0), stars(u, v, 0.04f, 90) * 0.9f * glow(v - 0.32f, 0.12f)));
    break; }
  case 2: { // Midnight OLED: fast schwarz, Bokeh blauer Punkte, Hauch Horizont
    o = mul(hex(0x0A1A4A), glow(v - A, 0.16f) * 0.25f);
    for (int i = 0; i < 26; i++) {
      float px = h11(i * 3.1f), py = h11(i * 7.7f + 1) * A, r = 0.006f + 0.03f * h11(i * 1.9f + 4) * h11(i + 9.2f); float d = hypotf(u - px, v - py);
      float disc = (1 - sstep(r * 0.85f, r, d)) * (0.35f + 0.65f * sstep(0, r, d)); float br = 0.05f + 0.25f * h11(i * 5.3f);
      o = add(o, mul(h11(i * 2.2f) > 0.5f ? hex(0x1E5BFF) : hex(0x00A8FF), disc * br));
    }
    { float d = hypotf(u - 0.71f, v - 0.21f); o = add(o, mul(hex(0x6FB4FF), glow(d, 0.004f) * 2.5f + glow(d, 0.03f) * 0.15f));
      o = add(o, mul(hex(0x4F8CFF), (glow(v - 0.21f, 0.0012f) * glow(u - 0.71f, 0.09f) + glow(u - 0.71f, 0.0012f) * glow(v - 0.21f, 0.05f)) * 0.6f)); }
    break; }
  case 3: { // Arctic Glass: große Eisprismen mit Volumen, Licht bricht hindurch, Frostpartikel mit Tiefenschärfe
    o = mixc(hex(0x05223A), hex(0x00040A), sstep(0, A, v));
    o = add(o, mul(hex(0x3A9FC8), glow((u - 0.30f) - v * 0.5f, 0.16f) * (1 - sstep(0, A, v)) * 0.35f));
    const float S[6][6] = { {0.30f,0.30f,0.26f,0.10f,1.05f,0.55f}, {0.78f,0.22f,0.20f,0.08f,-0.55f,0.35f}, {0.56f,0.35f,0.30f,0.12f,0.30f,1.0f},
                            {0.12f,0.14f,0.12f,0.05f,0.75f,0.2f}, {0.90f,0.44f,0.18f,0.07f,1.35f,0.8f}, {0.44f,0.12f,0.10f,0.04f,-0.25f,0.25f} };
    for (int i = 0; i < 6; i++) { float t, sd2; float d = shard(u, v, S[i][0], S[i][1], S[i][2], S[i][3], S[i][4], &t, &sd2); float dep = S[i][5];
      float blur = 0.0012f + (1 - dep) * 0.008f; float in = 1 - sstep(-blur, blur, d);
      float tt = clampf(0.5f + 0.5f * t, 0, 1); float facet = sd2 > 0 ? 1.0f : 0.45f; float depthIn = clampf(-d / (S[i][3] * 0.6f), 0, 1);
      c3 glass = mul(mixc(hex(0x0A3A55), hex(0xCFF4FF), powf(tt, 1.3f) * facet), (0.25f + 0.55f * depthIn) * (0.45f + 0.55f * dep));
      glass = add(glass, mul(hex(0x7FE6FF), powf(1 - depthIn, 4) * 0.5f * facet));            // Fresnel innen am Rand
      o = mixc(o, add(mul(o, 0.4f), glass), in * 0.9f);
      o = add(o, mul(hex(0xE8FBFF), glow(d, blur * 0.8f) * (0.25f + 0.6f * dep) * (0.3f + 0.7f * tt)));
      o = add(o, mul(hex(0xFFFFFF), glow(sd2, 0.0012f + blur) * in * 0.35f * dep * tt));
      o = add(o, mul(hex(0x2EE6D6), glow(d, 0.08f) * 0.08f * dep));
    }
    for (int i = 0; i < 70; i++) { float px = h11(i * 4.1f), py = h11(i * 2.7f + 3) * A, dep = h11(i * 9.3f); float r = 0.0008f + (1 - dep) * (1 - dep) * 0.014f;
      float d = hypotf(u - px, v - py); o = add(o, mul(hex(0xDDF6FF), (1 - sstep(r * 0.55f, r, d)) * (0.12f + 0.5f * dep) * (r > 0.004f ? 0.22f : 1.f))); }
    break; }
  case 4: { // Aurora Borealis: Polarlicht-Vorhänge über Bergsilhouette
    o = mixc(hex(0x01040B), hex(0x061A2A), v / A);
    o = add(o, mul(hex(0xCFE8FF), stars(u, v, 0.05f, 110) * 0.9f * (1 - v / A)));
    for (int L = 0; L < 3; L++) {
      float y0 = 0.30f - L * 0.05f + 0.06f * (fbm(u * 1.4f + L * 4.1f, L, 4) - 0.5f) + 0.03f * sinf(u * 5 + L);
      float above = y0 - v; if (above < -0.02f) continue;
      float hgt = 0.16f + 0.08f * fbm(u * 2 + L, 3.3f, 3);
      float curtain = sstep(-0.02f, 0.01f, above) * expf(-fmaxf(above, 0) / hgt * 2.2f);
      float rays = 0.45f + 0.55f * fbm(u * 55.f + L * 13, above * 1.5f + L, 3); rays *= rays;
      c3 col = mixc(hex(0x00FF9C), mixc(hex(0x00D4C8), hex(0x8A5CFF), sstep(0.06f, 0.22f, above)), sstep(0.0f, 0.10f, above));
      o = add(o, mul(col, curtain * rays * (1.3f - L * 0.3f)));
    }
    float mtn = 0.47f + 0.025f * fbm(u * 6, 1, 4) + 0.03f * sinf(u * 3.1f); if (v > mtn) o = mul(o, 0.04f);
    break; }
  case 5: { // Obsidian: massive dunkle Kristallformation, rotes Glühen aus der Tiefe, Bernstein-Kanten, Glut
    o = mul(hex(0x040203), 1); o = add(o, mul(hex(0x4A0306), glow(hypotf(u - 0.62f, v - 0.52f), 0.34f) * 1.1f));
    o = add(o, mul(hex(0x2A0204), fbm(u * 2.5f, v * 2.5f, 4) * glow(v - 0.45f, 0.18f) * 0.6f));
    const float S[9][5] = { {0.62f,0.36f,0.24f,0.11f,1.66f}, {0.74f,0.40f,0.19f,0.09f,1.30f}, {0.50f,0.42f,0.17f,0.08f,2.05f}, {0.84f,0.46f,0.14f,0.07f,1.10f},
                            {0.40f,0.47f,0.12f,0.06f,2.35f}, {0.92f,0.50f,0.10f,0.05f,0.95f}, {0.67f,0.47f,0.13f,0.07f,1.75f}, {0.30f,0.52f,0.08f,0.04f,2.6f}, {0.56f,0.50f,0.10f,0.06f,1.45f} };
    for (int i = 0; i < 9; i++) { float t, sd2; float d = shard(u, v, S[i][0], S[i][1], S[i][2], S[i][3], S[i][4], &t, &sd2);
      float in = 1 - sstep(-0.0012f, 0.0012f, d); float tt = clampf(0.5f + 0.5f * t, 0, 1); float lit = sd2 > 0 ? 1.0f : 0.4f;
      float spec = powf(clampf(1 - fabsf(sd2) / (S[i][3] * 0.5f), 0, 1), 8) * lit;
      c3 stone = add(mul(mixc(hex(0x07060A), hex(0x3A343F), powf(1 - tt, 1.8f) * lit), 1.0f), mul(hex(0xC8B8D0), spec * (1 - tt) * 0.25f));
      stone = add(stone, mul(hex(0xB0101A), powf(tt, 5) * 1.1f));
      o = mixc(o, stone, in);
      o = add(o, mul(hex(0xFF9A3C), glow(d, 0.0014f) * (sd2 > 0 ? 0.7f : 0.15f) * (0.25f + 0.75f * (1 - tt))));
      o = add(o, mul(hex(0xFF2A1A), glow(d, 0.02f) * powf(tt, 3) * 0.25f));
    }
    for (int i = 0; i < 80; i++) { float px = 0.25f + 0.7f * h11(i * 4.1f), py = A * (0.15f + 0.8f * h11(i * 2.7f + 3)), dep = h11(i * 9.3f); float r = 0.0007f + (1 - dep) * 0.007f;
      float d = hypotf(u - px, v - py); o = add(o, mul(hex(0xFF7A2A), (1 - sstep(r * 0.5f, r, d)) * (0.2f + 0.8f * dep) * (r > 0.003f ? 0.18f : 1.f))); }
    break; }
  case 6: { // Cyber Tokyo: Neonnacht im Regen – unscharfe Lichter (Bokeh), wenige scharfe Neonröhren, Spiegelungen, Nebel
    float hz = 0.36f; o = mixc(hex(0x06031A), hex(0x160828), sstep(0, hz, v));
    c3 nc[3] = { hex(0xFF2E88), hex(0x00A8FF), hex(0xB040FF) }; c3 sig = C(0, 0, 0);
    for (int i = 0; i < 46; i++) { float px = h11(i * 3.7f), py = hz * (0.15f + 0.85f * h11(i * 1.9f + 2)), dep = h11(i * 5.1f); float r = 0.006f + (1 - dep) * 0.035f;
      float d = hypotf(u - px, v - py); float disc = (1 - sstep(r * 0.82f, r, d)) * (0.55f + 0.45f * sstep(0, r, d)); sig = add(sig, mul(nc[i % 3], disc * (0.06f + 0.22f * dep))); }
    { float tube[4][5] = { {0.28f,0.18f,0.08f,0,0}, {0.64f,0.24f,0.06f,1,1}, {0.47f,0.13f,0.05f,2,0}, {0.83f,0.17f,0.04f,0,1} };
      for (int i = 0; i < 4; i++) { float d = tube[i][4] == 0 ? hypotf(fmaxf(fabsf(u - tube[i][0]) - tube[i][2], 0), v - tube[i][1]) : hypotf(u - tube[i][0], fmaxf(fabsf(v - tube[i][1]) - tube[i][2] * 0.8f, 0));
        sig = add(sig, mul(nc[(int)tube[i][3]], glow(d, 0.0018f) * 2.2f + glow(d, 0.02f) * 0.35f)); } }
    if (v < hz) { o = add(o, sig); o = add(o, mul(hex(0x5A2A8A), glow(v - hz, 0.05f) * 0.15f)); }
    else { float dy = v - hz; float wob = (fbm(u * 30, dy * 8, 3) - 0.5f) * 0.02f; float mv = hz - dy * 0.9f; c3 r = C(0, 0, 0);
      for (int i = 0; i < 46; i++) { float px = h11(i * 3.7f), py = hz * (0.15f + 0.85f * h11(i * 1.9f + 2)); float d = fabsf(u + wob - px); r = add(r, mul(nc[i % 3], glow(d, 0.004f + dy * 0.03f) * glow(mv - py, 0.08f) * 0.25f)); }
      o = add(mul(hex(0x030209), 1), mul(r, (0.7f + 0.3f * fbm(u * 120, dy * 260, 2)) * expf(-dy * 5))); }
    o = add(o, mul(hex(0x3A2A6A), fbm(u * 2, v * 4, 4) * glow(v - hz, 0.10f) * 0.12f));
    { float ru = u * 260 + v * 70; float rc = floorf(ru); float rh = h11(rc); float ry = fract(v * 7 + rh * 7); float rain = glow(fract(ru) - 0.5f, 0.04f) * (rh > 0.86f ? 1 : 0) * sstep(0.0f, 0.15f, ry) * (1 - sstep(0.25f, 0.5f, ry)); o = add(o, mul(hex(0xAFC4FF), rain * 0.1f)); }
    break; }
  case 7: { // Solaris: Sonne am Horizont, Kupfer- und Goldbänder, Spiegelung im Wasser
    float hz = 0.36f, sx = 0.66f; float dy = v - hz;
    c3 sky = mixc(hex(0x2A0A30), mixc(hex(0xC2185B), mixc(hex(0xFF6A1F), hex(0xFFC86A), sstep(0.12f, 0.34f, v)), sstep(0.02f, 0.22f, v)), sstep(0, hz, v));
    if (v < hz) { o = sky; float d = hypotf(u - sx, (v - hz + 0.02f)); o = add(o, add(mul(hex(0xFFE2A0), (1 - sstep(0.045f, 0.05f, d)) * 2.2f), mul(hex(0xFF8A30), glow(d, 0.2f) * 0.9f)));
      o = add(o, mul(hex(0xFFB347), glow(fract(v * 9 + 0.3f * fbm(u * 2, v * 4, 3)) - 0.5f, 0.06f) * 0.08f)); }
    else { float rip = fbm(u * 3, dy * 60, 4); float col = glow(u - sx - 0.02f * (rip - 0.5f), 0.04f + dy * 0.6f);
      o = add(mul(hex(0x1A0612), 1), mul(hex(0xFF9A3C), col * (0.6f + 0.8f * glow(fract(dy * 80 + rip * 2) - 0.5f, 0.2f)) * expf(-dy * 6))); o = add(o, mul(sky, 0.12f)); }
    break; }
  case 8: { // Deep Ocean: Lichtstrahlen aus der Oberfläche, organische Kaustiken, Strömung, Schwebeteilchen mit Tiefenschärfe
    o = mixc(hex(0x024C64), hex(0x00040E), sstep(0, A * 0.95f, v));
    float wx = u * 3 + 0.7f * fbm(u * 2, v * 2, 4), wy = v * 3 + 0.7f * fbm(u * 2 + 4, v * 2, 4); float n = fbm(wx * 2.5f, wy * 2.5f, 5);
    float caus = glow(fract(n * 6) - 0.5f, 0.05f) * powf(1 - sstep(0.0f, 0.26f, v), 1.5f); o = add(o, mul(hex(0x7FFFF0), caus * 0.08f * fbm(u * 4, v * 4, 3)));
    { float lx = 0.42f, ly = -0.25f; float a = atan2f(v - ly, u - lx); float ray = powf(fbm(a * 14 + 3, 1.7f, 3), 3.f) * 3.f; o = add(o, mul(hex(0x3FD0E0), ray * (1 - sstep(0.0f, 0.5f, v)) * 0.35f)); }
    for (int i = 0; i < 3; i++) { float fy = 0.31f + i * 0.06f + 0.05f * sinf(u * 2.6f + i) + 0.05f * (fbm(u * 2.2f, i, 3) - 0.5f); o = add(o, mul(i == 1 ? hex(0x00C8C8) : hex(0x0A6E9C), glow(v - fy, 0.018f + 0.012f * i) * 0.28f * fbm(u * 5 + i, v * 5, 3))); }
    for (int i = 0; i < 90; i++) { float px = h11(i * 4.1f), py = h11(i * 2.7f + 3) * A, dep = h11(i * 9.3f); float r = 0.0006f + (1 - dep) * (1 - dep) * 0.01f;
      float d = hypotf(u - px, v - py); o = add(o, mul(hex(0xBFFFF8), (1 - sstep(r * 0.5f, r, d)) * (0.1f + 0.5f * dep) * (r > 0.004f ? 0.25f : 1.f))); }
    break; }
  case 9: { // Nebula: domänenverzerrte Gaswolken, Staubbänder, Sterne
    float qx = fbm(u * 2.5f, v * 2.5f, 5), qy = fbm(u * 2.5f + 5.2f, v * 2.5f + 1.3f, 5);
    float n = fbm(u * 2.5f + 3 * qx, v * 2.5f + 3 * qy, 6); float dust = fbm(u * 6 + 2 * qy, v * 6, 5);
    c3 col = mixc(hex(0x2F3BFF), mixc(hex(0x5A1E9C), hex(0xD42E88), sstep(0.45f, 0.75f, qx)), sstep(0.3f, 0.6f, qy));
    float dens = powf(sstep(0.35f, 0.85f, n), 1.6f) * (1 - 0.7f * sstep(0.55f, 0.75f, dust));
    o = add(mul(hex(0x03020A), 1), mul(col, dens * 1.4f)); o = add(o, mul(hex(0xFFD8F0), powf(dens, 4) * 1.2f));
    o = add(o, mul(hex(0xFFFFFF), stars(u, v, 0.05f, 130) * 1.2f)); o = add(o, mul(hex(0xDCD0FF), stars(u + 0.3f, v, 0.02f, 35) * 2.0f));
    break; }
  case 10: { // Emerald: dunkle Smaragd-Draperie mit goldener Filigranlinie
    float x = u * 4, y = v * 4; float fold = sinf(x * 3.0f + 2.2f * sinf(y * 1.7f + x * 0.4f) + 0.8f * fbm(x, y, 3) * 3);
    float sh = 0.5f + 0.5f * fold; o = mixc(hex(0x011A10), hex(0x0B7A4E), powf(sh, 2.2f)); o = add(o, mul(hex(0x4FE0A0), powf(sh, 18) * 0.35f));
    float fil = fabsf(sinf(u * 7 + 3 * sinf(v * 9 + u * 2)) * 0.5f + 0.5f - 0.5f); float fil2 = fabsf(v - 0.28f - 0.06f * sinf(u * 6.3f + 1) - 0.03f * sinf(u * 17));
    o = add(o, mul(hex(0xD4AF37), (glow(fil2, 0.0018f) * 1.6f + glow(fil2, 0.01f) * 0.25f) * sstep(0.05f, 0.3f, u) * (1 - sstep(0.85f, 1.0f, u))));
    o = add(o, mul(hex(0xD4AF37), glow(fil, 0.004f) * 0.12f * glow(hypotf(u - 0.7f, v - 0.2f), 0.25f)));
    o = mul(o, 0.6f + 0.4f * (1 - sstep(0.3f, 1.0f, hypotf(u - 0.5f, (v - 0.28f) * 1.4f))));
    break; }
  case 11: { // Liquid Chrome: zwei fließende Chrombänder mit scharfen Umgebungsreflexen
    o = mixc(hex(0x0A0E16), hex(0x020306), sstep(0, A, v));
    for (int i = 0; i < 2; i++) {
      float c0 = (i == 0 ? 0.26f : 0.38f) + 0.07f * sinf(u * 3.0f + 0.5f + i * 2.1f) + 0.03f * sinf(u * 7.3f + i) + 0.02f * (fbm(u * 2, i * 3.f, 3) - 0.5f);
      float hw = i == 0 ? 0.075f : 0.04f; float f = (v - c0) / hw; if (fabsf(f) >= 1) continue;
      float n = f; float nz = sqrtf(1 - n * n);
      float env = 0.5f + 0.5f * sinf(n * 5.2f + u * 1.4f + 0.6f * fbm(u * 3, i, 2));
      c3 ch = mixc(hex(0x070A12), mixc(hex(0x6A86C0), hex(0xF5F8FF), sstep(0.55f, 0.92f, env)), sstep(0.15f, 0.6f, env));
      ch = add(ch, mul(hex(0xFFFFFF), powf(fmaxf(0, 1 - fabsf(n + 0.35f) * 3.2f), 6) * 1.4f));
      float aa = 1 - sstep(0.94f, 1.0f, fabsf(f));
      o = mixc(o, mul(ch, 0.35f + 0.65f * nz), aa * (i == 0 ? 1 : 0.85f));
    }
    { float c0 = 0.26f + 0.07f * sinf(u * 3.0f + 0.5f); float refl = glow(v - (A - (A - c0) * 0.25f), 0.04f) * 0.08f; o = add(o, mul(hex(0x8FB3FF), refl)); }
    break; }
  case 12: { // Crimson Reactor: glühender Kern in dichtem rotem Rauch, eine kontrollierte Druckwelle, Funken
    float cx = 0.5f, cy = 0.28f; float dx = u - cx, dy = v - cy; float r = hypotf(dx, dy);
    float qx = fbm(u * 2.5f + 1, v * 2.5f, 4), qy = fbm(u * 2.5f + 7, v * 2.5f + 2, 4); float n = fbm(u * 3 + 2.2f * qx, v * 3 + 2.2f * qy, 5);
    float smoke = powf(sstep(0.3f, 0.85f, n), 1.3f) * expf(-r * 2.4f);
    o = add(mul(hex(0x080102), 1), mul(mixc(hex(0x5A0206), hex(0xC0141E), sstep(0.5f, 0.9f, n)), smoke * 1.4f));
    o = add(o, mul(hex(0xFF7A1F), glow(r - 0.15f - 0.05f * (qx - 0.5f), 0.018f) * 0.35f * powf(sstep(0.45f, 0.8f, n), 1.5f)));
    o = add(o, mul(hex(0xFFE6C0), glow(r, 0.016f) * 3.2f)); o = add(o, mul(hex(0xFF3A1A), glow(r, 0.06f) * 1.1f)); o = add(o, mul(hex(0x5A0204), glow(r, 0.32f) * 0.45f));
    for (int i = 0; i < 70; i++) { float a = h11(i * 3.3f) * 6.283f, rr = 0.06f + 0.36f * h11(i * 7.1f); float px = cx + cosf(a) * rr, py = cy + sinf(a) * rr * 0.75f; float d = hypotf(u - px, v - py);
      o = add(o, mul(hex(0xFFB060), glow(d, 0.0011f) * (0.3f + h11(i)) * expf(-rr * 2.5f) * 1.4f)); }
    break; }
  case 13: { // Thermal Pulse: Wärmeschlieren steigen aus einer glühenden Quelle auf und kühlen nach oben ab
    float t0 = 1 - v / A; float sx = 0.55f + 0.06f * sinf(v * 7 + 1);
    float wx = u + 0.10f * (fbm(u * 2.5f, v * 2.2f, 4) - 0.5f) * (0.3f + t0);
    float plume = fbm(wx * 4.5f, v * 1.4f, 5); float spread = 0.06f + 0.30f * t0 * t0;
    float T = clampf(glow(wx - sx, spread) * (0.35f + 0.9f * plume) * (1.1f - 0.75f * t0) + 0.25f * glow(hypotf(u - sx, v - A), 0.08f), 0, 1);
    c3 st[6] = { hex(0x020818), hex(0x12347E), hex(0x0A8C9C), hex(0x3DDC84), hex(0xFFC83D), hex(0xFF3B4F) }; float p = T * 5; int i = (int)p; if (i > 4) i = 4;
    o = add(mul(hex(0x010309), 1), mul(mixc(st[i], st[i + 1], p - i), 0.08f + 1.7f * T * T));
    break; }
  case 14: { // Gaming Immersion: Langzeitbelichtete Lichtspuren, die in die Tiefe rasen
    float vx = 0.78f, vy = 0.25f; o = mixc(hex(0x020510), hex(0x060A18), v / A); o = add(o, mul(hex(0x1A3A7A), glow(hypotf(u - vx, (v - vy) * 2), 0.12f) * 0.7f));
    c3 tc[5] = { hex(0x00E5FF), hex(0xFF2E88), hex(0xFFB347), hex(0x00E5FF), hex(0x6A8CFF) };
    for (int i = 0; i < 5; i++) { float k0 = (i - 2) * 0.06f; float x = (vx - u); if (x < 0) continue;
      float yc = vy + k0 * x * 2.4f + 0.03f * sinf(u * 6 + i) * x + 0.18f * x * x * (i % 2 ? 1 : -0.4f);
      float w = 0.0012f + 0.012f * x * x; float d = v - yc;
      float streak = 0.5f + 0.5f * sinf(u * 30 - i * 2) * 0.3f;
      o = add(o, mul(tc[i], (glow(d, w) * 1.6f + glow(d, w * 4) * 0.25f) * sstep(0.0f, 0.08f, x) * streak));
    }
    o = add(o, mul(hex(0x0A1A3A), fbm(u * 3, v * 3, 4) * 0.35f));
    break; }
  case 15: { // Cinema Sync: dunkler Raum, Leinwand mit Bild, farbiger Lichtsaum an der Wand
    float bar = 0.065f; if (v < bar || v > A - bar) { o = C(0.0015f, 0.0015f, 0.002f); break; }
    float sx0 = 0.24f, sx1 = 0.76f, sy0 = 0.15f, sy1 = 0.40f; int in = u > sx0 && u < sx1 && v > sy0 && v < sy1;
    float sxu = (u - sx0) / (sx1 - sx0), syv = (v - sy0) / (sy1 - sy0);
    c3 sky = mixc(hex(0xFF9A4A), hex(0x3A5FBF), clampf(syv * 1.4f, 0, 1)); float dune = 0.62f + 0.08f * sinf(sxu * 5) + 0.05f * fbm(sxu * 4, 1, 3);
    c3 pic = syv > dune ? mixc(hex(0x6A3A1A), hex(0x2A140A), (syv - dune) * 3) : add(sky, mul(hex(0xFFE0B0), glow(hypotf(sxu - 0.68f, syv - 0.55f), 0.08f) * 1.5f));
    float dxs = fmaxf(fmaxf(sx0 - u, u - sx1), 0), dys = fmaxf(fmaxf(sy0 - v, v - sy1), 0); float dd = hypotf(dxs, dys);
    c3 edgec = mixc(hex(0xFF9A4A), hex(0x3A5FBF), clampf((v - sy0) / (sy1 - sy0), 0, 1));
    o = in ? mul(pic, 0.85f) : add(mul(hex(0x040406), 1), mul(edgec, glow(dd, 0.07f) * 0.55f + glow(dd, 0.015f) * 0.25f));
    if (!in && dd < 0.004f) o = mul(hex(0x0A0A0C), 1);
    if (v > sy1 + 0.04f) { float ry = v - (sy1 + 0.04f); float mu = clampf((u - sx0) / (sx1 - sx0), 0, 1); c3 rc = mixc(hex(0xFF9A4A), hex(0x3A5FBF), 0.6f); o = add(o, mul(rc, glow(fmaxf(fabsf(u - 0.5f) - 0.26f, 0), 0.02f + ry * 0.2f) * expf(-ry * 18) * 0.25f * (0.7f + 0.3f * fbm(u * 60, ry * 300, 2)))); (void)mu; }
    { float beam = glow((u - 0.5f) / (0.015f + (sy0 - v) * 0.9f + 0.001f), 0.8f) * (v < sy0 ? 1.f : 0.f) * sstep(bar, sy0, v); o = add(o, mul(hex(0xBFD0F0), beam * 0.05f * (0.5f + fbm(u * 30, v * 30, 3)))); }
    break; }
  case 16: { // Focus Mode: ruhiges warmes Licht, eine weiche Linie
    o = mixc(hex(0x1A1612), hex(0x0C0B0A), sstep(0, A, v)); o = add(o, mul(hex(0xFFE9D0), glow(v - 0.30f, 0.06f) * 0.22f * glow(u - 0.5f, 0.5f)));
    o = add(o, mul(hex(0xFFF1E0), glow(v - 0.30f, 0.0012f) * glow(u - 0.5f, 0.28f) * 0.9f)); o = add(o, mul(hex(0x302820), (fbm(u * 300, v * 300, 2) - 0.5f) * 0.05f));
    break; }
  case 17: { // Blackout: tiefes Schwarz, eine winzige Statusleuchte
    o = mul(hex(0x0A0A0C), 0.4f + 0.6f * fbm(u * 200, v * 200, 2)); float d = hypotf(u - 0.86f, v - 0.46f);
    o = add(o, mul(hex(0xFF1E3C), glow(d, 0.0025f) * 2.0f + glow(d, 0.025f) * 0.06f)); break; }
  }
  return o;
}
// ---------- Nachbearbeitung: Bloom, volumetrische Strahlen, filmische Tonkurve, Color Grading, Vignette, chromatische Aberration, Korn ----------
typedef struct { float lx, ly, rays, bloom, exp; unsigned sh, hi; float sat; } Grade;
static const Grade G[18] = {
  {0.62f,0.30f,0.25f,0.50f,1.10f,0x041A2A,0xDFF8FF,1.00f}, {0.60f,0.32f,0.30f,0.60f,1.15f,0x1A0E04,0xFFF0D0,1.00f}, {0.71f,0.21f,0.20f,0.45f,1.00f,0x020616,0xCFE0FF,1.00f},
  {0.25f,0.00f,0.45f,0.50f,1.15f,0x021826,0xEAFAFF,0.95f}, {0.50f,0.20f,0.25f,0.45f,1.05f,0x02101A,0xE8FFF4,1.05f}, {0.64f,0.50f,0.35f,0.50f,1.10f,0x0A0204,0xFFD8B0,1.00f},
  {0.50f,0.20f,0.20f,0.60f,1.05f,0x0A0418,0xFFD8F4,1.05f}, {0.66f,0.34f,0.55f,0.55f,1.00f,0x1A0614,0xFFF0D0,1.05f}, {0.42f,-0.05f,0.50f,0.40f,1.10f,0x001018,0xD8FFF8,1.00f},
  {0.70f,0.20f,0.20f,0.50f,1.05f,0x06021A,0xFFE0FF,1.05f}, {0.60f,0.25f,0.20f,0.45f,1.10f,0x010E08,0xFFF2C8,1.00f}, {0.40f,0.20f,0.15f,0.45f,1.05f,0x04060C,0xF4F8FF,0.90f},
  {0.50f,0.28f,0.45f,0.60f,1.05f,0x0C0102,0xFFD8B8,1.05f}, {0.52f,0.55f,0.35f,0.50f,1.05f,0x020414,0xFFF0D8,1.00f}, {0.78f,0.25f,0.35f,0.55f,1.10f,0x020414,0xE0F4FF,1.05f},
  {0.50f,0.28f,0.30f,0.45f,1.00f,0x040406,0xFFF0E0,1.00f}, {0.50f,0.30f,0.25f,0.35f,1.00f,0x0C0A08,0xFFF4E8,0.95f}, {0.86f,0.46f,0.10f,0.40f,1.00f,0x050506,0xFFE0E0,1.00f} };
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
int main(int argc, char **argv) {
  const char *names[18] = { "rokin", "founder", "midnight", "arctic", "aurora", "obsidian", "tokyo", "solaris", "ocean", "nebula", "emerald", "chrome", "crimson", "thermal", "gaming", "cinema", "focus", "blackout" };
  float *hdr = malloc(sizeof(float) * W * H * 3); const int QW = W / 4, QH = H / 4; float *br = malloc(sizeof(float) * QW * QH * 3), *b1 = malloc(sizeof(float) * QW * QH * 3), *b2 = malloc(sizeof(float) * QW * QH * 3), *b3 = malloc(sizeof(float) * QW * QH * 3), *ry = malloc(sizeof(float) * QW * QH * 3);
  unsigned char *img = malloc(W * H * 3);
  for (int k = 0; k < 18; k++) {
    if (argc > 1 && atoi(argv[1]) != k) continue; const Grade *g = &G[k];
    #pragma omp parallel for schedule(dynamic, 8)
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      c3 s = C(0, 0, 0);
      for (int sy = 0; sy < 2; sy++) for (int sx = 0; sx < 2; sx++) { float u = (x + 0.25f + 0.5f * sx) / W, v = (y + 0.25f + 0.5f * sy) / W; s = add(s, scene(k, u, v)); }
      s = mul(s, 0.25f); float *p = hdr + (y * W + x) * 3; p[0] = s.r; p[1] = s.g; p[2] = s.b;
    }
    // helle Anteile auf Viertelgröße
    for (int y = 0; y < QH; y++) for (int x = 0; x < QW; x++) { c3 s = C(0, 0, 0); for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) { float *p = hdr + ((y * 4 + j) * W + x * 4 + i) * 3; s = add(s, C(p[0], p[1], p[2])); } s = mul(s, 1 / 16.f);
      float L = lumf(s); float kk = sstep(0.35f, 1.4f, L); float *q = br + (y * QW + x) * 3; q[0] = s.r * kk; q[1] = s.g * kk; q[2] = s.b * kk; }
    memcpy(b1, br, sizeof(float) * QW * QH * 3); memcpy(b2, br, sizeof(float) * QW * QH * 3); memcpy(b3, br, sizeof(float) * QW * QH * 3);
    blur(b1, QW, QH, 3); blur(b2, QW, QH, 9); blur(b3, QW, QH, 24);
    // volumetrische Strahlen: radialer Weichzeichner zur Lichtquelle
    float LX = g->lx * QW, LY = g->ly / ((float)H / W) * QH;
    for (int y = 0; y < QH; y++) for (int x = 0; x < QW; x++) { c3 s = C(0, 0, 0); float dx = (LX - x) / 64.f, dy = (LY - y) / 64.f, w = 1, px = x, py = y;
      for (int i = 0; i < 64; i++) { s = add(s, mul(sampleq(b1, QW, QH, px, py), w)); px += dx; py += dy; w *= 0.965f; }
      float *q = ry + (y * QW + x) * 3; q[0] = s.r / 64; q[1] = s.g / 64; q[2] = s.b / 64; }
    c3 sh = hex(g->sh), hi = hex(g->hi);
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      float u = (float)x / W, v = (float)y / W; float cxo = u - 0.5f, cyo = (v - 0.28125f); float rr = hypotf(cxo, cyo);
      // chromatische Aberration zum Rand hin (subtil)
      float ca = rr * rr * 2.2f; int xr = (int)clampf(x + cxo * ca * W * 0.004f * 4, 0, W - 1), xb = (int)clampf(x - cxo * ca * W * 0.004f * 4, 0, W - 1);
      c3 c = C(hdr[(y * W + xr) * 3], hdr[(y * W + x) * 3 + 1], hdr[(y * W + xb) * 3 + 2]);
      float qx = x / 4.f - 0.5f, qy = y / 4.f - 0.5f;
      c3 bl = add(add(mul(sampleq(b1, QW, QH, qx, qy), 0.5f), mul(sampleq(b2, QW, QH, qx, qy), 0.35f)), mul(sampleq(b3, QW, QH, qx, qy), 0.3f));
      c = add(c, mul(bl, g->bloom)); c = add(c, mul(sampleq(ry, QW, QH, qx, qy), g->rays * 2.2f));
      c = mul(c, g->exp * (1 - 0.42f * sstep(0.3f, 0.95f, hypotf(cxo, cyo * 1.6f))));
      c = C(aces(c.r), aces(c.g), aces(c.b));
      float L = lumf(c); c = add(c, add(mul(sh, powf(1 - L, 3) * 0.10f), mul(hi, L * L * 0.06f)));           // Split-Toning
      c = mixc(C(L, L, L), c, g->sat);
      float gr = (h21(x * 0.37f + k, y * 0.71f) - 0.5f) * 0.018f;
      unsigned char *p = img + (y * W + x) * 3; p[0] = q8(c.r, gr); p[1] = q8(c.g, gr); p[2] = q8(c.b, gr);
    }
    char fn[64]; snprintf(fn, sizeof fn, "sig-%s.ppm", names[k]); FILE *f = fopen(fn, "wb"); fprintf(f, "P6 %d %d 255\n", W, H); fwrite(img, 1, W * H * 3, f); fclose(f);
    fprintf(stderr, "%s\n", fn);
  }
  return 0;
}
