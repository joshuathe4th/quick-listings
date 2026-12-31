#!/bin/sh
# Copy the current development app into live/, the public link. Then commit and merge to main.
set -e
cd "$(dirname "$0")"
rm -rf live
mkdir live
cp -R *.js *.css *.html *.png *.webmanifest assets live/
echo "live/ now matches development ($(grep -o "'v[0-9]*'" sw.js))"
