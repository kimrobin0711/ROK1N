#!/bin/bash
# Tastatur-Assets: je Ansicht Grundbild, Tastenlicht, Legendenmaske, ID, Referenz (Regenbogen)
cd /home/claude/render; B=../bvenv/bin/python; SPP=${SPP:-96}
for V in cinematic editor; do mkdir -p kb_$V
  if [ $V = cinematic ]; then R="--w 2400 --h 1100"; else R="--w 2400 --h 1000"; fi
  $B kb_proto.py id kb_$V/id.png $R --shot $V | grep -E "^OK|Error"
  $B kb_proto.py legend kb_$V/legend.png $R --spp 32 --shot $V | grep -E "^OK|Error"
  $B kb_proto.py base kb_$V/base.exr $R --spp $SPP --shot $V | grep -E "^OK|Error"
  $B kb_proto.py keylight kb_$V/keylight.exr $R --spp $SPP --shot $V | grep -E "^OK|Error"
  $B kb_proto.py preview kb_$V/ref.png $R --spp $SPP --shot $V --pal rainbow | grep -E "^OK|Error"
done
echo ALLDONE
