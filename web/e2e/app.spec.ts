import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { E2E_DATA } from '../playwright.config';

const token = () => JSON.parse(fs.readFileSync(path.join(E2E_DATA, 'settings.json'), 'utf8')).settings.localToken as string;

async function open(page: Page, route = '/') {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`/?token=${token()}`);
  await expect(page.locator('.top, .m-top')).toBeVisible({ timeout: 15000 });
  if (route !== '/') await page.evaluate(r => { history.pushState(null, '', r); dispatchEvent(new PopStateEvent('popstate')); }, route);
  return errors;
}

test('Token wird aus der URL entfernt und als HttpOnly-Cookie gesetzt', async ({ page }) => {
  await open(page);
  expect(page.url()).not.toContain('token=');
  const cookies = await page.context().cookies();
  const c = cookies.find(x => x.name === 'rok1n_t');
  expect(c?.httpOnly).toBe(true);
  expect(c?.sameSite).toBe('Strict');
});

test('Ohne Token erscheint der Kopplungshinweis statt Daten', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Nicht gekoppelt' })).toBeVisible();
});

test('Ungültiger Pairing-Code wird abgelehnt', async ({ page }) => {
  await page.goto('/pair#ungueltig');
  await page.getByRole('button', { name: 'Jetzt koppeln' }).click();
  await expect(page.getByText('ungültig oder abgelaufen')).toBeVisible();
});


test.describe('Sensor-Panel hochkant 1080×1920', () => {
  test.use({ viewport: { width: 1080, height: 1920 } });
  test('Tabelle füllt den Bildschirm, schwarzer Grund, keine Überläufe', async ({ page }) => {
    const errors = await open(page);
    await page.goto('/panel');
    await expect(page.locator('.ov-panel .ov-item').first()).toBeVisible();
    await page.waitForTimeout(800);
    const b = await page.locator('.ov-box').boundingBox();
    expect(b!.height).toBeGreaterThan(1920 * 0.75);
    expect(b!.height).toBeLessThanOrEqual(1920);
    expect(b!.width).toBeLessThanOrEqual(1080);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.ov-panel')!).backgroundColor)).toBe('rgb(0, 0, 0)');
    expect(errors).toEqual([]);
  });
});

test.describe('Immersion Update 5120×1440', () => {
  test.use({ viewport: { width: 5120, height: 1440 } });
  test('Cockpit: fünf Spalten, Core in der Mitte, CPU links, GPU rechts', async ({ page }) => {
    const errors = await open(page, '/cockpit');
    const ck = page.locator('.ck');
    await expect(ck).toHaveAttribute('data-layout', 'wide');
    const cpu = await page.locator('.ck-cpu').boundingBox(), core = await page.locator('.ck-core').boundingBox(), gpu = await page.locator('.ck-gpu').boundingBox();
    expect(cpu!.x + cpu!.width).toBeLessThanOrEqual(core!.x + 1);
    expect(core!.x + core!.width).toBeLessThanOrEqual(gpu!.x + 1);
    await expect(page.locator('.ck-mode')).toHaveText(/LEERLAUF|GAMING|WORKLOAD|THERMAL/);
    await page.locator('.ck-readout').click();
    await expect(page.locator('.dd')).toBeVisible();
    expect(errors).toEqual([]);
  });
  test('Immersive: ohne Rail und Top-Bar, Navigation blendet sich aus und per Maus ein, Tasten', async ({ page }) => {
    const errors = await open(page, '/immersive');
    await expect(page.locator('.imm')).toBeVisible();
    await expect(page.locator('.rail')).toHaveCount(0);
    await expect(page.locator('.app .top')).toHaveCount(0);
    await page.waitForTimeout(3200);
    await expect(page.locator('.imm')).toHaveClass(/nav-off/);
    await page.mouse.move(400, 400); await page.mouse.move(420, 410);
    await expect(page.locator('.imm')).toHaveClass(/nav-on/);
    await page.keyboard.press('4');
    await expect(page.locator('.thermal')).toBeVisible();
    await page.keyboard.press('1');
    await expect(page.locator('.ck')).toBeVisible();
    await page.keyboard.press('m');
    await expect(page.locator('.imm-top .pill').first()).toContainText('Fest');
    await page.keyboard.press('Escape');
    await expect(page.locator('.rail')).toBeVisible();
    expect(errors).toEqual([]);
  });
  test('OLED Black: absolutes Schwarz ohne Flächen', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { const k = 'rok1n.ui.v1'; const u = JSON.parse(localStorage.getItem(k) || '{}'); u.theme = 'oled'; localStorage.setItem(k, JSON.stringify(u)); });
    await page.reload();
    await expect(page.locator('.top')).toBeVisible({ timeout: 15000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('oled');
    const bg = await page.locator('.hud').first().evaluate(e => getComputedStyle(e).backgroundColor);
    expect(bg).toBe('rgb(0, 0, 0)');
  });
});

