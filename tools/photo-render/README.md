# Foto-Ansicht neu rendern
Blender als Python-Modul (bpy 4.2, Python 3.11): `python3.11 -m venv bvenv && bvenv/bin/pip install bpy==4.2.0 numpy pillow`.
`./runall.sh` rendert alle Pässe (Grundbild, Leuchtteile, ID-Karte, Bildschirm-UV, Lichtschein je Gruppe) nach `full/`,
`bvenv/bin/python pack.py full/ ../../web/public/photo/desk-v1` erzeugt die Web-Assets (≈ 450 KB).
Schrift für die Tastenbeschriftung: `font.ttf` (DejaVu Sans Bold) in diesen Ordner legen.
