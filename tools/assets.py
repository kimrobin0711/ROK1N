#!/usr/bin/env python3
"""Asset-Versionierung: schreibt web/public/photo/assets.json – Modellstand je Paket und Prüfsumme der Dateien.
Aufruf: python tools/assets.py <modellstand> [paket=stand ...]  (Pakete ohne Angabe behalten ihren bisherigen Stand)"""
import hashlib, json, os, sys, datetime
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web', 'public', 'photo')
PKGS = {'rt/case-v1': 'Echtzeit-3D', 'rt/desk-v1': 'Arbeitsplatz Echtzeit-3D', 'case-v1/cinematic': 'Foto Cinematic', 'case-v1/editor': 'Foto Innenansicht', 'case-v1/explode': 'Explosionsansicht',
        'desk-v2/cinematic': 'Arbeitsplatz (Foto)', 'showcase': 'Showcase-Nahaufnahmen', 'var-compact': 'Variante Kompakt', 'var-tower': 'Variante Tower'}
path = os.path.join(ROOT, 'assets.json'); old = json.load(open(path)) if os.path.exists(path) else {'packages': {}}
model = sys.argv[1]; over = dict(a.split('=', 1) for a in sys.argv[2:])
out = {'model': model, 'generated': datetime.date.today().isoformat(), 'packages': {}}
for p, label in PKGS.items():
    d = os.path.join(ROOT, p)
    if not os.path.isdir(d): continue
    h = hashlib.sha256()
    for r, _, fs in sorted(os.walk(d)):
        for f in sorted(fs): h.update(f.encode()); h.update(open(os.path.join(r, f), 'rb').read())
    prev = old.get('packages', {}).get(p, {})
    out['packages'][p] = {'label': label, 'model': over.get(p, prev.get('model', model)), 'sha': h.hexdigest()[:12]}
json.dump(out, open(path, 'w'), ensure_ascii=False, indent=1); print('OK', path, {k: v['model'] for k, v in out['packages'].items()})
