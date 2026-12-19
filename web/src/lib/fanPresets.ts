/**
 * Szenario-Vorschläge für den Expertenmodus Lüfter. Ausgangspunkte, keine gemessenen Optimalwerte:
 * Jede Kurve hält die Untergrenzen ein und erreicht vor der Warnschwelle 100 %.
 */
export type FanKind = 'cpu' | 'pump' | 'case';
export type FanSource = 'cpu' | 'gpu' | 'max';
export interface Pt { t: number; p: number }
export interface PresetCurve { source: FanSource; points: Pt[] }
export interface FanRulesInfo { pumpMin: number; cpuMin: number; caseMin: number; cpuWarn: number; gpuWarn: number }

export interface FanPreset {
  id: string; name: string; when: string; effect: string;
  curve: (kind: FanKind, r: FanRulesInfo) => PresetCurve;
}

const minOf = (k: FanKind, r: FanRulesInfo) => (k === 'pump' ? r.pumpMin : k === 'cpu' ? r.cpuMin : r.caseMin);

/** Baut eine gültige Kurve: Untergrenze anheben, 100 % spätestens `margin` °C unter der Warnschwelle. */
function build(kind: FanKind, r: FanRulesInfo, source: FanSource, pts: Pt[], margin: number): PresetCurve {
  const warn = source === 'gpu' ? r.gpuWarn : source === 'max' ? Math.min(r.cpuWarn, r.gpuWarn) : r.cpuWarn;
  const end = Math.round(warn - margin);
  const min = minOf(kind, r);
  const body = pts.filter(p => p.t < end).map(p => ({ t: p.t, p: Math.max(min, Math.min(99, p.p)) }));
  for (let i = 1; i < body.length; i++) body[i].p = Math.max(body[i].p, body[i - 1].p);
  return { source, points: [...body, { t: end, p: 100 }] };
}

export const FAN_PRESETS: FanPreset[] = [
  {
    id: 'quiet', name: 'Leise',
    when: 'Office, Surfen, Filme, abends',
    effect: 'Lüfter bleiben bis etwa 55 °C nahe der Untergrenze und drehen erst spät auf. Leiseste Wahl, etwas höhere Temperaturen.',
    curve: (k, r) => k === 'pump'
      ? build(k, r, 'cpu', [{ t: 30, p: 50 }, { t: 65, p: 60 }, { t: 78, p: 80 }], 3)
      : build(k, r, k === 'case' ? 'max' : 'cpu', [{ t: 40, p: 20 }, { t: 58, p: 32 }, { t: 72, p: 55 }], 3),
  },
  {
    id: 'balanced', name: 'Ausgewogen',
    when: 'Alltag mit gelegentlicher Last',
    effect: 'Gleichmäßiger Anstieg ab 35 °C. Guter Kompromiss aus Lautstärke und Temperatur.',
    curve: (k, r) => k === 'pump'
      ? build(k, r, 'cpu', [{ t: 30, p: 60 }, { t: 60, p: 75 }], 5)
      : build(k, r, k === 'case' ? 'max' : 'cpu', [{ t: 35, p: 30 }, { t: 55, p: 45 }, { t: 70, p: 70 }], 5),
  },
  {
    id: 'gaming', name: 'Gaming',
    when: 'Spiele, bei denen die Grafikkarte die Hauptwärme liefert',
    effect: 'Gehäuselüfter folgen der GPU-Temperatur und schaffen deren Abwärme früh aus dem Gehäuse. Der CPU-Lüfter bleibt bei der CPU.',
    curve: (k, r) => k === 'pump'
      ? build(k, r, 'max', [{ t: 30, p: 65 }, { t: 60, p: 85 }], 8)
      : k === 'case'
        ? build(k, r, 'gpu', [{ t: 35, p: 35 }, { t: 55, p: 50 }, { t: 68, p: 75 }], 5)
        : build(k, r, 'cpu', [{ t: 35, p: 35 }, { t: 60, p: 55 }, { t: 72, p: 80 }], 5),
  },
  {
    id: 'sustained', name: 'Dauerlast',
    when: 'Rendern, Kompilieren, Videoexport, Benchmarks',
    effect: 'Früh hohe Drehzahl und 100 % mit großem Abstand zur Warnschwelle. Am lautesten, hält die Temperaturen bei langer Volllast am niedrigsten.',
    curve: (k, r) => k === 'pump'
      ? build(k, r, 'max', [{ t: 30, p: 75 }, { t: 55, p: 90 }], 10)
      : build(k, r, k === 'case' ? 'max' : 'cpu', [{ t: 35, p: 40 }, { t: 55, p: 60 }, { t: 68, p: 85 }], 8),
  },
];

/** Welcher Vorschlag passt gerade zur Nutzung? */
export function suggestPreset(o: { gaming: boolean; cpuLoad?: number; gpuLoad?: number }): string {
  if (o.gaming) return 'gaming';
  if ((o.cpuLoad ?? 0) >= 60) return 'sustained';
  if ((o.cpuLoad ?? 0) < 15 && (o.gpuLoad ?? 0) < 15) return 'quiet';
  return 'balanced';
}

/** Gleiche Regeln wie im Dienst (der Dienst prüft trotzdem selbst). */
export function validateCurve(c: PresetCurve, min: number, r: FanRulesInfo): string[] {
  const e: string[] = []; const p = c.points;
  if (p.length < 2) e.push('Mindestens 2 Punkte.');
  p.forEach((x, i) => { if (i > 0 && x.t <= p[i - 1].t) e.push(`Punkt ${i + 1}: Temperatur muss steigen.`); if (i > 0 && x.p < p[i - 1].p) e.push(`Punkt ${i + 1}: Drehzahl darf nicht sinken.`); });
  if (Math.min(...p.map(x => x.p)) < min) e.push(`Mindestens ${min} %.`);
  const warn = c.source === 'gpu' ? r.gpuWarn : r.cpuWarn;
  const full = p.find(x => x.p >= 100);
  if (!full || full.t > warn) e.push(`Spätestens bei ${warn} °C muss die Kurve 100 % erreichen.`);
  return [...new Set(e)];
}

export { minOf as fanMin };
