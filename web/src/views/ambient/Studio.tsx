import { useEffect, useRef, useState } from 'react';
import { stripLedText } from '../../lib/strips';
import { api } from '../../lib/api';
import { EFFECT_GROUPS,
  ambient, clearQuick, layerFor, startEmpty, newLayer, QUICK_EFFECTS, quickLayer, sceneById, setQuick, targetLabel, TYPE_LABEL,
  type AmbientLayer, type AmbientState, type Device, type EffectInfo,
} from '../../lib/ambient';
import { I } from './icons';
import { Stage } from './Stage';
import { ColorPicker, controllable, DeviceThumb, GRADIENTS, MiniRig, More, Seg, Slider, SupportBadge, supportClass, Tog, TogLabel } from './ui';
import { SceneCards, SchemePicker, sceneSwatch } from './Scenes';
import type { Detail } from './AmbientView';
import { AudioControls, ScreenControls } from './Capture';

export function Studio({ st, target, setTarget, advanced, openDetail, askEnable, qwertz }: {
  st: AmbientState; target: string; setTarget: (t: string) => void; advanced: boolean; openDetail: (d: Detail) => void; askEnable: () => void; qwertz: boolean;
}) {
  return (
    <div className="as-studio">
      <DeviceColumn st={st} target={target} setTarget={setTarget} openDetail={openDetail} />
      <Stage st={st} target={target} onSelect={setTarget} qwertz={qwertz} />
      <BottomBar st={st} askEnable={askEnable} />
      <Inspector st={st} target={target} advanced={advanced} openDetail={openDetail} />
      <aside className="as-panel as-gal">
        <div className="as-devs-head"><h3>Szenen</h3></div>
        <div className="as-scroll" style={{ padding: '0 12px 12px' }}><SceneCards st={st} compact /></div>
      </aside>
    </div>
  );
}

/* ================= Linke Spalte: Geräte ================= */
function DeviceColumn({ st, target, setTarget, openDetail }: { st: AmbientState; target: string; setTarget: (t: string) => void; openDetail: (d: Detail) => void }) {
  const desk = st.devices.filter(d => !d.inCase), pc = st.devices.filter(d => d.inCase);
  const or = st.providers.find(p => p.id === 'openrgb');
  const disp = st.displays?.[0];
  return (
    <aside className="as-panel as-devs">
      <div className="as-devs-head"><h3>Geräte</h3><span className="mut sm num">{st.devices.length}</span></div>
      <div className="as-groups" role="group" aria-label="Gerätegruppen">
        <button className="as-group" aria-pressed={target === 'all'} onClick={() => setTarget('all')}><b>Alle</b>{st.devices.length} Geräte</button>
        <button className="as-group" aria-pressed={target === '@desk'} disabled={!desk.length} onClick={() => setTarget('@desk')}><b>Tisch</b>{desk.length} Geräte</button>
        <button className="as-group" aria-pressed={target === '@case'} disabled={!pc.length} onClick={() => setTarget('@case')}><b>Im PC</b>{pc.length} Geräte</button>
      </div>
      <div className="as-scroll" style={{ flex: 1 }}>
        <div className="as-dev-list">
          {st.devices.map(d => <DeviceRow key={d.id} d={d} on={target === d.id} onClick={() => setTarget(d.id)} />)}
          {disp && (
            <button className="as-dev static" aria-pressed={target === '#monitor'} onClick={() => setTarget('#monitor')} style={{ cursor: 'pointer' }}>
              <span className="as-dev-thumb"><I.monitor /></span>
              <span style={{ minWidth: 0 }}><div className="as-dev-name">{disp.name || 'Monitor'}</div><div className="as-dev-meta"><span className="as-dot" />Beleuchtung nicht steuerbar</div></span>
            </button>
          )}
          {(st.settings.strips ?? []).map(c => { const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) return null;
            const pw = st.stripPower?.[`${d.id}|${z.name}`];
            return (
              <button key={c.deviceId + c.zone} className="as-dev logical" onClick={() => openDetail({ kind: 'fans', id: d.id, zone: c.zone })} style={{ cursor: 'pointer' }} title="Logisches Gerät: nutzt die Ausgabe des Mainboard-Anschlusses, keine eigene Ansteuerung">
                <span className="as-dev-thumb"><I.monitor /></span>
                <span style={{ minWidth: 0 }}><div className="as-dev-name">{c.name}</div>
                  <div className="as-dev-meta"><span className="as-dot ok" />{z.name} · {stripLedText(c)}{pw ? ` · ≈ ${pw.amps.toLocaleString('de-DE', { maximumFractionDigits: 1 })} A${pw.limited ? ' (begrenzt)' : ''}` : ''}</div></span>
              </button>); })}
        </div>
      </div>
      <div className="as-devs-foot">
        {st.demo ? 'Demo-Modus: simulierte Geräte.' : or?.state === 'connected' ? `OpenRGB verbunden${or.version ? ` · ${or.version}` : ''}` : st.settings.openRgbEnabled ? (or?.message ?? 'OpenRGB wird gesucht …') : 'OpenRGB ist ausgeschaltet (Zahnrad oben rechts).'}
      </div>
    </aside>
  );
}

