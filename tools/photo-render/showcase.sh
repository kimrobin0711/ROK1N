#!/bin/bash
# Showcase-Perspektiven (32:9) des Standardmodells rendern und packen
cd /home/claude/render; B=../bvenv/bin/python; WEB=/home/claude/nexus/web/public/photo/showcase
for S in sc_hero sc_fan_macro sc_gpu sc_aio sc_fans sc_board sc_rad; do
  O=sc/$S; mkdir -p $O; rm -f $O/*.exr; R="--w 2560 --h 720 --shot $S"
  cp /home/claude/fid/fans.json $O/fans.json
  $B case.py id $O/id.png $R | grep -E "^OK|Error"; $B case.py part $O/part.png $R | grep -E "^OK|Error"
  FANS=$(python3 -c "
from PIL import Image; import numpy as np
a=np.array(Image.open('$O/id.png'))[...,0]; v,c=np.unique(a,return_counts=True)
print(' '.join(str(x-10) for x,n in zip(v,c) if 10<=x<=16 and n>400))")
  echo "FANS $S: $FANS"
  $B case.py base $O/base.exr $R --spp 24 | grep -E "^OK|Error"
  for F in $FANS; do $B case.py f$F $O/f$F.exr $R --spp 12 | grep -E "^OK|Error"; done
  $B pack_twin.py $O $WEB/${S#sc_} case | tail -1
  echo "DONE $S"
done
echo ALLDONE
