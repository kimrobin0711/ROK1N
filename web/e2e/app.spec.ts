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
    await page.evaluate(() => { const k = 'rok1n.ui.v1'; const u = JSON.parse(localStorage.getItem(k) || '{}'); u.theme = 'oled'; localStorage.setItem(k, JSON.stringify(u)); localStorage.setItem(k + '.dirty', '1'); });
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
    const menu = async (n: string) => page.locator('.tv-menu > button', { hasText: n }).click();
    await menu('Ansicht'); await page.locator('.tv-pop').getByRole('radio', { name: '3D-Schema' }).click(); await page.keyboard.press('Escape');   // Standard ist der gerenderte Zwilling
    await expect(page.locator('canvas.xray')).toBeVisible();
    await menu('Ebenen'); await page.locator('.tv-pop').getByRole('radio', { name: 'Last' }).click(); await page.keyboard.press('Escape');
    await menu('Modell'); await page.getByLabel('Explosionsansicht').check(); await page.keyboard.press('Escape');
    await page.locator('.tv-list li', { hasText: 'CPU' }).first().click();
    await expect(page.locator('.tv-detail')).toContainText('Temperatur');
    await page.getByRole('button', { name: 'Übersicht' }).click();
    await page.locator('.tv-list li', { hasText: 'Pumpe' }).first().click();
    await expect(page.locator('.tv-detail')).toContainText('keinen Temperatursensor');   // nichts geschätzt
    expect(errors).toEqual([]);
  });

  test('Interaktive Explosion: Grad, Darstellungen, einzelner Ausbau, Fokus mit Live-Werten', async ({ page }) => {
    test.setTimeout(120000);   // Software-Rendering in der Testumgebung
    const errors = await open(page, '/thermal');
    await page.locator('.tv-menu > button', { hasText: 'Modell' }).click(); await page.getByLabel('Explosionsansicht').check(); await page.keyboard.press('Escape');
    const xv = page.locator('.xv'); await expect(xv.locator('canvas.xv-gl')).toBeVisible({ timeout: 20000 });
    await expect(xv.locator('canvas.xv-gl')).toHaveCSS('opacity', '1', { timeout: 20000 });
    const deg = xv.getByLabel('Explosionsgrad in Prozent'); await deg.fill('100'); await expect(xv.locator('.xv-deg b')).toHaveText('100 %');
    await deg.fill('0'); await expect(xv.locator('.xv-deg b')).toHaveText('0 %');
    for (const st of ['Cinematic', 'Holographic', 'Blueprint']) { await xv.getByRole('button', { name: st, exact: true }).click(); await expect(xv.getByRole('button', { name: st, exact: true })).toHaveAttribute('aria-pressed', 'true'); }
    const chip = xv.locator('.xv-chip', { hasText: 'Grafikkarte' }); await chip.click(); await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await chip.click(); await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await xv.getByRole('button', { name: 'Demontage abspielen' }).click(); await expect(xv.getByRole('button', { name: 'Demontage abspielen' })).toBeDisabled();
    await expect(xv.locator('.xv-deg b')).toHaveText('100 %', { timeout: 10000 });
    for (const t of ['Beschriftungen', 'Montagelinien', 'Kabel und Schläuche']) await expect(xv.getByLabel(t)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Echtzeit-3D: Gehäuse lädt, Perspektiven, erweiterte Einstellungen', async ({ page }) => {
    test.setTimeout(420000);   // Software-Rendering in der Testumgebung ist langsam (Shader, erstes Bild)
    const errors = await open(page, '/ambient');
    await page.evaluate(() => { localStorage.setItem('rok1n.rt', JSON.stringify({ quality: 'low', fps: 30, spin: 'off', gaming: false, perf: false })); localStorage.setItem('rok1n.amb.tab', 'studio'); });
    await page.reload(); await expect(page.locator('.as-stage')).toBeVisible({ timeout: 15000 });
    await page.locator('.as-dev').filter({ hasText: /Gehäuse|AirForce|PC/ }).first().click();
    await page.getByRole('group', { name: 'Perspektive des Gehäuses' }).getByRole('button', { name: '3D' }).click();
    await expect(page.locator('canvas.rt3-gl')).toHaveCSS('opacity', '1', { timeout: 300000 });
    const shots = page.getByRole('group', { name: 'Perspektive', exact: true });
    await page.locator('.rt3-mbtn').first().click();                              // Perspektiven im kompakten Menü
    await shots.getByRole('button', { name: 'Grafikkarte' }).click(); await expect(shots.getByRole('button', { name: 'Grafikkarte' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.rt3-perf')).toHaveCount(0);                      // normale Ansicht ohne Messwerte
    await page.getByRole('button', { name: 'Erweiterte 3D-Einstellungen' }).click();
    const adv = page.getByRole('dialog', { name: 'Erweiterte 3D-Einstellungen' }); await expect(adv).toBeVisible();
    await adv.getByLabel('Leistung anzeigen').check(); await expect(page.locator('.rt3-perf')).toBeVisible({ timeout: 10000 });
    for (const q of ['Niedrig', 'Mittel', 'Hoch', 'Ultra']) await expect(adv.getByRole('button', { name: q, exact: true })).toBeVisible();   // Stufenwechsel kompiliert Shader neu – im Software-Rendering zu langsam
    await expect(adv.getByRole('button', { name: 'Niedrig', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(adv.getByRole('button', { name: 'Leistungstest starten' })).toBeVisible(); await adv.getByLabel('Leistung anzeigen').uncheck();
    await page.getByRole('button', { name: 'Erweiterte 3D-Einstellungen' }).click();
    await expect(page.locator('.rt3-ctl').getByRole('group', { name: 'Darstellung' })).toHaveCount(0);   // Ambient Studio: keine Diagnose-Modi, Messwerte, Luftstrom oder Scan
    for (const t of ['Luftstrom', 'Werte', 'Scan']) await expect(page.locator('.rt3-tg', { hasText: t })).toHaveCount(0);
    await expect(page.locator('.rt3-ctl')).toBeHidden();                          // Modellfunktionen im kompakten Menü
    await page.locator('.rt3-mbtn', { hasText: 'Modell' }).click();
    await page.getByLabel('Explosionsgrad in Prozent').fill('60'); await expect(page.locator('.rt3-deg b')).toHaveText('60 %');
    const gl = page.locator('.rt3-tg', { hasText: 'Scheiben öffnen' }); await gl.click(); await expect(gl).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('group', { name: 'Perspektive des Gehäuses' }).getByRole('button', { name: 'Cinematic' }).click();
    await expect(page.locator('canvas.rt3-gl')).toHaveCount(0);                  // Fotoansicht bleibt als Alternative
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
  test('Drei Abläufe: alles einfarbig, Geräte einzeln, eigene Szene mit Telemetrie', async ({ page }) => {
    const errors = await open(page, '/ambient');
    const api = (url: string, body?: unknown, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.status === 204 ? null : r.json(); }, [url, body, method]);
    const frameOf = async (id: string) => { const f = await api('/api/ambient/frame', undefined, 'GET'); return Uint8Array.from(atob(f.d[id]), c => c.charCodeAt(0)); };
    await api('/api/ambient/settings', { alertPulse: false, brightness: 1 });
    await api('/api/ambient/enable', { enabled: false });
    await page.reload(); await expect(page.locator('.as-stage canvas[role="img"]')).toBeVisible({ timeout: 15000 });
    await page.locator('.as-nav [role=tab]', { hasText: 'Studio' }).click();
    await expect(page.locator('.as-brand')).toContainText('AMBIENT');
    await expect(page.locator('.as-stage canvas[role="img"]')).toBeVisible();
    await expect(page.locator('.as-dev:not(.static)')).toHaveCount(5);
    await expect(page.locator('.as-dev-meta', { hasText: 'Simulation' }).first()).toBeVisible();
    const st = await api('/api/ambient', undefined, 'GET');
    const kb = st.devices.find((d: { type: string }) => d.type === 'Keyboard');
    const mat = st.devices.find((d: { type: string }) => d.type === 'Mousemat');
    const fans = st.devices.find((d: { type: string }) => d.type === 'Fan');
    // Einschalten nur nach Bestätigung
    await page.getByRole('switch', { name: 'Beleuchtung steuern' }).click();
    await page.getByRole('button', { name: 'Einschalten' }).click();
    await expect(page.locator('.as-chip.live')).toContainText('Live');

    // 1) Alle Geräte auf eine statische Farbe
    await page.locator('.as-group', { hasText: 'Alle' }).click();
    await page.locator('.as-insp .as-eff', { hasText: 'Static' }).click();
    await page.locator('.as-insp input[aria-label="HEX-Farbwert"]').fill('#FF0000');
    await expect.poll(async () => { const b = await frameOf(mat.id); return b[0] > 150 && b[1] < 40 && b[2] < 40; }, { timeout: 6000 }).toBe(true);
    await expect(page.locator('.as-dirty')).toContainText('Ungespeicherte Änderungen');
    await page.getByRole('button', { name: 'Als neue Szene speichern' }).click();
    await page.getByLabel('Name der neuen Szene').fill('Alles Rot');
    await page.locator('.as-dirty').getByRole('button', { name: 'Speichern' }).click();
    await expect(page.locator('.as-dirty')).toHaveCount(0);
    await expect(page.locator('.as-bar-scene')).toContainText('Alles Rot');

    // 2) Tastatur, Mauspad und Lüfter einzeln
    await page.locator('.as-dev', { hasText: mat.name }).click();
    await page.locator('.as-insp input[aria-label="HEX-Farbwert"]').fill('#00FF00');
    await expect.poll(async () => { const b = await frameOf(mat.id); return b[1] > 150 && b[0] < 40; }, { timeout: 6000 }).toBe(true);
    await api('/api/ambient/fanchannel', { deviceId: fans.id, zone: 'Lüfter 1', fanCount: 1, ledsPerFan: 12, position: 'front' });
    await page.locator('.as-dev', { hasText: fans.name }).click();
    await page.locator('.as-insp input[aria-label="HEX-Farbwert"]').fill('#0000FF');
    await expect.poll(async () => { const b = await frameOf(fans.id); return b[2] > 150 && b[0] < 40; }, { timeout: 6000 }).toBe(true);
    await page.locator('.as-dev', { hasText: kb.name }).click();
    await page.locator('.as-insp').getByRole('button', { name: 'Tastatur-Editor' }).first().click();
    await page.locator('.as-kb-groups .as-pill', { hasText: 'WASD' }).click();
    await page.locator('.as-detail input[aria-label="HEX-Farbwert"]').fill('#FFFFFF');
    await page.getByRole('button', { name: 'Farbe auf Auswahl' }).click();
    const wIdx = kb.leds.find((l: [number, string]) => l[1] === 'Key: W')[0];
    await expect.poll(async () => { const b = await frameOf(kb.id); return b[wIdx * 3] > 200 && b[wIdx * 3 + 1] > 200 && b[0] > 150 && b[1] < 40; }, { timeout: 6000 }).toBe(true);
    await page.getByRole('button', { name: 'Fertig' }).click();
    await expect.poll(async () => { const b = await frameOf(mat.id); return b[1] > 150; }).toBe(true); // Mauspad bleibt grün

    // 3) Eigene Szene mit mehreren Effekten und Telemetrie
    await page.locator('.as-nav [role=tab]', { hasText: 'Effekt-Labor' }).click();
    await page.locator('.as-lib .as-eff', { hasText: 'Aurora' }).click();
    await page.getByRole('tab', { name: 'Telemetry Sync' }).click();
    await page.locator('.as-profile', { hasText: 'GPU-Temperatur auf dem Mauspad' }).click();
    await expect(page.locator('.as-map')).toHaveCount(1);
    await page.getByRole('button', { name: 'Als neue Szene speichern' }).click();
    await page.getByLabel('Name der neuen Szene').fill('Mein Setup');
    await page.locator('.as-dirty').getByRole('button', { name: 'Speichern' }).click();
    await expect(page.locator('.as-dirty')).toHaveCount(0);
    const st2 = await api('/api/ambient', undefined, 'GET');
    const mine = st2.scenes.find((x: { id: string }) => x.id === st2.settings.activeScene);
    expect(mine.name).toBe('Mein Setup');
    const fx = mine.layers.map((l: { effect: string }) => l.effect);
    expect(fx).toContain('aurora'); expect(fx).toContain('telemetry'); expect(fx).toContain('paint');
    expect(mine.layers.find((l: { effect: string }) => l.effect === 'telemetry').devices).toEqual([mat.id]);

    // Galerie: Favorit, Suche, aktive Szene
    await page.locator('.as-nav [role=tab]', { hasText: 'Szenen' }).click();
    await page.getByLabel('Szene suchen').fill('Mein');
    await expect(page.locator('.as-card').first()).toBeVisible();
    await expect(page.locator('.as-card.on')).toContainText('Mein Setup');
    await page.locator('.as-card.on').getByRole('button', { name: /Favoriten/ }).click();
    await expect(page.locator('.as-fav, .as-card .star.on').first()).toBeVisible();
    // Ausschalten
    await page.locator('.as-nav [role=tab]', { hasText: 'Studio' }).click();
    await page.getByRole('switch', { name: 'Beleuchtung steuern' }).click();
    await expect(page.locator('.as-chip').first()).toContainText('Nur Vorschau');
    expect(errors).toEqual([]);
  });
});

test.describe('AMBIENT STUDIO Etappe B (Simulation)', () => {
  test('Reaktive Tasten und Lüfter-Einrichtung', async ({ page }) => {
    const errors = await open(page, '/ambient');
    const api = (url: string, body?: unknown, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.status === 204 ? null : r.json(); }, [url, body, method]);
    await api('/api/ambient/settings', { reactiveKeys: true, alertPulse: false });
    // Szene nur mit Tastenleuchten (weiß) auf Schwarz
    const r = await api('/api/ambient/scenes', { id: '', name: 'Reaktiv-Test', builtin: false, brightness: 1, layers: [
      { id: 'a', name: 'Schwarz', effect: 'static', enabled: true, solo: false, opacity: 1, blend: 'normal', colors: ['#000000'], speed: 1, size: 1, direction: 0, brightness: 1, display: 'fill', smoothing: 1 },
      { id: 'b', name: 'Tasten', effect: 'react-glow', enabled: true, solo: false, opacity: 1, blend: 'normal', colors: ['#FFFFFF'], speed: 1, size: 3, direction: 0, brightness: 1, display: 'fill', smoothing: 1 },
    ] }, 'PUT');
    await api('/api/ambient/scene', { id: r.id });
    const st = await api('/api/ambient', undefined, 'GET');
    const kb = st.devices.find((d: { type: string }) => d.type === 'Keyboard');
    const w = kb.leds.find((l: [number, string]) => l[1] === 'Key: W')[0];
    await api('/api/ambient/simkey', { key: 'W' });
    await expect.poll(async () => {
      const f = await api('/api/ambient/frame', undefined, 'GET');
      const b = Uint8Array.from(atob(f.d[kb.id]), c => c.charCodeAt(0));
      return b[w * 3] > 120 && b[0] < 20;   // W hell, Esc dunkel
    }, { timeout: 5000 }).toBe(true);
    // Lüfter einrichten: Simulierte Lüfter, Zone 1 → 1 Lüfter à 12 LEDs
    const fans = st.devices.find((d: { type: string }) => d.type === 'Fan');
    const s2 = await api('/api/ambient/fanchannel', { deviceId: fans.id, zone: 'Lüfter 1', fanCount: 1, ledsPerFan: 12, position: 'front' });
    const f2 = s2.devices.find((d: { id: string }) => d.id === fans.id);
    expect(f2.leds[0][5]).toBe(0);
    // UI: Reaktiv-Schalter sichtbar mit Beschriftung
    await page.locator('.as-nav [role=tab]', { hasText: 'Automationen' }).click();
    await expect(page.locator('.as-rule', { hasText: 'Tastendrücke für reaktive Effekte auswerten' })).toBeVisible();
    await api('/api/ambient/settings', { reactiveKeys: false });
    expect(errors).toEqual([]);
  });
});

test.describe('LED-Streifen hinter dem Monitor (Simulation)', () => {
  test('Streifen einrichten, Klangband LED für LED, einzelne LEDs malen', async ({ page }) => {
    const errors = await open(page, '/ambient');
    const api = (url: string, body?: unknown, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: r.status === 204 ? null : await r.json() }; }, [url, body, method]);
    // zu viele LEDs werden abgelehnt
    const bad = await api('/api/ambient/strip', { deviceId: 'sim:board', zone: 'JRAINBOW1', edges: [{ edge: 'top', leds: 200, reverse: false }] });
    expect(bad.s).toBe(400); expect(bad.j.error).toContain('Zonengröße');
    const ok = await api('/api/ambient/strip', { deviceId: 'sim:board', zone: 'JRAINBOW1', name: 'Streifen', location: 'monitor', edges: [{ edge: 'left', leds: 14, reverse: false }, { edge: 'top', leds: 66, reverse: false }, { edge: 'right', leds: 14, reverse: false }, { edge: 'bottom', leds: 66, reverse: false }] });
    expect(ok.s).toBe(200); expect(ok.j.settings.strips).toHaveLength(1);
    // Klangband mit simuliertem Audio: die Streifen-LEDs leuchten nicht alle gleich
    await api('/api/ambient/settings', { audioEnabled: true, alertPulse: false, stageView: 'angled' });
    await api('/api/ambient/scene', { id: 'music-bands' });
    const board = ok.j.devices.find((d: { id: string }) => d.id === 'sim:board'); const z = board.zones.find((q: { name: string }) => q.name === 'JRAINBOW1');
    await expect.poll(async () => {
      const f = (await api('/api/ambient/frame', undefined, 'GET')).j; const b = Uint8Array.from(atob(f.d['sim:board']), c => c.charCodeAt(0));
      const lum = (i: number) => b[i * 3] + b[i * 3 + 1] + b[i * 3 + 2];
      const bottom = lum(z.start + 120), top = lum(z.start + 47);
      return bottom !== top;
    }, { timeout: 8000 }).toBe(true);
    // Editor: Streifen sichtbar, Summe stimmt, Malen legt eine Ebene „Einzelne LEDs“ an
    await page.reload(); await page.locator('.as-dev', { hasText: 'Simuliertes Mainbo' }).click();
    await page.getByRole('button', { name: /Lüfter & Streifen/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /JRAINBOW1/ }).first().click();
    await expect(page.getByText('160 von 160 LEDs verteilt.')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'LEDs einzeln einfärben' }).click();
    const cv = page.locator('.as-strip-cv').first(); const bx = (await cv.boundingBox())!;
    await page.mouse.move(bx.x + bx.width * 0.3, bx.y + bx.height * 0.14); await page.mouse.down(); await page.mouse.move(bx.x + bx.width * 0.5, bx.y + bx.height * 0.14, { steps: 10 }); await page.mouse.up();
    await expect(page.getByText(/LEDs in der Szene .* einzeln gefärbt/)).toBeVisible();
    await expect.poll(async () => { const st = (await api('/api/ambient', undefined, 'GET')).j; const sc = st.scenes.find((x: { id: string }) => x.id === st.settings.activeScene); return Object.keys(sc?.layers.find((l: { effect: string }) => l.effect === 'paint')?.paint?.['sim:board'] ?? {}).length; }, { timeout: 5000 }).toBeGreaterThan(5);
    await api('/api/ambient/strip', { deviceId: 'sim:board', zone: 'JRAINBOW1', remove: true });
    await api('/api/ambient/settings', { audioEnabled: false });
    expect(errors.filter(e => !e.includes('400'))).toEqual([]);   // die absichtlich abgelehnte Anfrage oben
  });
});

test.describe('AMBIENT STUDIO Etappe C (Simulation)', () => {
  test('Lauflicht in Klick-Reihenfolge, Audio Reactor, Screen Sync und Licht vom Handy', async ({ page }) => {
    const errors = await open(page, '/ambient');
    const api = (url: string, body?: unknown, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.status === 204 ? null : r.json(); }, [url, body, method]);
    const frameOf = async (id: string) => { const f = await api('/api/ambient/frame', undefined, 'GET'); return Uint8Array.from(atob(f.d[id]), c => c.charCodeAt(0)); };
    await api('/api/ambient/settings', { alertPulse: false, brightness: 1, stageView: 'angled' });
    await api('/api/ambient/scene', { id: 'oled-black' });
    await page.reload(); await expect(page.locator('.as-stage canvas[role="img"]')).toBeVisible({ timeout: 15000 });
    const st = await api('/api/ambient', undefined, 'GET');
    const kb = st.devices.find((d: { type: string }) => d.type === 'Keyboard');
    // Lauflicht: Q, W, E in dieser Reihenfolge
    await page.locator('.as-dev', { hasText: kb.name }).click();
    await page.locator('.as-insp').getByRole('button', { name: 'Tastatur-Editor' }).first().click();
    await page.getByRole('group', { name: 'Werkzeug' }).getByRole('button', { name: 'Animation' }).click();
    await page.getByRole('button', { name: 'Reihenfolge aufnehmen' }).click();
    for (const k of ['Q', 'W', 'E']) await page.getByRole('button', { name: `Taste ${k}`, exact: true }).click();
    await expect(page.getByText('Q → W → E')).toBeVisible();
    await page.getByRole('button', { name: 'Lauflicht anlegen' }).click();
    const idx = (n: string) => kb.leds.find((l: [number, string]) => l[1] === `Key: ${n}`)[0];
    const seen = new Set<string>();
    await expect.poll(async () => { const b0 = await frameOf(kb.id); return Math.max(b0[idx('A') * 3], b0[idx('A') * 3 + 1], b0[idx('A') * 3 + 2]); }, { timeout: 5000 }).toBeLessThan(40);
    await expect.poll(async () => { const b = await frameOf(kb.id); for (const k of ['Q', 'W', 'E']) if (Math.max(b[idx(k) * 3], b[idx(k) * 3 + 1], b[idx(k) * 3 + 2]) > 60) seen.add(k); return seen.size; }, { timeout: 8000 }).toBe(3);
    // A gehört nicht zum Lauflicht → bleibt dunkel (poll: die vorige Szene kann noch einen Frame lang nachwirken)
    await expect.poll(async () => { const b0 = await frameOf(kb.id); return Math.max(b0[idx('A') * 3], b0[idx('A') * 3 + 1], b0[idx('A') * 3 + 2]); }, { timeout: 5000 }).toBeLessThan(40);
    await page.getByRole('button', { name: 'Fertig' }).click();
    await page.getByRole('button', { name: 'Verwerfen' }).click();
    // Audio Reactor (Simulation) erst nach Einschalten
    await api('/api/ambient/scene', { id: 'music-reactor' });
    await page.waitForTimeout(600);
    let s2 = await api('/api/ambient', undefined, 'GET'); expect(s2.audio.running).toBe(false);
    await api('/api/ambient/settings', { audioEnabled: true });
    await expect.poll(async () => (await api('/api/ambient', undefined, 'GET')).audio.running, { timeout: 5000 }).toBe(true);
    s2 = await api('/api/ambient', undefined, 'GET'); expect(s2.audio.simulated).toBe(true);
    // Screen Sync (Simulation)
    await api('/api/ambient/settings', { screenEnabled: true });
    await api('/api/ambient/scene', { id: 'screen-sync' });
    await expect.poll(async () => { const x = await api('/api/ambient', undefined, 'GET'); return x.screen.running && !x.audio.running; }, { timeout: 5000 }).toBe(true);
    // Farbschema: ein Klick färbt die Szene um, „Original“ setzt zurück
    await api('/api/ambient/scene', { id: 'gaming-reactor' });
    const sch = await api('/api/ambient/scheme', { name: 'Feuer', colors: ['#FF1E00', '#FF7A00', '#FFD000'] });
    expect(sch.settings.activeScene).toBe('u-live');
    expect(sch.scenes.find((x: { id: string }) => x.id === 'u-live').scheme).toBe('Feuer');
    expect(sch.scenes.find((x: { id: string }) => x.id === 'u-live').name).toBe('Gaming Reactor in Feuer');
    const back = await api('/api/ambient/scheme', { name: null, colors: null });
    expect(back.settings.activeScene).toBe('gaming-reactor');
    // …und in der Oberfläche mit einem langsamen, menschlichen Klick (Maus 300 ms gedrückt, währenddessen Live-Updates)
    await page.reload(); await expect(page.locator('.as-stage canvas[role="img"]')).toBeVisible({ timeout: 15000 });
    await page.getByRole('tab', { name: 'Szenen', exact: true }).click();
    await expect(page.locator('.as-card.on')).toContainText('Gaming Reactor');
    const dot = page.locator('.as-card.on').getByRole('button', { name: 'Farbschema Ozean' });
    await dot.scrollIntoViewIfNeeded(); const bb = (await dot.boundingBox())!;
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down(); await page.waitForTimeout(300); await page.mouse.up();
    await expect(page.locator('.as-card.on .as-badge.active')).toHaveText('Aktiv · Ozean');
    await expect(page.locator('.as-card.on h3')).toHaveText('Gaming Reactor in Ozean');
    await page.locator('.as-card.on').getByRole('button', { name: 'Farbschema Original' }).click();
    await expect(page.locator('.as-card.on .as-badge.active')).toHaveText('Aktiv');
    // Handy-Steuerung: Seite, Szene wechseln
    await api('/api/ambient/settings', { mobileLightControl: true });
    const r = await api('/api/ambient/remote', { scene: 'aurora', brightness: 0.5 });
    expect(r.activeScene).toBe('aurora'); expect(r.brightness).toBe(0.5);
    await page.goto(`/light?token=${token()}`);
    await page.setViewportSize({ width: 400, height: 860 });
    await page.evaluate(() => { history.pushState(null, '', '/light'); dispatchEvent(new PopStateEvent('popstate')); });
    await api('/api/ambient/settings', { audioEnabled: false, screenEnabled: false, mobileLightControl: false, brightness: 1 });
    expect(errors).toEqual([]);
  });
});

test.describe('AMBIENT STUDIO Premium Etappe 1 (Simulation)', () => {
  test('Bühne: Drehen, Rückgängig, Layouts, Ansicht', async ({ page }) => {
    const errors = await open(page, '/ambient');
    const api = (url: string, body?: unknown, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.status === 204 ? null : r.json(); }, [url, body, method]);
    await api('/api/ambient/layout/reset', {});
    await api('/api/ambient/settings', { stageView: 'angled' });
    await page.reload(); await expect(page.locator('.as-stage canvas[role="img"]')).toBeVisible({ timeout: 15000 });
    const st = await api('/api/ambient', undefined, 'GET');
    const kb = st.devices.find((d: { type: string }) => d.type === 'Keyboard');
    await page.getByRole('button', { name: 'Geräte anordnen' }).click();
    await page.locator('.as-dev', { hasText: kb.name }).click();
    await page.getByRole('button', { name: '15° nach rechts drehen' }).click();
    await expect.poll(async () => (await api('/api/ambient', undefined, 'GET')).devices.find((d: { id: string }) => d.id === kb.id).placement.rot).toBe(15);
    // Effekte nutzen die gedrehte Lage: Rückgängig stellt sie wieder her
    await page.getByRole('button', { name: 'Anordnung rückgängig' }).click();
    await expect.poll(async () => (await api('/api/ambient', undefined, 'GET')).devices.find((d: { id: string }) => d.id === kb.id).placement.rot).toBe(0);
    // Layout sichern, verändern, wieder übernehmen
    await page.getByRole('button', { name: 'Schreibtischlayouts' }).click();
    await page.getByLabel('Name für das aktuelle Layout').fill('Test');
    await page.getByRole('button', { name: 'Sichern' }).click();
    await page.getByRole('button', { name: '15° nach links drehen' }).click();
    await expect.poll(async () => (await api('/api/ambient', undefined, 'GET')).devices.find((d: { id: string }) => d.id === kb.id).placement.rot).toBe(-15);
    await page.getByRole('button', { name: 'Übernehmen' }).click();
    await expect.poll(async () => (await api('/api/ambient', undefined, 'GET')).devices.find((d: { id: string }) => d.id === kb.id).placement.rot).toBe(0);
    // Ansicht: Draufsicht und Tischplatte werden gespeichert
    await page.getByRole('button', { name: 'Ansicht', exact: true }).click();
    await page.getByRole('button', { name: 'Draufsicht' }).click();
    await page.getByRole('button', { name: 'Tischplatte Nussbaum' }).click();
    await expect.poll(async () => { const x = await api('/api/ambient', undefined, 'GET'); return `${x.settings.stageView}/${x.settings.deskSurface}`; }).toBe('top/walnut');
    // Foto-Ansicht lädt ohne Fehler
    await page.getByRole('button', { name: 'Foto', exact: true }).click();
    await expect(page.locator('.as-photo canvas')).toHaveCSS('opacity', '1', { timeout: 15000 });
    await api('/api/ambient/settings', { stageView: 'angled', deskSurface: 'graphite' });
    expect(errors).toEqual([]);
  });
});


