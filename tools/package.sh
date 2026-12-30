#!/bin/bash
# Packs the app in the build container and, with "install" or "run", puts it on the TV.
# "store" as the first word packs the store version: without channels and without the Films page.
# The container needs LG's command line tools and a configured device named "tv".
set -e
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
base=$PWD list=$PWD folder=app
[ -f own/channels.js ] && list=$PWD/own # a private channel list, not in Git
if [ "$1" = store ]; then base=$PWD/store list=$PWD/store folder=app-store; shift; fi
id=$(sed -n 's/.*"id": *"\([^"]*\)".*/\1/p' "$base/appinfo.json")
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$base/appinfo.json")
tar -cf - index.html style.css data.js lists.js subtitles.js quality.js app.js fonts icons/icon80.png icons/icon130.png -C "$base" appinfo.json films.js -C "$list" channels.js |
  docker exec -i lgtv-build bash -lc "mkdir -p ~/satch/$folder ~/satch/out && tar -xf - -C ~/satch/$folder && ares-package --no-minify ~/satch/$folder -o ~/satch/out"
if [ "$1" = install ] || [ "$1" = run ]; then
  docker exec lgtv-build bash -lc "ares-install --device tv ~/satch/out/${id}_${version}_all.ipk"
  on_tv=$(docker exec lgtv-build bash -lc 'ares-install --device tv --listfull' | sed -n "/^id : ${id}\$/,/^id : /s/^version : //p" | head -1)
  echo "Version on the TV: $on_tv"
  [ "$on_tv" = "$version" ] || { echo "The TV doesn't have version $version."; exit 1; }
fi
if [ "$1" = run ]; then
  docker exec lgtv-build bash -lc "ares-launch --device tv $id"
fi