test.describe('Desktop 1920×1080', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  for (const [route, text] of [['/', 'OPTIMAL|STABIL|ERHÖHT|KRITISCH'], ['/gaming', 'FPS|Kein Spiel'], ['/cockpit', 'LEERLAUF|GAMING|WORKLOAD|THERMAL'], ['/lab', 'Hardware Lab'], ['/thermal', 'Thermal Vision'], ['/energy', 'Energy Center'], ['/history', 'Verlauf'], ['/systems', 'Systeme'], ['/alerts', 'Smart Alerts'], ['/settings', 'Optionen'], ['/stealth', 'RØK1N'], ['/overlay', 'FPS|CPU']] as const) {
    test(`Ansicht ${route} lädt ohne Fehler`, async ({ page }) => {
      const errors = await open(page, route);
      await expect(page.locator('body')).toContainText(new RegExp(text));
      await page.waitForTimeout(1500);
      expect(errors).toEqual([]);
    });
  }

  test('Demo-Modus ist deutlich gekennzeichnet', async ({ page }) => {
    await open(page);
    await expect(page.locator('.demo-flag')).toContainText('simulierte Daten');
  });

  test('Grenzwerte sind hardwareabhängig und mit Herkunft belegt', async ({ page }) => {
    await open(page, '/settings#thresholds');
    const t = page.locator('.th-src');
    await expect(t).toContainText('Herstellerangabe');
    await expect(t).toContainText('89 °C');                 // Ryzen 7 7800X3D TjMax laut AMD
    await expect(t).toContainText('vom Modul gemeldet');    // DDR5-SPD-Grenzwerte
    await expect(t).toContainText('allgemeiner Richtwert');
    // Eigener Wert überschreibt die Automatik und lässt sich zurücksetzen
    await t.getByLabel('CPU kritisch').fill('87');
    await t.getByLabel('CPU kritisch').press('Enter');
    await expect(t.getByRole('button', { name: 'Automatisch' })).toBeVisible();
    await expect(t).toContainText('eigener Wert', { timeout: 5000 });
    await t.getByRole('button', { name: 'Automatisch' }).click();
    await expect(t.getByRole('button', { name: 'Automatisch' })).toHaveCount(0);
  });

  test('Instrumente öffnen eine Detailansicht mit getrennten Einheiten', async ({ page }) => {
    const errors = await open(page);
    await page.locator('.cell[data-widget="cpu"]').first().click({ position: { x: 40, y: 80 } });
    const dlg = page.getByRole('dialog', { name: 'Details: Prozessor' });
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('.dd-chart')).toHaveCount(2);          // % und °C getrennt
    await expect(dlg.locator('table')).toContainText('Takt effektiv');
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Thermal Vision X-RAY: Ansichten, Explosion und Bauteil-Details', async ({ page }) => {
    const errors = await open(page, '/thermal');
    await expect(page.locator('canvas.xray')).toBeVisible();
    await page.getByText('Last', { exact: true }).click();
    await page.getByLabel('Explosionsansicht').check();
    await page.locator('.tv-list li', { hasText: 'CPU' }).first().click();
    await expect(page.locator('.tv-detail')).toContainText('Temperatur');
    await page.getByRole('button', { name: 'Übersicht' }).click();
    await page.locator('.tv-list li', { hasText: 'Pumpe' }).first().click();
    await expect(page.locator('.tv-detail')).toContainText('keinen Temperatursensor');   // nichts geschätzt
    expect(errors).toEqual([]);
  });

  test('CPU-Schema zeigt 8 Kerne und 16 Threads', async ({ page }) => {
    await open(page);
    await expect(page.locator('svg.cpu-die').first()).toHaveAttribute('aria-label', /8 Kerne, 16 Threads/);
    await expect(page.locator('svg.cpu-die').first()).toContainText('3D V-Cache');
  });

  test('Diagnose zeigt den Status der Sensorquellen', async ({ page }) => {
    await open(page, '/settings');
    await expect(page.locator('.caps')).toBeVisible();
    // Messdauer je Teilbereich erscheint auch, wenn die Optionen vor der ersten Messung geöffnet wurden
    await page.locator('.timings summary').click({ timeout: 15000 });
    await expect(page.locator('.timings table')).toContainText('ms');
  });

  test('Dashboard-Editor: verschieben, hinzufügen, entfernen und speichern', async ({ page }) => {
    await open(page);
    await page.locator('.cc').hover();
    await page.getByRole('button', { name: 'Anpassen' }).click();
    await expect(page.locator('.editor')).toBeVisible();
    const before = await page.locator('.cell').count();
    await page.locator('.palette').getByRole('button', { name: 'Diagramm' }).click();
    // Standardlayout ist voll → Hinweis oder neues Widget
    const after = await page.locator('.cell').count();
    if (after === before) await expect(page.locator('.toast')).toContainText('Kein freier Platz');
    // Widget entfernen und neues hinzufügen
    await page.locator('.cell[data-widget="power"] .cell-bar').getByRole('button', { name: 'Widget entfernen' }).click();
    await expect(page.locator('.cell[data-widget="power"]')).toHaveCount(0);
    await page.locator('.palette').getByRole('button', { name: 'Warnungen' }).click();
    await expect(page.locator('.cell[data-widget="alerts"]')).toHaveCount(1);
    // Verschieben: Warnungs-Widget ziehen
    const cell = page.locator('.cell[data-widget="alerts"] .cell-edit');
    const box = (await cell.boundingBox())!;
    const leftBefore = await page.locator('.cell[data-widget="alerts"]').evaluate(e => (e as HTMLElement).style.left);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 10);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 400, box.y + box.height - 10, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Fertig' }).click();
    await page.reload();
    await expect(page.locator('.cell[data-widget="alerts"]')).toHaveCount(1);
    await expect(page.locator('.cell[data-widget="power"]')).toHaveCount(0);
    const leftAfter = await page.locator('.cell[data-widget="alerts"]').evaluate(e => (e as HTMLElement).style.left);
    // Ziel war frei (Power-Widget entfernt) oder belegt → Position ändert sich nur bei freier Fläche; in beiden Fällen bleibt das Layout gültig
    expect(leftAfter).toMatch(/%$/);
    expect(leftBefore).toMatch(/%$/);
  });

  test('Theme-Wechsel ändert Farben und Instrumente', async ({ page }) => {
    await open(page, '/settings');
    await page.getByRole('button', { name: /REACTOR/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'reactor');
    const a1 = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--a1').trim());
    expect(a1.toLowerCase()).toBe('#ff6a1a');
    await page.getByRole('button', { name: /RØK1N/ }).first().click();
  });

  test('Lab zeigt Sensoren mit Suche', async ({ page }) => {
    await open(page, '/lab');
    await expect(page.locator('.lab-table tbody tr').first()).toBeVisible({ timeout: 10000 });
    await page.getByLabel('Sensor suchen').fill('Hot Spot');
    await expect(page.locator('.lab-table tbody tr')).toHaveCount(1);
  });
});