function DeviceRow({ d, on, onClick }: { d: Device; on: boolean; onClick: () => void }) {
  const status = d.simulated ? 'Simulation' : !d.directCapable ? 'nicht steuerbar' : d.support === 'Confirmed' ? 'bestätigt' : 'verbunden';
  return (
    <div className={`as-dev${d.placement.enabled ? '' : ' off'}`} role="button" tabIndex={0} aria-pressed={on} onClick={onClick} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onClick()}>
      <DeviceThumb d={d} />
      <span style={{ minWidth: 0 }}>
        <div className="as-dev-name" title={d.name}>{d.name}</div>
        <div className="as-dev-meta"><span className={`as-dot ${supportClass(d)}`} />{status} · {d.leds.length} LEDs{d.zones.length > 1 ? ` · ${d.zones.length} Zonen` : ''}</div>
      </span>
      <span onClick={e => e.stopPropagation()}>
        <Tog on={d.placement.enabled} label={`${d.name} verwenden`} onChange={v => void ambient.post('/api/ambient/device', { id: d.id, enabled: v })} />
      </span>
    </div>
  );
}

/* ================= Leiste unter der Bühne ================= */
function BottomBar({ st, askEnable }: { st: AmbientState; askEnable: () => void }) {
  const s = st.settings;
  const cur = sceneById(st, st.effective.scene);
  const [bright, setBright] = useState(Math.round(s.brightness * 100));
  const t = useRef(0);
  useEffect(() => { setBright(Math.round(s.brightness * 100)); }, [s.brightness]);
  const favs = s.favoriteScenes.map(id => st.scenes.find(x => x.id === id)).filter(Boolean) as AmbientState['scenes'];
  return (
    <div className="as-bar">
      <button className="as-btn ghost sm" title="Alle Geräte auf Aus – danach Effekte einzeln dazulegen" onClick={() => startEmpty(st.effects.find(e => e.id === 'off'))}><I.power />Leer beginnen</button>
      <div className="as-bar-scene"><small>{st.effective.reason === 'Gewählte Szene' ? 'Aktive Szene' : st.effective.reason}</small><b title={cur?.name}>{cur?.name ?? '—'}</b></div>
      <SchemePicker st={st} size={24} label />
      <div className="as-favs" role="group" aria-label="Lieblingsszenen">
        {favs.map(sc => (
          <button key={sc.id} className="as-fav" aria-pressed={s.activeScene === sc.id || (s.activeScene === 'u-live' && cur?.origin === sc.id)} onClick={() => void ambient.post('/api/ambient/scene', { id: sc.id })}>
            <i style={{ background: sceneSwatch(sc) }} />{sc.name}
          </button>
        ))}
        {!favs.length && <span className="fnt sm" style={{ alignSelf: 'center' }}>Szenen mit ★ in der Galerie erscheinen hier.</span>}
      </div>
      <div className="as-bright">
        <span className="mut sm">Helligkeit</span>
        <Slider hideLabel label="Gesamthelligkeit" value={bright} min={0} max={100} onChange={v => { setBright(v); clearTimeout(t.current); t.current = window.setTimeout(() => void ambient.post('/api/ambient/settings', { brightness: v / 100 }), 120); }} />
        <b className="num" style={{ width: 44, textAlign: 'right' }}>{bright} %</b>
      </div>
      <div className="as-power">
        <Tog big on={s.enabled} label="Beleuchtung steuern" onChange={v => v ? askEnable() : void ambient.post('/api/ambient/enable', { enabled: false })} />
        <span>{s.enabled ? 'Beleuchtung an' : 'Beleuchtung aus'}</span>
      </div>
    </div>
  );
}

