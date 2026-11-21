// Sharding keeps a release seed within tens, not thousands, of KV writes.
export const buckets = 64;
export function bucket(path) {
  let hash = 2166136261;
  for (let i=0;i<path.length;i++) hash = Math.imul(hash ^ path.charCodeAt(i),16777619);
  return (hash >>> 0) % buckets;
}
export const pieces = ['any','saree','outfit','wrap','accessory'];
export const palettes = ['any','warm','cool','neutral'];
export const budgets = ['any','50','100','200'];
export function quizPath(params) {
  const p=params.get('piece'), a=params.get('palette'), b=params.get('budget');
  return pieces.includes(p)&&palettes.includes(a)&&budgets.includes(b)?`/quiz?piece=${p}&palette=${a}&budget=${b}`:'/quiz';
}
