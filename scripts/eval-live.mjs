import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const base = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const QUERIES = [
  ['fashion', 'fashion'], ['boys clothes', 'fashion/boys'], ['girls dresses', 'fashion/girls/dresses'],
  ['men tops', 'fashion/men/tops'], ['women dresses', 'fashion/women/dresses'],
  ['boys t-shirts', 'fashion/boys/tops'], ['warm jacket for a 10-year-old boy under ₹2000', 'fashion/boys/outerwear'],
  ...Array.from({ length: 43 }, (_, i) => {
    const branches = ['men', 'women', 'boys', 'girls'];
    const leaves = ['tops', 'bottoms', 'outerwear', 'footwear', 'accessories'];
    const b = branches[i % 4], l = leaves[i % 5];
    return [`${b} ${l}`, `fashion/${b}/${l}`];
  }),
];

async function main() {
  const rows = [];
  for (const [query, want] of QUERIES) {
    let hits = [];
    try {
      const res = await fetch(`${base}/api/products?q=${encodeURIComponent(query)}&limit=10`, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      hits = body.products || body.results || body.data || [];
    } catch (error) {
      const note = `# Live search eval\n\nUnverified: ${base}/api/products unreachable (${error.message}). Run with BASE_URL against a seeded server.\n`;
      fs.writeFileSync(path.join(root, 'docs/eval-live.md'), note);
      console.log(note);
      return;
    }
    const rel = hits.slice(0, 10).map(p => {
      const cp = p.categoryPath || p.category_path || '';
      return cp === want || cp.startsWith(want + '/') ? 1 : 0;
    });
    const recall = rel.reduce((a, b) => a + b, 0) / Math.max(1, Math.min(10, rel.length || 10));
    const first = rel.indexOf(1);
    rows.push({ query, want, recall, rr: first === -1 ? 0 : 1 / (first + 1) });
  }
  const avg = k => rows.reduce((s, r) => s + r[k], 0) / rows.length;
  const md = `# Live search eval\n\nBase: ${base} · Queries: ${rows.length}\n\n| Metric | Value |\n|---|---|\n| Recall@10 | ${avg('recall').toFixed(3)} |\n| MRR | ${avg('rr').toFixed(3)} |\n\n` +
    rows.map(r => `- ${r.query} → ${r.want}: recall ${r.recall.toFixed(2)}`).join('\n') + '\n';
  fs.writeFileSync(path.join(root, 'docs/eval-live.md'), md);
  console.log(md);
}
main();
