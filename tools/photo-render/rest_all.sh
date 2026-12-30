#!/bin/bash
cd /home/claude/render; B=../bvenv/bin/python
mkdir -p case_editor; R="--w 1760 --h 968 --shot editor"
$B case.py id case_editor/id.png $R | grep -E "^OK|Error"
$B case.py base case_editor/base.exr $R --spp 40 | grep -E "^OK|Error"
for F in 0 1 2 3 4 5; do $B case.py f$F case_editor/f$F.exr $R --spp 24 | grep -E "^OK|Error"; done
mkdir -p desk; R="--w 2400 --h 1108 --shot cinematic"
$B desk2.py id desk/id.png $R | grep -E "^OK|Error"
$B desk2.py uv desk/uv.png $R | grep -E "^OK|Error"
$B desk2.py base desk/base.exr $R --spp 40 | grep -E "^OK|Error"
for P in kb mz0 mz1 mz2 f0 f1 f2 f3 f4 f5; do $B desk2.py $P desk/$P.exr $R --spp 28 | grep -E "^OK|Error"; done
echo ALLDONE
