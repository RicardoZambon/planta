#!/bin/sh
# Runs the tests, the type check and the build at the same time.
mkdir -p node_modules/.cache
npx vitest run > node_modules/.cache/t.txt 2>&1 & a=$!
npx vue-tsc --noEmit > node_modules/.cache/c.txt 2>&1 & b=$!
(npx vite build && npx vite build -c vite.server.config.ts) > node_modules/.cache/b.txt 2>&1 & c=$!
r=0
wait $a || { r=1; grep -vE '^\s*$' node_modules/.cache/t.txt | tail -40; }
wait $b || { r=1; head -40 node_modules/.cache/c.txt; }
wait $c || { r=1; tail -20 node_modules/.cache/b.txt; }
grep -E 'Tests ' node_modules/.cache/t.txt; grep -E "dist(-server)?/" node_modules/.cache/b.txt
[ $r = 0 ] && echo "all checks pass"
exit $r