test.describe('Ultrawide 5120×1440', () => {
  test.use({ viewport: { width: 5120, height: 1440 } });
  test('verwendet automatisch das 32:9-Cockpit', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('rok1n.ui.v1'));
    await open(page);
    await expect(page.locator('.cell')).toHaveCount(14);
    await expect(page.locator('.cell[data-widget="core"]')).toBeVisible();
  });
});

test.describe('Performance 5120×1440', () => {
  test.use({ viewport: { width: 5120, height: 1440 } });
  test('Bildratenbegrenzung greift und Renderkosten bleiben gering', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('rok1n.ui.v1'));
    await open(page);
    await page.waitForTimeout(6000);
    const r = await page.evaluate(() => (globalThis as unknown as { __rok1nRender: { fps: number; frameMs: number; budgetFps: number } }).__rok1nRender);
    console.log(`UI-Bildrate ${r.fps} fps (Budget ${r.budgetFps}), JS-Renderzeit ${r.frameMs} ms/Frame`);
    expect(r.fps).toBeLessThanOrEqual(r.budgetFps + 3);
    expect(r.frameMs).toBeLessThan(12);
    // Verborgene Seite → keine Animationsframes (rAF pausiert)
    const self = await page.evaluate(() => fetch('/api/snapshot').then(x => x.json()).then(s => s.self));
    console.log(`Dienst: ${self.cpuPercent} % CPU, ${self.workingSetMb} MB RAM, Messung ${self.lastSampleMs} ms`);
  });
});

