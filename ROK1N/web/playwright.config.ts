import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

// E2E-Tests laufen gegen den echten RØK1N-Agenten im Demo-Modus (kein Mock-Server).
export const E2E_DATA = process.env.ROK1N_E2E_DATA ?? path.join(os.tmpdir(), 'rok1n-e2e');
export const PORT = 47820;
const agent = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src/Rok1n.Headless/bin/Debug/net10.0/ROK1N.Agent.dll');

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel: process.env.PW_CHANNEL ?? 'chrome', trace: 'retain-on-failure' },
  webServer: {
    command: `dotnet "${agent}" --demo --data "${E2E_DATA}" --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/ping`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
