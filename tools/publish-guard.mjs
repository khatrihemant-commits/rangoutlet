// First step of a publish job: only the current main may reach production.
//
//   node tools/publish-guard.mjs .github/workflows/<publish workflow>.yml
//
// Refuses unless the run is on refs/heads/main and nothing the workflow publishes
// (its `paths` list) has changed on main since this run's commit, so re-running
// an older run, or running it on another branch, cannot put old code live.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

export function triggerPaths(workflow) {
  const m = workflow.match(/^\s*paths:\s*(\[.*\])\s*$/m);
  if (!m) throw Error('The workflow has no single-line paths list');
  return JSON.parse(m[1]);
}
export const pathspecs = paths => paths.map(p => (p.startsWith('!') ? `:(exclude,glob)${p.slice(1)}` : `:(glob)${p}`));

// Returns why publishing must stop, or null.
export function refusal({ref, sha, paths, git}) {
  if (ref !== 'refs/heads/main') return `Publishing runs only from main, not ${ref}.`;
  const head = git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0];
  if (!head) return 'Could not read main.';
  if (head === sha) return null;
  git('fetch', '--no-tags', '--depth=500', 'origin', 'main');
  try { git('merge-base', '--is-ancestor', sha, head); }
  catch { return `${sha} is not in the recent history of main.`; }
  const changed = git('diff', '--name-only', '--no-renames', sha, head, '--', ...pathspecs(paths)).trim();
  return changed
    ? `main has moved on since ${sha.slice(0, 7)} (${changed.split('\n').slice(0, 5).join(', ')}). Run this workflow on main instead.`
    : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...args) => execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']});
  const reason = refusal({
    ref: process.env.GITHUB_REF, sha: process.env.GITHUB_SHA,
    paths: triggerPaths(fs.readFileSync(process.argv[2], 'utf8')), git,
  });
  if (reason) { console.log(`::error title=publish refused::${reason}`); process.exitCode = 1; }
  else console.log('This commit is what main publishes now.');
}
