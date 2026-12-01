cd /data/pa-work/pa-browser/v1/hidden3
for i in 1 2 3 4 5 6 7 8; do node it.mjs > ../tmp3/lit$i.log 2>&1; echo "$i $(tail -1 ../tmp3/lit$i.log) $(grep -cE 'os error 11' ../tmp3/lit$i.log) $(grep -E '^FAIL' ../tmp3/lit$i.log | head -3)"; done