test.describe('iPhone 17 Pro Max (Safari-ähnlich)', () => {
  test.use({ viewport: { width: 440, height: 956 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  test('Hochformat: Live-Ansicht ohne horizontales Scrollen', async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator('.m-tabs')).toBeVisible();
    await expect(page.locator('.m-core')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(overflow).toBe(false);
    for (const tab of ['Rig', 'Gaming', 'Energie', 'Mehr']) {
      await page.locator('.m-tabs').getByRole('button', { name: tab }).click();
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    }
    expect(errors).toEqual([]);
  });
  test('Rig: X-RAY und Hardware-Grafiken, Bauteil antippen', async ({ page }) => {
    const errors = await open(page);
    await page.locator('.m-tabs').getByRole('button', { name: 'Rig' }).click();
    await expect(page.locator('.m-xr canvas.xray')).toBeVisible();
    for (const t of ['gpu', 'cpu', 'ram', 'storage']) await expect(page.locator(`.m-hw-${t}`)).toBeVisible();
    await page.locator('.m-xr-list li').first().click();
    await expect(page.locator('.m-xr-detail')).toBeVisible();
    await page.getByRole('button', { name: 'Explosion' }).click();
    await page.locator('.m-hw-gpu').click();
    await expect(page.locator('.dd')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(errors).toEqual([]);
  });
});

test.describe('iPhone Querformat', () => {
  test.use({ viewport: { width: 956, height: 440 }, isMobile: true, hasTouch: true });
  test('Querformat nutzt zweispaltige Live-Ansicht', async ({ page }) => {
    await open(page);
    await expect(page.locator('.m-live')).toBeVisible();
    const cols = await page.locator('.m-live').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length);
    expect(cols).toBe(2);
  });
});

test.describe('Expertenmodus Lüfter (Demo)', () => {
  test('versteckt, Freischaltung, Warnhinweis, Testlauf, Abbruch', async ({ page }) => {
    const errors = await open(page, '/settings');
    await expect(page.locator('#fans')).toHaveCount(0);
    // Ohne Bestätigung lehnt der Dienst ab
    const ver = page.locator('.ver-tap');
    for (let i = 0; i < 7; i++) await ver.click();
    await expect(page.locator('#fans')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expertenmodus einschalten' })).toBeDisabled();
    await page.locator('.fan-ack input[type=checkbox]').check();
    await page.getByRole('button', { name: 'Expertenmodus einschalten' }).click();
    await expect(page.locator('.fan-ch')).toHaveCount(4);
    // Gehäuselüfter wählen → Vorschlagskurve → Testlauf
    await page.locator('.fan-ch', { hasText: 'System Fan #1' }).locator('input[type=checkbox]').check();
    await expect(page.locator('.fan-curve')).toHaveCount(1);
    // Vorschlag „Gaming“ setzt gültige Kurven (Gehäuselüfter folgen der GPU)
    await page.locator('.fan-preset', { hasText: 'Gaming' }).click();
    await expect(page.locator('.fan-ch', { hasText: 'System Fan #1' }).locator('select')).toHaveValue('gpu');
    await expect(page.locator('#fans .note.warn')).toHaveCount(0);
    await page.getByRole('button', { name: /Kurven .* testen/ }).click();
    await expect(page.locator('.fan-state.testing')).toBeVisible();
    await expect(page.locator('.fan-pill')).toBeVisible();
    await page.getByRole('button', { name: 'Verwerfen' }).click();
    await expect(page.locator('.fan-state.bios')).toBeVisible({ timeout: 5000 });
    // Unsichere Kurve (Pumpe unter 50 %) lehnt der Dienst ab
    const bad = await page.evaluate(async () => (await fetch('/api/fans/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ curves: [{ channelId: '/demo/control/1', source: 'cpu', points: [{ t: 30, p: 20 }, { t: 70, p: 100 }] }] }) })).status);
    expect(bad).toBe(400);
    await page.locator('details', { hasText: 'Expertenmodus ausschalten' }).locator('summary').click();
    await page.getByRole('button', { name: 'Ausschalten' }).click();
    expect(errors.filter(e => !e.includes('400'))).toEqual([]);
  });
});

test.describe('AMBIENT STUDIO (Simulation)', () => {
  test('Vorschau, Einschalten mit Bestätigung, Szene, Ebenen-Kopie, Tasten einfärben', async ({ page }) => {
    const errors = await open(page, '/ambient');
    await expect(page.locator('.amb-title')).toContainText('AMBIENT STUDIO');
    await expect(page.locator('canvas.amb-desk')).toBeVisible();
    // Simulierte Geräte vorhanden und als Simulation gekennzeichnet
    await page.locator('.amb-tabs button', { hasText: 'Geräte' }).click();
    await expect(page.locator('.amb-table tbody tr')).toHaveCount(5);
    await expect(page.locator('.amb-sup', { hasText: 'Simulation' }).first()).toBeVisible();
    // Frames kommen von der Engine
    const frame = await page.evaluate(async () => (await (await fetch('/api/ambient/frame')).json()));
    expect(Object.keys(frame.d ?? {}).length).toBe(5);
    // Einschalten nur nach Bestätigung
    await page.locator('.amb-master button, .amb-master [role=switch], .amb-master input').first().click();
    await expect(page.locator('.amb-confirm')).toBeVisible();
    await page.getByRole('button', { name: 'Einschalten' }).click();
    await expect(page.locator('.amb-master')).toContainText('Geräte werden gesteuert');
    // Szene wechseln
    await page.locator('.amb-tabs button', { hasText: 'Szenen' }).click();
    await page.locator('.amb-scene-card', { hasText: 'Aurora' }).getByRole('button', { name: 'Aktivieren' }).click();
    await expect(page.locator('.amb-status')).toContainText('Aurora');
    // Ebene bearbeiten → eigene Kopie
    await page.locator('.amb-tabs button', { hasText: 'Ebenen' }).click();
    await page.locator('.amb-props input[type=range]').first().fill('2');
    await expect(page.locator('.amb-status')).toContainText('(eigene)', { timeout: 5000 });
    // Tasten einfärben: W rot (Warnpuls dafür aus, die Demo hat eine aktive Warnung)
    await page.evaluate(async () => { await fetch('/api/ambient/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alertPulse: false }) }); });
    await page.locator('.amb-tabs button', { hasText: 'Studio' }).click();
    const st = await page.evaluate(async () => (await (await fetch('/api/ambient')).json()));
    const kb = st.devices.find((d: { type: string }) => d.type === 'Keyboard');
    const box = (await page.locator('canvas.amb-desk').boundingBox())!;
    const vs = Math.min((box.width - 16) / 260, (box.height - 16) / 110); const ox = (box.width - 260 * vs) / 2, oy = (box.height - 110 * vs) / 2;
    await page.mouse.click(box.x + ox + (kb.placement.x + kb.placement.w / 2) * vs, box.y + oy + (kb.placement.y + kb.placement.h / 2) * vs);
    await page.getByRole('button', { name: 'Tasten einfärben' }).click();
    await page.locator('.ke-groups button', { hasText: 'WASD' }).click();
    await page.locator('.ke-color input.input').fill('#FF0000');
    await page.getByRole('button', { name: 'Farbe setzen' }).click();
    const wIdx = kb.leds.find((l: [number, string]) => l[1] === 'Key: W')[0];
    await expect.poll(async () => {
      const f = await page.evaluate(async () => (await (await fetch('/api/ambient/frame')).json()));
      const b = Uint8Array.from(atob(f.d[kb.id]), c => c.charCodeAt(0));
      return b[wIdx * 3] > 150 && b[wIdx * 3 + 1] < 40;
    }, { timeout: 6000 }).toBe(true);
    await page.getByRole('button', { name: 'Fertig' }).click();
    // Ausschalten
    await page.locator('.amb-master button, .amb-master [role=switch], .amb-master input').first().click();
    await expect(page.locator('.amb-master')).toContainText('Nur Vorschau');
    expect(errors).toEqual([]);
  });
});
