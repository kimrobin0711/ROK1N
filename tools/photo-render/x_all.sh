#!/bin/bash
# Aufruf: x_all.sh <ordner> <w> <h> <spp>
cd /home/claude/render; B=../bvenv/bin/python; O=$1; mkdir -p $O; R="--w $2 --h $3 --shot xplode"
$B case.py xinfo $O/xinfo.json $R | grep -E "^OK|Error"
GS=$(python3 -c "import json;print(' '.join(g['g'] for g in json.load(open('$O/xinfo.json'))['groups']))")
for g in $GS; do
  [ -f $O/x_$g/studio0001.exr ] || $B case.py x:$g $O/x_$g $R --spp $4 | grep -E "^OK|Error:"
  [ -f $O/xi_$g.exr ] || $B case.py xi:$g $O/xi_$g.exr $R --spp $4 | grep -E "^OK|Error:"
done
echo ALLDONE
