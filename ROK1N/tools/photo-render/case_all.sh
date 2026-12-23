#!/bin/bash
cd /home/claude/render; B=../bvenv/bin/python; SPP=${SPP:-48}
for V in cinematic editor; do mkdir -p case_$V; R="--w 2200 --h 1210 --shot $V"
  $B case.py id case_$V/id.png $R | grep -E "^OK|Error"
  $B case.py base case_$V/base.exr $R --spp $SPP | grep -E "^OK|Error"
  for F in 0 1 2 3 4 5; do $B case.py f$F case_$V/f$F.exr $R --spp $SPP | grep -E "^OK|Error"; done
done
echo ALLDONE
