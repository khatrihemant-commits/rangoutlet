// Pure rules for the read-only live destination gate. No browser or network here.
export const normalize = (s) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

// Every rule must pass for the exact source row to be approved.
export function problemsFor(row, url, evidence) {
  if (evidence.failure) return [evidence.failure];
  const problems = [];
  if (evidence.http !== 200 || evidence.redirected || evidence.finalURL !== url) problems.push('not a direct final HTTP 200');
  if (evidence.canonicals.length !== 1 || evidence.canonicals[0] !== url) problems.push('canonical mismatch');
  if (evidence.visibleH1.length !== 1 || normalize(evidence.visibleH1[0]) !== normalize(row.expectedName)) problems.push('visible identity mismatch; manual review');
  if (!evidence.productSkus.includes(row.expectedSku)) problems.push('expected Product SKU absent');
  if (evidence.notFoundText) problems.push('possible soft 404');
  return problems;
}

export function resultFor(row, url, evidence, attempt) {
  const problems = problemsFor(row, url, evidence);
  return {
    sourcePath: row.sourcePath, url, expectedName: row.expectedName, expectedSku: row.expectedSku,
    ...evidence, attempt, problems, pass: problems.length === 0, approval: 'not_approved',
  };
}

// A later attempt supersedes an earlier one for the same exact source path.
export function finalResults(results) {
  const byPath = new Map();
  for (const r of results) byPath.set(r.sourcePath, r);
  return [...byPath.values()];
}

export function report(final) {
  const failed = final.filter((r) => !r.pass);
  const lines = failed.map((r) => `FAIL ${r.sourcePath} -> ${r.url} (attempt ${r.attempt}): ${r.problems.join('; ')}`);
  return {checked: final.length, failed: failed.length, lines};
}