/* ================= Rechte Spalte: Schnellsteuerung ================= */
const isFanEffect = (id: string) => id.startsWith('fan-');
const isReact = (id: string) => id.startsWith('react-');

function Inspector({ st, target, advanced, openDetail }: { st: AmbientState; target: string; advanced: boolean; openDetail: (d: Detail) => void }) {
  const sc = sceneById(st);
  const dev = st.devices.find(d => d.id === target);
  const [slot, setSlot] = useState(0);
  const [allFx, setAllFx] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => { setSlot(0); }, [target]);

  if (target === '#monitor') return <MonitorInfo st={st} />;
  const q = quickLayer(sc, target);
  const from = layerFor(sc, target, st.devices);
  const shown: AmbientLayer = q ?? from ?? newLayer('static');
  const info = st.effects.find(e => e.id === shown.effect);
  const hasFans = st.settings.fanChannels.some(c => target === 'all' || target === '@case' ? true : c.deviceId === target);
  const hasKb = st.devices.some(d => d.type === 'Keyboard' && (target === 'all' || target === '@desk' || target === d.id));
  const pool = st.effects.filter(e => !['telemetry', 'paint', 'alert', 'sequence'].includes(e.id) && (!isFanEffect(e.id) || hasFans) && (!isReact(e.id) || hasKb));
  const list = allFx || advanced ? pool : pool.filter(e => QUICK_EFFECTS.includes(e.id) || e.id === shown.effect);
  const set = (patch: Partial<AmbientLayer>, inf?: EffectInfo) => setQuick(target, patch, inf ?? info, q ?? from);
  const colors = shown.colors;
  const canColor = !!info && info.maxColors > 0;
  const blocked = dev && !controllable(dev);
  const following = !q;

  return (
    <aside className="as-panel as-insp">
      <div className="as-insp-head">
        <div className="as-insp-title">
          <span className="as-rule-ico">{dev ? (dev.type === 'Keyboard' ? <I.keyboard /> : dev.type === 'Mousemat' ? <I.mousepad /> : dev.inCase ? <I.board /> : <I.sparkle />) : <I.layers />}</span>
          <div className="as-grow"><h2 title={targetLabel(st, target)}>{targetLabel(st, target)}</h2><div className="mut sm">{dev ? `${TYPE_LABEL[dev.type] ?? dev.type} · ${dev.leds.length} LEDs` : target === 'all' ? `${st.devices.length} Geräte gemeinsam` : target === '@desk' ? 'Tastatur, Mauspad & Co.' : 'Mainboard-ARGB, Lüfter & Co.'}</div></div>
        </div>
        {dev && <div className="as-row wrap" style={{ gap: 6 }}><SupportBadge d={dev} />{dev.directCapable ? null : <span className="as-badge bad">kein Echtzeit-Modus</span>}<span className="as-grow" />
          {dev.directCapable && (dev.type === 'Keyboard' || dev.type === 'Keypad') && <button className="as-btn sm" onClick={() => openDetail({ kind: 'keyboard', id: dev.id })}><I.keyboard />Tastatur-Editor</button>}
          {dev.directCapable && dev.zones.some(z => z.kind !== 'matrix' && z.count >= 3) && dev.inCase && <button className="as-btn sm" onClick={() => openDetail({ kind: 'fans', id: dev.id })}><I.fan />Lüfter &amp; Streifen</button>}</div>}
        {dev && dev.directCapable && <DeviceBrightness st={st} id={dev.id} />}
        {!blocked && (
          <div className={`as-follow${following ? '' : ' own'}`}>
            <span>{following ? <>Folgt der Szene <b style={{ color: 'var(--ink)' }}>{sc?.name}</b></> : target === 'all' ? 'Eigene Einstellung für alle Geräte' : 'Eigene Einstellung für dieses Ziel'}</span>
            {!following && target !== 'all' && <button className="as-btn ghost sm" onClick={() => clearQuick(target)}>Zur Szene</button>}
          </div>
        )}
      </div>
      <div className="as-scroll" style={{ flex: 1 }}>
        {blocked ? (
          <div className="as-sec as-col">
            <p className="as-note warn">{dev!.supportNote ?? 'Dieses Gerät hat keinen Echtzeit-Modus. RØK1N steuert es deshalb nicht – sonst müsste es Farben dauerhaft im Gerät speichern.'}</p>
            <DeviceSection st={st} d={dev!} openDetail={openDetail} advanced={advanced} />
          </div>
        ) : <>
          <div className="as-sec as-col" style={{ gap: 12 }}>
            <div className="as-preview"><MiniRig mkey="l:inspector" layers={[{ ...shown, devices: null, ledMask: null }]} /></div>
          </div>
          <div className="as-sec as-col" style={{ gap: 12 }}>
            <div className="as-row" style={{ justifyContent: 'space-between' }}><h3>Farbe</h3>{colors.length > 1 && <span className="mut sm">Farbe {slot + 1} von {colors.length}</span>}</div>
            {canColor && colors.length > 1 && (
              <div className="as-palette" role="group" aria-label="Farbpalette">
                {colors.map((c, i) => <button key={i} className="as-slot" style={{ background: c }} aria-pressed={slot === i} aria-label={`Farbe ${i + 1}`} onClick={() => setSlot(i)} />)}
                {info && colors.length < info.maxColors && <button className="as-slot add" aria-label="Farbe hinzufügen" onClick={() => { set({ colors: [...colors, colors[colors.length - 1]] }); setSlot(colors.length); }}><I.plus /></button>}
                {info && colors.length > Math.max(1, info.minColors) && <button className="as-btn ghost sm" onClick={() => { set({ colors: colors.filter((_, i) => i !== slot) }); setSlot(0); }}>Entfernen</button>}
              </div>
            )}
            {!canColor && <p className="as-note">Dieser Effekt nutzt das ganze Farbspektrum. Eine Farbe wählen schaltet auf „Static“ um.</p>}
            <ColorPicker value={colors[Math.min(slot, colors.length - 1)] ?? '#00E5FF'} onChange={c => {
              if (!canColor) { const st2 = st.effects.find(e => e.id === 'static'); set({ effect: 'static', colors: [c] }, st2); return; }
              set({ colors: colors.map((x, i) => i === Math.min(slot, colors.length - 1) ? c : x) });
            }} />
            {canColor && info && info.maxColors >= 2 && (
              <div className="as-col" style={{ gap: 6 }}>
                <span className="as-sw-lbl">Farbverläufe</span>
                <div className="as-grads">{GRADIENTS.map(([n, cs]) => <button key={n} className="as-grad" title={n} aria-label={`Verlauf ${n}`} style={{ background: `linear-gradient(90deg, ${cs.join(',')})` }} onClick={() => set({ colors: cs.slice(0, info.maxColors).concat(cs.length < info.minColors ? [cs[cs.length - 1]] : []) })} />)}</div>
              </div>
            )}
          </div>
          <div className="as-sec as-col" style={{ gap: 12 }}>
            <div className="as-row" style={{ justifyContent: 'space-between' }}><h3>Effekt</h3>{!advanced && <button className="as-btn ghost sm" onClick={() => setAllFx(!allFx)}>{allFx ? 'Weniger' : `Alle ${pool.length} Effekte`}</button>}</div>
            {(() => {
              // nach Art gruppiert; Musik zuerst, wenn die Audio-Reaktion eingeschaltet ist
              const groups = EFFECT_GROUPS.map(g => ({ ...g, items: list.filter(e => g.test?.(e)) })).filter(g => g.items.length);
              const rest = list.filter(e => !EFFECT_GROUPS.some(g => g.test?.(e)));
              if (rest.length) groups.push({ id: 'other', label: 'Weitere', items: rest });
              if (st.settings.audioEnabled) groups.sort((a, b) => (b.id === 'audio' ? 1 : 0) - (a.id === 'audio' ? 1 : 0));
              const label = (id: string, l: string) => id === 'audio' ? 'Musik' : l;
              return groups.map(g => (
                <div key={g.id} className="as-col" style={{ gap: 8 }}>
                  <h4 className="as-fx-head">{label(g.id, g.label)}{g.id === 'audio' && !st.settings.audioEnabled && <span className="fnt xs"> · erst unter ⚙ › Audio & Bildschirm einschalten</span>}</h4>
                  <div className="as-effects">
                    {g.items.map(e => (
                      <button key={e.id} className="as-eff" aria-pressed={shown.effect === e.id} title={e.description} onClick={() => set({ effect: e.id }, e)}>
                        <MiniRig mkey={`l:fx-${e.id}`} variant="tiny" layers={[{ ...shown, ...fxLayer(e, colors), devices: null, ledMask: null }]} />
                        <span>{e.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ));
            })()}
            {isReact(shown.effect) && <TogLabel on={st.settings.reactiveKeys} onChange={v => void ambient.post('/api/ambient/settings', { reactiveKeys: v })} label="Tastendrücke auswerten" hint="Nur welche Tastenposition gedrückt wird – kein Text, nichts gespeichert oder übertragen." />}
            {shown.effect.startsWith('audio-') && <AudioControls st={st} compact />}
            {shown.effect.startsWith('screen-') && <ScreenControls st={st} compact />}
            {isFanEffect(shown.effect) && <TogLabel on={!!shown.rpmSync} onChange={v => set({ rpmSync: v })} label="Tempo an Lüfterdrehzahl koppeln" hint="Liest die gemessene Drehzahl. Die Drehzahl selbst bleibt unverändert." />}
          </div>
          <div className="as-sec as-col" style={{ gap: 4 }}>
            {shown.effect !== 'static' && shown.effect !== 'off' && shown.effect !== 'paint' && (
              <div className="as-col" style={{ gap: 6 }}>
                <Slider label="Grundlicht" value={shown.base ?? 0} min={0} max={0.6} step={0.02} fmt={v => v ? `${Math.round(v / 0.6 * 100)} %` : 'aus'} onChange={v => set({ base: v })} />
                {(shown.base ?? 0) > 0 && <div className="as-sw-row"><span className="as-sw-lbl">Farbe</span>{['#00E5FF', '#8A5CFF', '#2F6BFF', '#FFFFFF', '#FF2E88', '#38F5B4', '#FFC400'].map(c => <button key={c} className={`as-sw${(shown.baseColor ?? colors[0]) === c ? ' on' : ''}`} style={{ background: c }} aria-label={`Grundlicht ${c}`} onClick={() => set({ baseColor: c })} />)}</div>}
                <p className="fnt xs">Ruhiges Licht, das immer bleibt – der Effekt leuchtet darüber.</p>
              </div>
            )}
            {info?.speed && <Slider label="Geschwindigkeit" value={shown.speed} min={0.05} max={4} step={0.05} fmt={v => `${v.toFixed(2)}×`} onChange={v => set({ speed: v })} />}
            <Slider label="Helligkeit" value={Math.round(shown.brightness * 100)} min={0} max={100} fmt={v => `${v} %`} onChange={v => set({ brightness: v / 100 })} />
            <More open={more || advanced} onToggle={() => setMore(!more)}>Erweiterte Einstellungen</More>
            {(more || advanced) && <div className="as-col" style={{ gap: 4 }}>
              {info?.size && <Slider label="Effektgröße" value={shown.size} min={0.1} max={5} step={0.1} fmt={v => `${v.toFixed(1)}×`} onChange={v => set({ size: v })} />}
              {info?.direction && <Slider label="Richtung" value={shown.direction} min={0} max={359} fmt={v => `${v}°`} onChange={v => set({ direction: v })} />}
              <Slider label="Deckkraft" value={Math.round(shown.opacity * 100)} min={0} max={100} fmt={v => `${v} %`} onChange={v => set({ opacity: v / 100 })} />
              {advanced && <div className="as-field" style={{ marginTop: 10 }}><div className="as-label"><span>Mischmodus</span></div>
                <Seg label="Mischmodus" value={shown.blend as 'normal'} options={[['normal', 'Normal'], ['add', 'Addieren'], ['screen', 'Aufhellen'], ['multiply', 'Multipl.'], ['max', 'Maximum']] as ['normal', string][]} onChange={b => set({ blend: b })} /></div>}
            </div>}
          </div>
          {dev && <div className="as-sec"><DeviceSection st={st} d={dev} openDetail={openDetail} advanced={advanced} /></div>}
          {!dev && <div className="as-sec as-col"><GroupEditors st={st} target={target} openDetail={openDetail} /></div>}
        </>}
      </div>
    </aside>
  );
}

function fxLayer(e: EffectInfo, cols: string[]): Partial<AmbientLayer> {
  const c = cols.length ? cols : ['#00E5FF', '#8A5CFF'];
  return { effect: e.id, colors: e.maxColors === 0 ? [] : Array.from({ length: Math.max(e.minColors, Math.min(e.maxColors, c.length)) }, (_, i) => c[i] ?? c[c.length - 1]) };
}

function GroupEditors({ st, target, openDetail }: { st: AmbientState; target: string; openDetail: (d: Detail) => void }) {
  const kb = st.devices.find(d => d.type === 'Keyboard' && (target === 'all' || target === '@desk'));
  const fanDev = st.devices.find(d => d.inCase && d.zones.some(z => z.kind !== 'matrix' && z.count >= 3) && (target === 'all' || target === '@case'));
  if (!kb && !fanDev) return null;
  return <>
    <h3>Einzeln gestalten</h3>
    <div className="as-row wrap">
      {kb && <button className="as-btn" onClick={() => openDetail({ kind: 'keyboard', id: kb.id })}><I.keyboard />Tastatur-Editor</button>}
      {fanDev && <button className="as-btn" onClick={() => openDetail({ kind: 'fans', id: fanDev.id })}><I.fan />Lüfter &amp; Streifen</button>}
    </div>
  </>;
}

function DeviceSection({ st, d, openDetail, advanced }: { st: AmbientState; d: Device; openDetail: (x: Detail) => void; advanced: boolean }) {
  const hasArgb = d.zones.some(z => z.kind !== 'matrix' && z.count >= 3);
  const [tested, setTested] = useState(false);
  return (
    <div className="as-col" style={{ gap: 12 }}>
      <h3>Gerät</h3>
      <TogLabel on={d.placement.enabled} onChange={v => void ambient.post('/api/ambient/device', { id: d.id, enabled: v })} label="In der Lichtsteuerung verwenden" />
      {d.supportNote && d.directCapable && <p className="mut sm">{d.supportNote}</p>}
      {d.mirrorNote && <p className="as-note sm">{d.mirrorNote}</p>}
      <div className="as-row wrap">
        {(d.type === 'Keyboard' || d.type === 'Keypad') && <button className="as-btn pri" onClick={() => openDetail({ kind: 'keyboard', id: d.id })}><I.keyboard />Tastatur-Editor</button>}
        {hasArgb && <button className="as-btn pri" onClick={() => openDetail({ kind: 'fans', id: d.id })}><I.fan />Lüfter &amp; Streifen</button>}
        {d.type !== 'Keyboard' && d.type !== 'Keypad' && d.leds.length > 1 && <button className="as-btn" onClick={() => openDetail({ kind: 'leds', id: d.id })}>LEDs einzeln einfärben</button>}
      </div>
      {d.directCapable && !d.simulated && (
        <div className="as-col" style={{ gap: 8 }}>
          <div className="as-row wrap">
            <button className="as-btn sm" onClick={() => { void api.post('/api/ambient/test', { deviceId: d.id }); setTested(true); }}>Testlicht (3 s)</button>
            {(tested || d.support === 'Confirmed') && <button className={`as-btn sm${d.support === 'Confirmed' ? '' : ' ghost'}`} onClick={() => void ambient.post('/api/ambient/confirm', { id: d.id, confirmed: d.support !== 'Confirmed' })}>{d.support === 'Confirmed' ? <><I.check />Bestätigt</> : 'Leuchtet richtig – bestätigen'}</button>}
          </div>
          {!st.settings.enabled && <span className="fnt xs">Das Testlicht ist zu sehen, wenn die Beleuchtung eingeschaltet ist.</span>}
        </div>
      )}
      {advanced && (
        <dl className="as-col" style={{ gap: 4, margin: 0, fontSize: 13 }}>
          <div className="as-row" style={{ justifyContent: 'space-between' }}><dt className="mut">Hersteller</dt><dd style={{ margin: 0 }}>{d.vendor || '—'}</dd></div>
          <div className="as-row" style={{ justifyContent: 'space-between' }}><dt className="mut">Zonen</dt><dd style={{ margin: 0, textAlign: 'right' }}>{d.zones.map(z => `${z.name} (${z.count})`).join(', ')}</dd></div>
          <div className="as-row" style={{ justifyContent: 'space-between' }}><dt className="mut">Aktualisierung</dt><dd style={{ margin: 0 }} className="num">bis {d.maxFps} fps</dd></div>
          <div className="as-row" style={{ justifyContent: 'space-between' }}><dt className="mut">Gerätemodus</dt><dd style={{ margin: 0 }}>{d.activeMode ?? '—'}</dd></div>
          <div className="as-row" style={{ gap: 8, marginTop: 6 }}>
            <label className="as-col" style={{ gap: 2, flex: 1 }}><span className="fnt xs">Breite (cm)</span><input className="as-input" type="number" min={1} max={200} value={d.placement.w} onChange={e => void ambient.post('/api/ambient/device', { id: d.id, w: +e.target.value })} /></label>
            <label className="as-col" style={{ gap: 2, flex: 1 }}><span className="fnt xs">Tiefe (cm)</span><input className="as-input" type="number" min={1} max={120} value={d.placement.h} onChange={e => void ambient.post('/api/ambient/device', { id: d.id, h: +e.target.value })} /></label>
          </div>
        </dl>
      )}
    </div>
  );
}

function MonitorInfo({ st }: { st: AmbientState }) {
  const d = st.displays?.[0];
  return (
    <aside className="as-panel as-insp">
      <div className="as-insp-head"><div className="as-insp-title"><span className="as-rule-ico"><I.monitor /></span><div className="as-grow"><h2>{d?.name || 'Monitor'}</h2><div className="mut sm num">{d ? `${d.width} × ${d.height}${d.refreshHz ? ` · ${Math.round(d.refreshHz)} Hz` : ''}` : ''}</div></div></div>
        <span className="as-badge">Core Lighting nicht steuerbar</span></div>
      <div className="as-sec as-col" style={{ gap: 12 }}>
        <p>Für die Rückbeleuchtung von Monitoren gibt es keine dokumentierte PC-Schnittstelle, über die RØK1N sie steuern könnte. RØK1N sendet deshalb keine Befehle an den Monitor.</p>
        {/odyssey|g9|samsung/i.test(d?.name ?? '') && <p className="as-note info">Samsung Odyssey G9: Die Rückbeleuchtung (CoreSync, Core Lighting+) lässt sich nur im Monitormenü einstellen (Einstellungen › Spiel › Core Lighting). Mit „CoreSync“ folgt sie dem Bildinhalt.</p>}
        {(st.settings.strips ?? []).some(x => x.location === 'monitor')
          ? <p className="mut sm">Die LED-Leisten hinter dem Monitor hängen am Mainboard und sind steuerbar; in der Vorschau leuchten sie mit den berechneten Farben. Parallel angeschlossene Leisten zeigen dieselben Farben.</p>
          : <p className="mut sm">In der Vorschau leuchtet der Monitor deshalb nicht. LED-Leisten hinter dem Monitor richtest du unter „Geräte“ ein.</p>}
      </div>
    </aside>
  );
}

/** Helligkeit je Gerät: wirkt auf die Ausgabe zusätzlich zur Szene (Szenen bleiben unverändert). */
function DeviceBrightness({ st, id }: { st: AmbientState; id: string }) {
  const v = Math.round((st.settings.deviceBrightness?.[id] ?? 1) * 100);
  return <Slider label="Helligkeit dieses Geräts" value={v} min={0} max={100} fmt={x => `${x} %`} onChange={x => void ambient.post('/api/ambient/devicebrightness', { deviceId: id, brightness: x / 100 })} />;
}
