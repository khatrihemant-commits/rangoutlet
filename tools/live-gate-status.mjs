// Read-only summary of the last live destination gate, for operators and tests.
// node tools/live-gate-status.mjs <pattern-routes.jsonl> <checker-results.jsonl>
// Exit 1 means at least one selected row did not pass; the paths are still printed.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {finalResults} from './destination-checks.mjs';

// A row fails when the checker recorded any problem or did not record a pass.
export function rejectedPaths(results) {
  return results.filter((r) => !r.pass || (r.problems || []).length).map((r) => r.sourcePath);
}

export function summarize(input, results) {
  const selected = new Set(input.map((r) => r.sourcePath));
  const rejected = rejectedPaths(results);
  const unknown = rejected.filter((p) => !selected.has(p));
  return {
    selected: selected.size,
    checked: results.length,
    passed: results.filter((r) => r.pass && !(r.problems || []).length).length,
    rejected: rejected.length,
    unknown,
    paths: rejected,
  };
}

const jsonl = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input, results] = process.argv.slice(2);
  if (!input || !results) throw Error('Supply the selected routes JSONL and the checker results JSONL');
  // Keep the newest attempt per source path; earlier attempts are diagnostics.
  const report = summarize(jsonl(input), finalResults(jsonl(results)));
  console.log(JSON.stringify(report, null, 1));
  if (report.unknown.length) throw Error('Gate output contains paths that are not selected routes');
  if (report.rejected) process.exitCode = 1;
}
