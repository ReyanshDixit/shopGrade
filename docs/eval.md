# Search evaluation

Offline category-retrieval evaluation over `data/catalog/fashion-catalog.json`
(7200 products) using `scripts/eval-search.mjs`: 50 query →
expected-category pairs, relevance = product `categoryPath` inside the
expected subtree. This measures category routing of the offline ranker, not
live hybrid (BM25 + vector) relevance; live RAG faithfulness remains
unverified until run against a provider.

| Metric | Value |
|---|---|
| Recall@10 | 1.000 |
| MRR | 1.000 |
| NDCG@10 | 1.000 |

Target Recall@10 ≥ 0.85 on category queries: met.

| Query | Expected path | Recall@10 | RR | NDCG@10 |
|---|---|---|---|---|
| fashion | fashion | 1.00 | 1.00 | 1.00 |
| boys clothes | fashion/boys | 1.00 | 1.00 | 1.00 |
| girls dresses | fashion/girls/dresses | 1.00 | 1.00 | 1.00 |
| men tops | fashion/men/tops | 1.00 | 1.00 | 1.00 |
| women dresses | fashion/women/dresses | 1.00 | 1.00 | 1.00 |
| boys tops | fashion/boys/tops | 1.00 | 1.00 | 1.00 |
| girls tops | fashion/girls/tops | 1.00 | 1.00 | 1.00 |
| men bottoms | fashion/men/bottoms | 1.00 | 1.00 | 1.00 |
| women bottoms | fashion/women/bottoms | 1.00 | 1.00 | 1.00 |
| boys bottoms | fashion/boys/bottoms | 1.00 | 1.00 | 1.00 |
| girls bottoms | fashion/girls/bottoms | 1.00 | 1.00 | 1.00 |
| men outerwear | fashion/men/outerwear | 1.00 | 1.00 | 1.00 |
| women outerwear | fashion/women/outerwear | 1.00 | 1.00 | 1.00 |
| boys outerwear | fashion/boys/outerwear | 1.00 | 1.00 | 1.00 |
| girls outerwear | fashion/girls/outerwear | 1.00 | 1.00 | 1.00 |
| men footwear | fashion/men/footwear | 1.00 | 1.00 | 1.00 |
| women footwear | fashion/women/footwear | 1.00 | 1.00 | 1.00 |
| boys footwear | fashion/boys/footwear | 1.00 | 1.00 | 1.00 |
| girls footwear | fashion/girls/footwear | 1.00 | 1.00 | 1.00 |
| men accessories | fashion/men/accessories | 1.00 | 1.00 | 1.00 |
| women accessories | fashion/women/accessories | 1.00 | 1.00 | 1.00 |
| boys accessories | fashion/boys/accessories | 1.00 | 1.00 | 1.00 |
| girls accessories | fashion/girls/accessories | 1.00 | 1.00 | 1.00 |
| women tops | fashion/women/tops | 1.00 | 1.00 | 1.00 |
| boys t-shirts | fashion/boys/tops | 1.00 | 1.00 | 1.00 |
| girls dress | fashion/girls/dresses | 1.00 | 1.00 | 1.00 |
| men jacket | fashion/men/outerwear | 1.00 | 1.00 | 1.00 |
| women jacket | fashion/women/outerwear | 1.00 | 1.00 | 1.00 |
| boy shoes | fashion/boys/footwear | 1.00 | 1.00 | 1.00 |
| girl shoes | fashion/girls/footwear | 1.00 | 1.00 | 1.00 |
| warm jacket for a boy | fashion/boys/outerwear | 1.00 | 1.00 | 1.00 |
| dresses for girls | fashion/girls/dresses | 1.00 | 1.00 | 1.00 |
| t-shirts for men | fashion/men/tops | 1.00 | 1.00 | 1.00 |
| shirts for women | fashion/women/tops | 1.00 | 1.00 | 1.00 |
| jeans for boys | fashion/boys/bottoms | 1.00 | 1.00 | 1.00 |
| trousers for men | fashion/men/bottoms | 1.00 | 1.00 | 1.00 |
| fashion for women | fashion/women | 1.00 | 1.00 | 1.00 |
| fashion for boys | fashion/boys | 1.00 | 1.00 | 1.00 |
| fashion for girls | fashion/girls | 1.00 | 1.00 | 1.00 |
| fashion for men | fashion/men | 1.00 | 1.00 | 1.00 |
| women shoes | fashion/women/footwear | 1.00 | 1.00 | 1.00 |
| men shoes | fashion/men/footwear | 1.00 | 1.00 | 1.00 |
| girls jacket | fashion/girls/outerwear | 1.00 | 1.00 | 1.00 |
| boys jacket | fashion/boys/outerwear | 1.00 | 1.00 | 1.00 |
| women accessories fashion | fashion/women/accessories | 1.00 | 1.00 | 1.00 |
| men fashion tops | fashion/men/tops | 1.00 | 1.00 | 1.00 |
| girls fashion dresses | fashion/girls/dresses | 1.00 | 1.00 | 1.00 |
| boys fashion footwear | fashion/boys/footwear | 1.00 | 1.00 | 1.00 |
| women fashion outerwear | fashion/women/outerwear | 1.00 | 1.00 | 1.00 |
| dresses | dresses | 1.00 | 1.00 | 1.00 |
