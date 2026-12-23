#!/bin/bash
cd /home/claude/render; mkdir -p full; B=../bvenv/bin/python
$B scene.py id full/id.png --w 1920 --h 960 | grep -E "^OK|Error"
$B scene.py uv full/uv.png --w 1920 --h 960 | grep -E "^OK|Error"
$B scene.py emit full/emit.exr --w 1920 --h 960 --spp 64 | grep -E "^OK|Error"
$B scene.py base full/base.exr --w 1920 --h 960 --spp 96 | grep -E "^OK|Error"
for G in 11 12 13 2 20 30 31 32 33 34 35; do $B scene.py illum:$G full/il$G.exr --w 960 --h 480 --spp 64 | grep -E "^OK|Error"; done
echo ALLDONE