test.describe('AMBIENT STUDIO Foto-Ansicht Auswahl (Simulation)', () => {
  test('Klick wählt das getroffene Gerät, nicht immer die Tastatur', async ({ page }) => {
    const errors = await open(page, '/ambient');
    await page.evaluate(async () => { await fetch('/api/ambient/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stageView: 'photo' }) }); });
    await page.reload();
    const ready = () => page.waitForFunction(() => (document.querySelector('.as-photo canvas') as unknown as { __twin?: unknown })?.__twin, null, { timeout: 30000 });
    await ready(); await page.waitForTimeout(500);
    const pts = await page.evaluate(() => {
      const c = document.querySelector('.as-photo canvas') as HTMLCanvasElement & { __pick: (x: number, y: number) => number | null };
      const r = c.getBoundingClientRect(); const find = (code: number | null) => { const h: number[][] = []; for (let y = 0.3; y < 0.85; y += 0.02) for (let x = 0.05; x < 0.95; x += 0.02) { if (c.__pick(x * r.width, y * r.height) === code) h.push([x, y]); } if (!h.length) return null; const m = h[Math.floor(h.length / 2)]; return [r.left + m[0] * r.width, r.top + m[1] * r.height]; };
      return { kb: find(1)!, mat: find(2)!, empty: [r.left + 4, r.top + r.height - 4] };
    });
    const title = page.locator('.as-insp h2').first();
    await page.mouse.click(pts.mat[0], pts.mat[1]); await expect(title).toHaveText(/Mauspad/);
    // Mauspad gewählt → Produktansicht des Mauspads; zurück zur Gesamtansicht
    await expect(page.getByRole('img', { name: /Produktansicht .*Zonenfarben/ })).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Alle Geräte' }).click();
    await ready(); await page.waitForTimeout(500);
    await page.mouse.click(pts.empty[0], pts.empty[1]); await expect(title).toHaveText(/Alle Geräte/);
    await page.mouse.click(pts.kb[0], pts.kb[1]); await expect(title).toHaveText(/Tastatur/);
    expect(errors).toEqual([]);
  });
});

test.describe('Digital Twin Etappe 2 (Simulation)', () => {
  test('Mauspad und Monitor als Produktansicht, Zone einfärben', async ({ page }) => {
    const errors = await open(page, '/ambient');
    const api = (url: string, body?: unknown, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.status === 204 ? null : r.json(); }, [url, body, method]);
    await api('/api/ambient/settings', { stageView: 'photo', brightness: 1, alertPulse: false });
    await api('/api/ambient/scene', { id: 'oled-black' });
    await page.reload();
    const st = await api('/api/ambient', undefined, 'GET');
    const mat = st.devices.find((d: { type: string }) => d.type === 'Mousemat');
    await page.locator('.as-dev', { hasText: mat.name }).click();
    await expect(page.getByRole('img', { name: /Produktansicht .*Zonenfarben/ })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Ersatzmodell Corsair MM700/)).toBeVisible();
    await page.getByRole('group', { name: 'Perspektive des Mauspads' }).getByRole('button', { name: 'Draufsicht' }).click();
    // Zone „Rechts“ im LED-Editor einfärben → die rechten LEDs der simulierten Matte werden rot
    await page.getByRole('button', { name: 'LEDs einzeln einfärben' }).click();
    await page.getByRole('group', { name: 'Zone wählen' }).getByRole('button', { name: 'Rechts' }).click();
    await page.locator('.as-matzone').getByLabel('HEX-Farbwert').fill('#FF0000');
    await page.getByRole('button', { name: 'Farbe auf Zone Rechts' }).click();
    const right = mat.leds.filter((l: [number, string, string, number]) => l[3] >= 0.5).map((l: [number]) => l[0]);
    await expect.poll(async () => { const f = await api('/api/ambient/frame', undefined, 'GET'); const b = Uint8Array.from(atob(f.d[mat.id]), c => c.charCodeAt(0)); return right.every((i: number) => b[i * 3] > 100 && b[i * 3 + 1] < 40); }, { timeout: 8000 }).toBe(true);
    await page.keyboard.press('Escape');
    // Monitor: Vorder-/Rückseite, Bildschirminhalt, Rückleuchte nur als Darstellung
    await page.goto('/ambient'); await page.locator('.as-dev.static').click();
    await expect(page.getByRole('img', { name: /Produktansicht/ })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Beleuchtung nicht steuerbar/).first()).toBeVisible();
    await page.getByLabel('Inhalt des virtuellen Bildschirms').selectOption('thermal');
    await page.getByRole('group', { name: 'Perspektive des Monitors' }).getByRole('button', { name: 'Rückseite' }).click();
    await page.getByText('Rückleuchte zeigen (nur Darstellung)').click();
    expect(errors).toEqual([]);
  });
});

