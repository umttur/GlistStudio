import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleanMetric, errorKind, isGlistEngine, isPublishedPlugin } from '../src/metrics.ts';
import { createMetricsSender } from '../src/metrics-sender.ts';
import { githubRemotes } from '../src/repository-head.ts';

// Usage data: only short words and numbers leave, nothing before a yes and
// nothing after a no, in PostHog's batch form with no person profile, kept
// over a failure and a restart. Run with jiti.

const root = mkdtempSync(path.join(tmpdir(), 'gs-metrics-test-'));
const common = { version: '26.2.0', os: 'macOS', cpus: 8 };

// A sender in a folder of its own, whose posts are kept and answered as told.
const senderIn = (name, options = {}) => {
  const folder = path.join(root, name);
  const posts = [];
  const answers = [];
  const sender = createMetricsSender({
    folder, version: '26.2.0', common, host: 'https://posthog.test/', key: 'phc_test', sendEvery: 60 * 60 * 1000,
    post: async (url, body) => { posts.push({ url, body: JSON.parse(body) }); return answers.shift() ?? 'sent'; },
    ...options,
  });
  return { sender, posts, answers, folder, saved: () => JSON.parse(readFileSync(path.join(folder, 'metrics.json'), 'utf8')) };
};

try {
  // What may go: words, numbers, true or false, and lists of words. Never a
  // path, a sentence, an object, or a name of PostHog's own.
  {
    const clean = cleanMetric('build', {
      outcome: 'succeeded', build_ms: 1234, fresh: true, plugins: ['gipImGui', 'gipSQLite'], generator: 'MinGW Makefiles',
      project: '/Users/ada/dev/glist/myglistapps/Secret', windows: 'C:\\dev\\glist', mail: 'ada@example.com', long: 'x'.repeat(65),
      message: 'Build failed: cannot find -lfoo, see the log', nested: { a: 1 }, nan: Number.NaN, list: ['ok', '/no'],
      $process_person_profile: true, 'bad key': 'x',
    });
    assert.deepEqual(clean, {
      event: 'build',
      properties: { outcome: 'succeeded', build_ms: 1234, fresh: true, plugins: ['gipImGui', 'gipSQLite'], generator: 'MinGW Makefiles' },
    });
    assert.equal(cleanMetric('Build Started', {}), null, 'event names are lowercase words');
    assert.equal(cleanMetric('../x', {}), null);
    assert.deepEqual(cleanMetric('studio_started', null), { event: 'studio_started', properties: {} });
  }

  // Plugins are named only when published; the engine is GlistEngine's own or a fork that keeps it as a remote.
  {
    assert.equal(isPublishedPlugin('gipImGui', ['GlistPlugins/gipImGui']), true);
    assert.equal(isPublishedPlugin('gipImGui', ['ada/gipImGui', 'glistplugins/gipimgui']), true, 'a fork with upstream');
    assert.equal(isPublishedPlugin('gipSecret', ['ada/gipSecret']), false);
    assert.equal(isPublishedPlugin('gipSecret', ['GlistPlugins/gipImGui']), false, 'another plugin\'s remote');
    assert.equal(isPublishedPlugin('OpenWhiz', ['aitial/OpenWhiz']), true);
    assert.equal(isPublishedPlugin('gipOther', ['aitial/OpenWhiz']), false);
    assert.equal(isPublishedPlugin('gipImGui', []), false, 'not a checkout');
    assert.equal(isGlistEngine(['ada/GlistEngine', 'GlistEngine/GlistEngine']), true);
    assert.equal(isGlistEngine(['ada/GlistEngine']), false);
  }

  // An error's kind, never its message.
  {
    assert.equal(errorKind(new TypeError('cannot read /Users/ada/x')), 'TypeError');
    assert.equal(errorKind({ message: 'x', stack: 'RangeError: too far\n    at f (/a.js:1:1)' }), 'RangeError');
    assert.equal(errorKind('a string'), 'unknown');
    assert.equal(errorKind({ name: 'has spaces in it' }), 'unknown');
  }

  // The remotes of a checkout, as GitHub repositories, from its config.
  {
    const plugin = path.join(root, 'checkout');
    mkdirSync(path.join(plugin, '.git'), { recursive: true });
    writeFileSync(path.join(plugin, '.git', 'config'), [
      '[core]', '\tbare = false',
      '[remote "origin"]', '\turl = git@github.com:ada/gipImGui.git', '\tfetch = +refs/heads/*:refs/remotes/origin/*',
      '[remote "upstream"]', '\turl = https://github.com/GlistPlugins/gipImGui', '[remote "mine"]', '\turl = /srv/git/gipImGui.git', '',
    ].join('\n'));
    assert.deepEqual(await githubRemotes(plugin), ['ada/gipImGui', 'GlistPlugins/gipImGui']);
    assert.deepEqual(await githubRemotes(path.join(root, 'nothing')), []);
  }

  // Without a key nothing is asked, kept or sent.
  {
    const { sender, posts, folder } = senderIn('no-key', { key: '' });
    assert.equal(sender.choice(), null);
    sender.record('studio_started', {});
    assert.equal(sender.setShare(true), null);
    await sender.send();
    assert.equal(posts.length, 0);
    assert.equal(existsSync(folder), false, 'no file written');
  }

  // The first window to hear the choice unanswered asks; what was recorded
  // meanwhile goes after a yes, as one batch in PostHog's form.
  {
    const { sender, posts, saved } = senderIn('yes');
    assert.deepEqual(sender.choice(), { share: null, ask: true });
    assert.deepEqual(sender.choice(), { share: null, ask: false }, 'one window asks');
    sender.record('studio_started', { startup_ms: 812, path: '/Users/ada' });
    await sender.send();
    assert.equal(posts.length, 0, 'nothing before the answer');
    assert.deepEqual(sender.setShare(true), { share: true, ask: false });
    await sender.send();
    assert.equal(posts.length, 1);
    const { url, body } = posts[0];
    assert.equal(url, 'https://posthog.test/batch/');
    assert.equal(body.api_key, 'phc_test');
    assert.equal(body.batch.length, 1);
    const [event] = body.batch;
    const { id } = saved();
    assert.equal(saved().share, true);
    assert.match(id, /^[\w-]{8,64}$/);
    assert.equal(event.event, 'studio_started');
    assert.equal(event.distinct_id, id);
    assert.match(event.uuid, /^[0-9a-f-]{36}$/);
    assert.ok(!Number.isNaN(Date.parse(event.timestamp)));
    const { session, ...rest } = event.properties;
    assert.match(session, /^[0-9a-f-]{36}$/);
    assert.deepEqual(rest, { ...common, startup_ms: 812, $process_person_profile: false, $geoip_disable: true });
    await sender.send();
    assert.equal(posts.length, 1, 'sent once');
  }

  // A no drops what waited, forgets the id, and keeps nothing after.
  {
    const { sender, posts, saved, folder } = senderIn('no');
    sender.record('studio_started', {});
    sender.countCall('buildProject', 10);
    assert.deepEqual(sender.setShare(false), { share: false, ask: false });
    sender.record('build', { outcome: 'succeeded' });
    sender.save();
    await sender.send();
    assert.equal(posts.length, 0);
    assert.deepEqual(saved(), { share: false });
    assert.equal(existsSync(path.join(folder, 'metrics-queue.json')), false);
    // And a later yes starts afresh, with a new id.
    sender.setShare(true);
    sender.record('build', { outcome: 'succeeded' });
    await sender.send();
    assert.deepEqual(posts.map((post) => post.body.batch.map((entry) => entry.event)), [['build']]);
    assert.ok(saved().id);
  }

  // A failure keeps events for the next try; an answer PostHog will never take drops them.
  {
    const { sender, posts, answers } = senderIn('failures');
    sender.setShare(true);
    answers.push('failed', 'sent', 'refused');
    sender.record('build', { outcome: 'succeeded' });
    await sender.send();
    sender.record('build', { outcome: 'build_failed' });
    await sender.send();
    assert.equal(posts[1].body.batch.length, 2, 'sent again with the next');
    assert.equal(posts[1].body.batch[0].uuid, posts[0].body.batch[0].uuid, 'the same event, which PostHog keeps once');
    sender.record('build', {});
    await sender.send();
    await sender.send();
    assert.equal(posts.length, 3, 'refused, then dropped');
  }

  // At most a hundred a batch, the rest after.
  {
    const { sender, posts } = senderIn('batches');
    sender.setShare(true);
    for (let index = 0; index < 150; index += 1) sender.record('build', { index });
    await sender.send();
    await sender.send();
    assert.deepEqual(posts.map((post) => post.body.batch.length), [100, 50]);
    assert.equal(posts[1].body.batch[0].properties.index, 100, 'oldest first');
  }

  // Calls are counted by method into one event; one slow that should not be is an event of its own.
  {
    const { sender, posts } = senderIn('calls');
    sender.setShare(true);
    sender.countCall('readFile', 5);
    sender.countCall('readFile', 7);
    sender.countCall('listDirectory', 3000);
    sender.countCall('buildProject', 90000);
    sender.save();
    // Saved for the next start, which sends it.
    assert.equal(posts.length, 0);
    const next = senderIn('calls');
    next.sender.start();
    await next.sender.send();
    next.sender.save();
    const events = next.posts.flatMap((post) => post.body.batch);
    assert.deepEqual(events.map((entry) => entry.event), ['slow_call', 'usage']);
    assert.equal(events[0].properties.method, 'listDirectory');
    assert.equal(events[0].properties.milliseconds, 3000);
    const { readFile, listDirectory, buildProject, minutes } = events[1].properties;
    assert.deepEqual({ readFile, listDirectory, buildProject, minutes }, { readFile: 2, listDirectory: 1, buildProject: 1, minutes: 0 });
  }

  // Events left at quit go at the next start, once; the version before an update is told once.
  {
    const first = senderIn('restart');
    first.sender.setShare(true);
    first.answers.push('failed');
    first.sender.record('build', { outcome: 'succeeded' });
    await first.sender.send();
    first.sender.save();
    const queued = path.join(first.folder, 'metrics-queue.json');
    assert.equal(JSON.parse(readFileSync(queued, 'utf8')).length, 1);
    const id = first.saved().id;

    const second = senderIn('restart', { version: '26.3.0', common: { ...common, version: '26.3.0' } });
    assert.equal(second.sender.previousVersion, '26.2.0');
    assert.equal(second.saved().version, '26.3.0');
    assert.equal(second.saved().id, id, 'the same install');
    second.sender.start();
    assert.equal(existsSync(queued), false);
    await second.sender.send();
    second.sender.save();
    const [event] = second.posts[0].body.batch;
    assert.equal(event.uuid, first.posts[0].body.batch[0].uuid);
    assert.equal(event.properties.version, '26.2.0', 'as it was when it happened');
    assert.equal(senderIn('restart', { version: '26.3.0' }).sender.previousVersion, null, 'told once');
  }

  // A file someone edited, or a broken one, is no answer.
  {
    const folder = path.join(root, 'broken');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'metrics.json'), '{ "share": "yes", "id": "../../x" }');
    assert.deepEqual(senderIn('broken').sender.choice(), { share: null, ask: true });
    writeFileSync(path.join(folder, 'metrics.json'), 'not json');
    assert.deepEqual(senderIn('broken').sender.choice(), { share: null, ask: true });
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log('Metrics tests passed.');
