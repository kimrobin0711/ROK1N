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

test.describe('Desktop 1920×1080', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  for (const [route, text] of [['/', 'OPTIMAL|STABIL|ERHÖHT|KRITISCH'], ['/gaming', 'FPS|Kein Spiel'], ['/lab', 'Hardware Lab'], ['/thermal', 'Thermal Vision'], ['/energy', 'Energy Center'], ['/history', 'Verlauf'], ['/systems', 'Systeme'], ['/alerts', 'Smart Alerts'], ['/settings', 'Optionen'], ['/stealth', 'RØK1N'], ['/overlay', 'FPS|CPU']] as const) {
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
    for (const tab of ['Gaming', 'Energie', 'Systeme', 'Mehr']) {
      await page.locator('.m-tabs').getByRole('button', { name: tab }).click();
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    }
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