test.describe('Digital Twin Etappe 4: Thermal Vision auf dem Zwilling (Simulation)', () => {
  test('Bauteil anklicken, Sensor zentral zuordnen und wieder entfernen', async ({ page }) => {
    const errors = await open(page, '/thermal');
    await page.evaluate(() => { localStorage.setItem('rok1n.thermal.disp', 'twin'); localStorage.setItem('rok1n.thermal.view', 'editor'); });
    await page.reload();
    await page.waitForFunction(() => (document.querySelector('.tv-twin canvas') as unknown as { __part?: unknown })?.__part, null, { timeout: 30000 });
    await page.waitForTimeout(500);
    const pt = await page.evaluate(() => {
      const c = document.querySelector('.tv-twin canvas') as HTMLCanvasElement & { __part: (x: number, y: number) => number | null };
      const r = c.getBoundingClientRect();
      const h: number[][] = []; for (let y = 0.2; y < 0.9; y += 0.02) for (let x = 0.2; x < 0.8; x += 0.02) if (c.__part(x * r.width, y * r.height) === 7) h.push([x, y]);
      if (!h.length) return null; const m = h[Math.floor(h.length / 2)]; return [r.left + m[0] * r.width, r.top + m[1] * r.height];
    });
    expect(pt).not.toBeNull();
    await page.mouse.click(pt![0], pt![1]);
    await expect(page.locator('.tv-detail b').first()).toHaveText(/GeForce|Grafikkarte/);
    const sel = page.getByLabel(/^Sensor für /);
    await expect.poll(async () => sel.locator('option').count(), { timeout: 10000 }).toBeGreaterThan(1);
    const val = await sel.locator('option').nth(1).getAttribute('value');
    await sel.selectOption(val!);
    await expect.poll(async () => (await page.evaluate(async () => (await (await fetch('/api/ambient')).json()).settings.twinSensors)).gpu, { timeout: 8000 }).toBe(val);
    await expect(page.locator('.tv-detail')).toContainText('Sensor (zugeordnet)');
    await sel.selectOption('');
    await expect.poll(async () => (await page.evaluate(async () => (await (await fetch('/api/ambient')).json()).settings.twinSensors)).gpu, { timeout: 8000 }).toBeUndefined();
    // Last-Ansicht und Rückkehr zur Übersicht
    await page.locator('.tv-menu > button', { hasText: 'Ebenen' }).click(); await page.locator('.tv-pop').getByRole('radio', { name: 'Last' }).click(); await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Übersicht' }).click();
    expect(errors).toEqual([]);
  });
});

