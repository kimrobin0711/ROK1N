#!/bin/bash
# MM700 und G9: alle Pässe für beide Ansichten
cd /home/claude/render; B=../bvenv/bin/python; SPP=${SPP:-64}
for V in cinematic editor; do mkdir -p mm_$V; R="--w 2400 --h 1100 --shot $V"
  $B mm700.py id mm_$V/id.png $R | grep -E "^OK|Error"
  for P in base z0 z1 z2; do $B mm700.py $P mm_$V/$P.exr $R --spp $SPP | grep -E "^OK|Error"; done
done
for V in cinematic back; do mkdir -p g9_$V; R="--w 2400 --h 1000 --shot $V"
  $B g9.py id g9_$V/id.png $R | grep -E "^OK|Error"
  for P in base rear; do $B g9.py $P g9_$V/$P.exr $R --spp $SPP | grep -E "^OK|Error"; done
done
echo ALLDONE
