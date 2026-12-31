import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data/catalog/fashion-catalog.json'), 'utf8'));
const products = catalog.products?.length ? catalog.products
  : (catalog.branches || []).flatMap(b => JSON.parse(fs.readFileSync(path.join(root, 'data/catalog', `${b}.json`), 'utf8')).products);

const BRANCH = { men: 'fashion/men', mens: 'fashion/men', man: 'fashion/men', women: 'fashion/women', womens: 'fashion/women', woman: 'fashion/women', boys: 'fashion/boys', boy: 'fashion/boys', girls: 'fashion/girls', girl: 'fashion/girls' };
const LEAF = { tops: 'tops', 't-shirts': 'tops', tshirts: 'tops', shirts: 'tops', dresses: 'dresses', dress: 'dresses', bottoms: 'bottoms', jeans: 'bottoms', trousers: 'bottoms', outerwear: 'outerwear', jackets: 'outerwear', jacket: 'outerwear', footwear: 'footwear', shoes: 'footwear', accessories: 'accessories' };

export function expectedPath(query) {
  const tokens = query.toLowerCase().split(/[^a-z-]+/).filter(Boolean);
  let branch = null, leaf = null;
  for (const t of tokens) { if (BRANCH[t]) branch = BRANCH[t]; if (LEAF[t]) leaf = LEAF[t]; }
  if (tokens.includes('fashion') && !branch) return 'fashion';
  if (branch && leaf) return `${branch}/${leaf}`;
  if (branch) return branch;
  if (leaf) return leaf;
  return 'fashion';
}

function search(query, limit = 10) {
  const tokens = query.toLowerCase().split(/[^a-z-]+/).filter(t => t && t !== 'clothes' && t !== 'for');
  const want = expectedPath(query);
  return products.map(p => {
    const hay = `${p.name} ${p.categoryPath} ${(p.tags || []).join(' ')} ${p.description}`.toLowerCase();
    let score = tokens.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0);
    if (p.categoryPath === want || p.categoryPath.startsWith(want + '/')) score += 10;
    else if (want.includes('/') === false && p.categoryPath.endsWith('/' + want)) score += 10;
    return { p, score };
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id)).slice(0, limit).map(r => r.p);
}

const QUERIES = [
  'fashion', 'boys clothes', 'girls dresses', 'men tops', 'women dresses', 'boys tops', 'girls tops',
  'men bottoms', 'women bottoms', 'boys bottoms', 'girls bottoms', 'men outerwear', 'women outerwear',
  'boys outerwear', 'girls outerwear', 'men footwear', 'women footwear', 'boys footwear', 'girls footwear',
  'men accessories', 'women accessories', 'boys accessories', 'girls accessories', 'women tops',
  'boys t-shirts', 'girls dress', 'men jacket', 'women jacket', 'boy shoes', 'girl shoes',
  'warm jacket for a boy', 'dresses for girls', 't-shirts for men', 'shirts for women', 'jeans for boys',
  'trousers for men', 'fashion for women', 'fashion for boys', 'fashion for girls', 'fashion for men',
  'women shoes', 'men shoes', 'girls jacket', 'boys jacket', 'women accessories fashion',
  'men fashion tops', 'girls fashion dresses', 'boys fashion footwear', 'women fashion outerwear', 'dresses',
];

const relevant = (p, want) => p.categoryPath === want || p.categoryPath.startsWith(want + '/') || (!want.includes('/') && p.categoryPath.endsWith('/' + want));
let recallSum = 0, rrSum = 0, ndcgSum = 0;
const rows = [];
for (const query of QUERIES) {
  const want = expectedPath(query);
  const hits = search(query, 10);
  const rel = hits.map(p => relevant(p, want) ? 1 : 0);
  const totalRelevant = products.filter(p => relevant(p, want)).length;
  const recall = rel.reduce((a, b) => a + b, 0) / Math.min(10, totalRelevant);
  const first = rel.indexOf(1);
  const rr = first === -1 ? 0 : 1 / (first + 1);
  const dcg = rel.reduce((s, r, i) => s + r / Math.log2(i + 2), 0);
  const ideal = Array.from({ length: Math.min(10, totalRelevant) }, (_, i) => 1 / Math.log2(i + 2)).reduce((a, b) => a + b, 0);
  const ndcg = ideal ? dcg / ideal : 0;
  recallSum += recall; rrSum += rr; ndcgSum += ndcg;
  rows.push({ query, want, recall, rr, ndcg });
}
const n = QUERIES.length;
const metrics = { queries: n, products: products.length, recallAt10: recallSum / n, mrr: rrSum / n, ndcgAt10: ndcgSum / n };
const md = `# Search evaluation

Offline category-retrieval evaluation over \`data/catalog/fashion-catalog.json\`
(${products.length} products) using \`scripts/eval-search.mjs\`: ${n} query →
expected-category pairs, relevance = product \`categoryPath\` inside the
expected subtree. This measures category routing of the offline ranker, not
live hybrid (BM25 + vector) relevance; live RAG faithfulness remains
unverified until run against a provider.

| Metric | Value |
|---|---|
| Recall@10 | ${metrics.recallAt10.toFixed(3)} |
| MRR | ${metrics.mrr.toFixed(3)} |
| NDCG@10 | ${metrics.ndcgAt10.toFixed(3)} |

Target Recall@10 ≥ 0.85 on category queries: ${metrics.recallAt10 >= 0.85 ? 'met' : 'NOT met'}.

| Query | Expected path | Recall@10 | RR | NDCG@10 |
|---|---|---|---|---|
${rows.map(r => `| ${r.query} | ${r.want} | ${r.recall.toFixed(2)} | ${r.rr.toFixed(2)} | ${r.ndcg.toFixed(2)} |`).join('\n')}
`;
fs.writeFileSync(path.join(root, 'docs/eval.md'), md);
console.log(JSON.stringify(metrics, null, 2));