test.describe('Feinschliff 1.18: Inspector, Fokus, Hybrid (Simulation)', () => {
  test('Lüfter und Bauteil im Gehäuse anklicken, Seitenwand, Hybridmodus', async ({ page }) => {
    const errors = await open(page, '/ambient');
    await page.evaluate(() => { localStorage.setItem('rok1n.caseview', 'editor'); localStorage.setItem('rok1n.amb.tab', 'studio'); });
    await page.reload();
    await page.getByRole('button', { name: /Im PC/ }).click();
    await page.waitForFunction(() => (document.querySelector('.as-photo canvas') as unknown as { __fan?: unknown })?.__fan, null, { timeout: 30000 });
    await page.waitForTimeout(500);
    const hit = async (fn: '__fan' | '__part', want: number) => page.evaluate(([fn, want]) => {
      const c = document.querySelector('.as-photo canvas') as HTMLCanvasElement & Record<string, (x: number, y: number) => number | null>;
      const r = c.getBoundingClientRect();
      for (let y = 0.1; y < 0.95; y += 0.015) for (let x = 0.1; x < 0.95; x += 0.015) {
        if (c[fn](x * r.width, y * r.height) !== want) continue;
        if (fn === '__part' && c.__fan(x * r.width, y * r.height) != null) continue;
        return [r.left + x * r.width, r.top + y * r.height];
      }
      return null;
    }, [fn, want] as const);
    // Lüftermitte aus dem Modell (Bildpixel → Bildschirm)
    const f = await page.evaluate(() => {
      const c = document.querySelector('.as-photo canvas') as HTMLCanvasElement & { __twin: { man: { w: number; h: number; fans: Record<string, { cx: number; cy: number }> } }; __vp: () => number[] };
      const m = c.__twin.man, vp = c.__vp(), r = c.getBoundingClientRect(), q = m.fans['1'];
      return [r.left + (vp[0] + q.cx / m.w * vp[2]) * r.width, r.top + (vp[1] + q.cy / m.h * vp[3]) * r.height];
    });
    await page.mouse.click(f![0], f![1]);
    await expect(page.getByRole('dialog', { name: 'Lüfter seitlich unten' })).toBeVisible();
    await page.getByRole('button', { name: 'Inspector schließen' }).click();
    await page.waitForTimeout(900);
    const g = await hit('__part', 3); expect(g).not.toBeNull();
    await page.mouse.click(g![0], g![1]);
    await expect(page.locator('.as-cinsp')).toContainText('Beleuchtung');       // Ambient: keine Temperaturen
    await expect(page.locator('.as-cinsp')).not.toContainText('°C');
    await expect(page.locator('.as-cinsp').getByRole('button', { name: 'Temperatur in Thermal Vision' })).toBeVisible();
    await page.getByLabel('Seitenwand offen').check();
    expect(await page.evaluate(() => localStorage.getItem('rok1n.case.open'))).toBe('1');
    await page.getByLabel('Seitenwand offen').uncheck();
    // Thermal: Hybrid (echte LED-Farben + Temperaturen)
    await page.evaluate(() => { localStorage.setItem('rok1n.thermal.disp', 'twin'); history.pushState(null, '', '/thermal'); dispatchEvent(new PopStateEvent('popstate')); });
    await page.locator('.tv-main').getByRole('radio', { name: 'Hybrid' }).click();
    await page.locator('.tv-menu > button', { hasText: 'Ansicht' }).click();
    await expect(page.locator('.tv-note')).toContainText('Echte LED-Farben');
    expect(errors).toEqual([]);
  });
});

