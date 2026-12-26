// A stand-in for ccache, a shell script: it runs the compiler it is given and
// writes the settings and arguments it got, one line each time, to a log. For
// tests/build-cache.test.mjs, and installed in a flow's workspace, so building
// there downloads nothing.
import fs from 'node:fs';
import path from 'node:path';

const pinned = JSON.parse(fs.readFileSync(new URL('../../src/ccache-builds.json', import.meta.url), 'utf8'));

export const fakeCcache = (log) => `#!/bin/sh
case "$1" in
  --version) echo "ccache version ${pinned.version}"; exit 0 ;;
  --dir)
    echo "$*" >> '${log}'
    if [ "$3" = --clear ]; then rm -rf "$2"
    elif [ -d "$2" ]; then printf 'cache_miss\\t1\\ncache_size_kibibyte\\t5120\\ndirect_cache_hit\\t2\\npreprocessed_cache_hit\\t1\\n'; fi
    exit 0 ;;
esac
echo "$*" >> '${log}'
while true; do
  case "$1" in
    cache_dir=*) mkdir -p "\${1#cache_dir=}"; shift ;;
    *=*) shift ;;
    *) break ;;
  esac
done
exec "$@"
`;

// Installed in a studio's folder as build-cache.ts installs the real one. Not
// on Windows, where a script cannot stand in for ccache.exe. The log's path.
export const installFakeCcache = (studio) => {
  const log = path.join(studio, 'ccache.log');
  const build = pinned.builds[`${process.platform}-${process.arch}`];
  if (!build || process.platform === 'win32') return log;
  const folder = path.join(studio, 'ccache', pinned.version);
  const program = path.join(folder, ...build.program.split('/'));
  fs.mkdirSync(path.dirname(program), { recursive: true });
  fs.writeFileSync(program, fakeCcache(log), { mode: 0o755 });
  fs.writeFileSync(path.join(folder, '.installed'), 'stand-in\n');
  return log;
};
