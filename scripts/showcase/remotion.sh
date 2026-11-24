#!/bin/sh
# usage: scripts/showcase/remotion.sh <remotion args...>   (runs in Docker; node_modules in volume rsc-video-nm)
cd "$(dirname "$0")/../../showcase/video" || exit 1
MSYS_NO_PATHCONV=1 docker run --rm --ipc=host -v rsc-video-nm:/w/node_modules -v "$(pwd -W 2>/dev/null || pwd):/w" -w /w \
  mcr.microsoft.com/playwright:v1.49.1-noble npx remotion "$@"