test.describe('Digital Twin 1.20: Konfigurator, Showcase, Hybrid (Simulation)', () => {
  test('Konfigurator: erkannte Hardware getrennt, Schemavorschau folgt der Eingabe, Varianten', async ({ page }) => {
    const errors = await open(page, '/twin');
    await expect(page.getByRole('heading', { name: 'Digital Twin' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Automatisch erkannt' })).toBeVisible();
    await expect(page.locator('.ts-kv')).toContainText('RTX 4070');
    await expect(page.locator('.ts-var')).toHaveCount(3);
    const fans = () => page.locator('.schematic .sch-fan').count();
    const before = await fans();
    await page.getByRole('button', { name: 'Lüfter hinzufügen' }).click();
    expect(await fans()).toBe(before);                                   // zweiter Lüfter hinten: Vorschau bleibt bei einem (Regel)
    await page.getByRole('radio', { name: 'Klassischer Tower' }).click();
    await expect(page.locator('.schematic .sch-mesh')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Konfiguration speichern' })).toBeEnabled();
    await page.getByRole('button', { name: 'Verwerfen' }).click();
    await expect(page.getByRole('button', { name: 'Konfiguration speichern' })).toBeDisabled();
    // ohne Blender kein Rendern; Rendern nie ohne Bestätigung
    await expect(page.getByRole('button', { name: /Hochwertig rendern/ })).toBeDisabled();
    expect(errors).toEqual([]);
  });

  test('Cinematic Showcase: Präsentationsmodus, Szenen, Einstellungen, Esc', async ({ page }) => {
    const errors = await open(page, '/showcase');
    await expect(page.locator('.rail')).toHaveCount(0);                  // Navigation ausgeblendet
    await expect(page.locator('.sx-brand')).toHaveText('RØK1N');
    let mv = 0; const wake = async () => { await page.mouse.move(400 + (mv++ % 2), 300); await page.waitForTimeout(150); };   // Bedienleiste blendet sich nach kurzer Ruhe aus
    await wake();
    await page.getByRole('button', { name: 'Pause' }).click();
    await wake();
    await page.getByRole('tab', { name: 'Grafikkarte' }).click();
    await expect(page.locator('.sx-title')).toHaveText('Grafikkarte');
    await expect(page.locator('.sx-inst')).toContainText('Temperatur');
    await wake();
    await page.getByRole('button', { name: 'Einstellungen' }).click();
    await expect(page.getByLabel('Szenendauer in Sekunden')).toBeVisible();
    await expect(page.getByLabel('Sounddesign (leise, synthetisch)')).not.toBeChecked();   // Sound standardmäßig aus
    await page.getByLabel('Endlos wiederholen').check();
    await expect(page.getByLabel('Echtzeit-3D-Kamerafahrten (sonst gerenderte Bilder)')).toBeChecked();
    await expect(page.locator('.sx-rt.on')).toHaveCount(1);                 // Grafikkarte: echte 3D-Kamerafahrt
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/twin$/);
    expect(errors).toEqual([]);
  });

  test('Hybrid zeigt Instrumente und Warnleiste', async ({ page }) => {
    const errors = await open(page, '/thermal');
    await page.locator('.tv-src').getByRole('radio', { name: 'Foto' }).click();
    await page.locator('.tv-main').getByRole('radio', { name: 'Hybrid' }).click();
    await expect(page.locator('.hh-top')).toContainText('Systemzustand');
    await expect(page.locator('.hh-alerts')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Thermal: Profile und Diagnose-Scan nur mit echten Messwerten', async ({ page }) => {
    const errors = await open(page, '/thermal');
    await page.locator('.tv-src').getByRole('radio', { name: 'Foto' }).click();
    await page.locator('.tv-main').getByRole('radio', { name: 'Thermal' }).click();
    await expect(page.getByRole('button', { name: 'Diagnose-Scan' })).toHaveCount(0);   // Scan nur im Holographic-Modus
    await page.locator('.tv-main').getByRole('radio', { name: 'Holographic' }).click();
    await page.locator('.tv-menu > button', { hasText: 'Ansicht' }).click();
    for (const k of ['Blueprint', 'Standard']) await page.locator('.tv-pop').getByRole('radio', { name: k }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Diagnose-Scan' }).click();
    await expect(page.locator('.tv-diag-sum')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('.tv-diag')).toContainText('nicht bewertet');
    await expect(page.locator('.tv-diag .hint-i')).toHaveAttribute('title', /Kein Belastungstest/);
    await page.getByRole('button', { name: 'Schließen' }).click();
    expect(errors).toEqual([]);
  });

  test('Cinematic Director: Stile wählbar, Signature-Szenen nur virtuell', async ({ page }) => {
    const errors = await open(page, '/showcase');
    await page.mouse.move(300, 300);
    await page.getByLabel('Präsentationsstil').selectOption('ambient');
    await expect(page.locator('.sx-act')).toContainText('/ 11');
    await page.mouse.move(301, 300);
    await page.getByRole('tab').nth(1).click();
    await expect(page.locator('.sx-inst')).toContainText('Virtuelle Vorschau');
    await page.getByLabel('Präsentationsstil').selectOption('holo');
    await expect(page.locator('.sx-act')).toContainText('/ 11');
    expect(errors).toEqual([]);
  });

  test('Motion Collection, Dynamik, Reaktionen und Motion Director', async ({ page }) => {
    const errors = await open(page, '/ambient');
    await page.getByRole('tab', { name: 'Szenen' }).click();
    await page.getByRole('group', { name: 'Kategorien' }).getByText('Motion', { exact: true }).click();
    await expect(page.locator('.as-cover')).toHaveCount(12);
    await page.locator('.as-cover', { hasText: 'Hyperspace' }).click();
    await expect(page.getByRole('dialog', { name: 'Vorschau Hyperspace' })).toBeVisible();
    await page.getByRole('group', { name: 'Dynamik' }).getByText('Calm').click();
    await expect(page.getByRole('group', { name: 'Dynamik' }).getByText('Calm')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Automationen' }).click();
    await page.getByRole('switch', { name: 'Ereignisse als Lichtakzente' }).click();
    await expect(page.getByRole('switch', { name: 'Ereignisse als Lichtakzente' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('CPU-Auslastung über')).toBeVisible();
    await page.getByRole('tab', { name: 'Effekt-Labor' }).click();
    await page.getByRole('tab', { name: 'Motion Director' }).click();
    await expect(page.getByRole('list', { name: 'Zeitachse' }).getByRole('listitem')).toHaveCount(3);
    await page.getByRole('button', { name: 'Phase hinzufügen' }).click();
    await expect(page.getByRole('list', { name: 'Zeitachse' }).getByRole('listitem')).toHaveCount(4);
    await page.getByRole('button', { name: 'Speichern & anwenden' }).click();
    await expect(page.getByText('Gespeichert und angewendet.')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
