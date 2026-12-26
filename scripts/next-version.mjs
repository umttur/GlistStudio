// The version a build of main gets (.github/workflows/release.yml): the next
// release after the last one, and main's commits since it, such as
// 26.2.0-dev.17, which the studio shows as "26.2 Preview 17". Releases are
// numbered by year: the N-th of 2026 is 26.N.0, and a new year's first is
// YY.1.0, so the number always goes up, from the 0.0.x before them too.
// planned, below, names the next release when it should be another.
//   node scripts/next-version.mjs <last release tag, or nothing> <commits since it>

// The release previews lead up to, when it is not the one the date gives. It
// counts until that release or a later one is tagged, so it can stay here; ''
// leaves it to the date.
export const planned = '27.0';

// A release tag, v26.1 or v26.1.0, as major, minor and patch; null if it is none.
export const releaseOf = (tag) => {
  const found = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(String(tag ?? '').trim());
  return found ? { major: Number(found[1]), minor: Number(found[2]), patch: Number(found[3] ?? 0) } : null;
};

const compare = (one, other) => one.major - other.major || one.minor - other.minor || one.patch - other.patch;

export const nextVersion = (lastTag, count, year = new Date().getUTCFullYear(), plan = planned) => {
  const last = releaseOf(lastTag);
  const build = Number(count) || 0;
  const chosen = releaseOf(plan);
  if (chosen && (!last || compare(chosen, last) > 0)) return `${chosen.major}.${chosen.minor}.${chosen.patch}-dev.${build}`;
  // A release named ahead of its year is still followed by a later one.
  const major = Math.max(year % 100, last?.major ?? 0);
  return `${major}.${last?.major === major ? last.minor + 1 : 1}.0-dev.${build}`;
};

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  console.log(nextVersion(process.argv[2] || null, process.argv[3] ?? 0));
}
