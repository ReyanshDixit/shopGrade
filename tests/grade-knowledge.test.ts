import { describe, expect, it } from "vitest";
import {
  APPROVED_PUBLIC_POLICY_SLUGS,
  DEFAULT_CHUNK_MAX_CHARS,
  KNOWLEDGE_CONTRACT_VERSION,
  buildKnowledgeChunks,
  buildKnowledgeContextFromResult,
  chunkPolicyDoc,
  clearKnowledgeIndexCache,
  excerptForKnowledgeHit,
  filterAuthorizedChunks,
  knowledgeCacheKey,
  knowledgeIndexVersion,
  loadApprovedKnowledgeChunks,
  resolveVersionConflicts,
  retrieveKnowledge,
  splitQuerySteps,
  splitSectionText,
  type KnowledgeDocInput,
} from "@/lib/ai/grade/knowledge";

function doc(overrides: Partial<KnowledgeDocInput> = {}): KnowledgeDocInput {
  return {
    slug: "sample",
    title: "Sample Policy",
    category: "Policies",
    aliases: [],
    updatedAt: "2026-01-01",
    version: "2026-01-01",
    audience: "public",
    approvalStatus: "approved",
    owner: "owner@example.test",
    effectiveDate: "2026-01-01",
    sourceEvidence: "docs/test.md",
    citationUrl: "/policies/sample",
    sections: [
      { slug: "timelines", heading: "Refund timelines", plainText: "Refunds take 5 business days after approval." },
      { slug: "fees", heading: "Return pickup fees", plainText: "Pickup fee is ₹99 for change of mind." },
    ],
    ...overrides,
  };
}

describe("policy knowledge ingestion contract", () => {
  it("chunks sections deterministically with stable ids, hashes and provenance", () => {
    const first = buildKnowledgeChunks([doc()]);
    const second = buildKnowledgeChunks([doc()]);
    expect(first).toEqual(second);
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({
      docId: "SG-POL-SAMPLE",
      slug: "sample",
      sectionId: "timelines",
      sectionHeading: "Refund timelines",
      version: "2026-01-01",
      approvalStatus: "approved",
      audience: "public",
      citationUrl: "/policies/sample#timelines",
      provenance: "docs/test.md",
    });
    expect(first[0]!.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first[0]!.chunkId).toBe("SG-POL-SAMPLE::timelines");
  });

  it("changes the content hash when text or version changes", () => {
    const base = chunkPolicyDoc(doc())[0]!;
    const changedText = chunkPolicyDoc(
      doc({
        sections: [
          { slug: "timelines", heading: "Refund timelines", plainText: "Refunds take 9 business days after approval." },
        ],
      }),
    )[0]!;
    const changedVersion = chunkPolicyDoc(doc({ version: "2026-06-01" }))[0]!;
    expect(changedText.contentHash).not.toBe(base.contentHash);
    expect(changedVersion.contentHash).not.toBe(base.contentHash);
    expect(changedVersion.chunkId).toBe(base.chunkId);
  });

  it("splits long sections into overlapping bounded windows", () => {
    const sentence = "ShopGrade inspects returned items within two business days of receipt. ";
    const longText = sentence.repeat(60);
    const parts = splitSectionText(longText, 1_400, 120);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(1_400);
      expect(part.length).toBeGreaterThan(0);
    }
    // Consecutive windows overlap so a passage cut at the edge is still intact.
    for (let index = 1; index < parts.length; index += 1) {
      const needle = parts[index - 1]!.slice(-45, -15);
      expect(parts[index]!.includes(needle)).toBe(true);
    }
    expect(splitSectionText("   ")).toEqual([]);
    expect(splitSectionText("short text")).toEqual(["short text"]);
    const chunked = chunkPolicyDoc(
      doc({ sections: [{ slug: "long", heading: "Long", plainText: longText }] }),
      { maxChars: 900, overlapChars: 80 },
    );
    expect(chunked.length).toBeGreaterThan(3);
    expect(chunked.map((chunk) => chunk.part)).toEqual(chunked.map((_, index) => index + 1));
    for (const chunk of chunked) expect(chunk.text.length).toBeLessThanOrEqual(900);
    expect(chunked[1]!.chunkId).toBe("SG-POL-SAMPLE::long::part-2");
    expect(DEFAULT_CHUNK_MAX_CHARS).toBe(1_400);
  });

  it("treats unapproved or non-allowlisted documents as drafts", () => {
    const chunks = buildKnowledgeChunks([
      doc({ slug: "sample", approvalStatus: "" }), // not on the allowlist
      doc({ slug: "refund", approvalStatus: "" }), // baseline allowlisted public
      doc({ slug: "refund", approvalStatus: "draft" }),
    ]);
    expect(chunks.slice(0, 2).every((chunk) => chunk.approvalStatus === "draft")).toBe(true);
    expect(chunks.slice(2, 4).every((chunk) => chunk.approvalStatus === "approved")).toBe(true);
    expect(chunks.slice(4).every((chunk) => chunk.approvalStatus === "draft")).toBe(true);
  });

  it("filters ACLs before scoring: drafts, internal, deprecated and future docs never leak", () => {
    const chunks = buildKnowledgeChunks([
      doc({ slug: "public-ok" }),
      doc({ slug: "draft-doc", approvalStatus: "draft" }),
      doc({ slug: "deprecated-doc", approvalStatus: "deprecated" }),
      doc({ slug: "internal-doc", audience: "internal", approvalStatus: "approved" }),
      doc({ slug: "future-doc", effectiveDate: "2099-01-01" }),
    ]);
    // Give every document identical content so only the ACL can separate them.
    const identical = chunks.map((chunk) => ({
      ...chunk,
      text: "Refund timelines take 5 business days for every customer request.",
    }));
    const publicResult = retrieveKnowledge(identical, "How long does a refund take?", {
      now: "2026-12-31",
    });
    expect(publicResult.hits.length).toBeGreaterThan(0);
    expect(publicResult.hits.every((hit) => hit.chunk.slug === "public-ok")).toBe(true);

    const adminOnly = filterAuthorizedChunks(identical, {
      now: "2026-12-31",
      roles: ["ADMIN"],
      includeInternal: true,
    });
    expect(new Set(adminOnly.map((chunk) => chunk.slug))).toEqual(
      new Set(["public-ok", "internal-doc"]),
    );

    const internalWithoutRole = retrieveKnowledge(identical, "refund timelines", {
      now: "2026-12-31",
      includeInternal: true,
      roles: ["CUSTOMER"],
    });
    expect(internalWithoutRole.hits.every((hit) => hit.chunk.slug === "public-ok")).toBe(true);
  });

  it("abstains on empty, gibberish and off-domain queries instead of guessing", () => {
    const chunks = buildKnowledgeChunks([doc()]);
    for (const query of ["", "the and of", "zxqv plork wibble", "who won the 2026 cricket world cup"]) {
      const result = retrieveKnowledge(chunks, query);
      expect(result.abstained).toBe(true);
      expect(result.hits).toEqual([]);
      expect(result.reason).toBe("no_results");
    }
  });

  it("abstains when all chunks are filtered out by the ACL", () => {
    const chunks = buildKnowledgeChunks([doc({ approvalStatus: "draft" })]);
    const result = retrieveKnowledge(chunks, "How long does a refund take?");
    expect(result.abstained).toBe(true);
    expect(result.reason).toBe("no_results");
    expect(result.candidateCount).toBe(0);
  });

  it("bounds results to top-k and records a versioned contract descriptor", () => {
    const chunks = loadApprovedKnowledgeChunks();
    const result = retrieveKnowledge(chunks, "How long does a refund take?", { limit: 99 });
    expect(result.hits.length).toBeLessThanOrEqual(5);
    expect(result.contractVersion).toBe(KNOWLEDGE_CONTRACT_VERSION);
    expect(result.indexVersion).toBe(knowledgeIndexVersion(chunks));
    expect(result.backend).toBe("lexical");
    expect(result.hits[0]!.chunk.slug).toBe("refund");
    expect(result.hits[0]!.chunk.sectionHeading).toMatch(/Refund timelines/);
    expect(result.hits[0]!.score).toBeGreaterThanOrEqual(0.2);
  });

  it("resolves versioned duplicates to the latest effective version and abstains on ties", () => {
    const older = buildKnowledgeChunks([
      doc({
        slug: "refund",
        version: "2026-01-01",
        effectiveDate: "2026-01-01",
        updatedAt: "2026-01-01",
        sections: [{ slug: "timelines", heading: "Refund timelines", plainText: "Refund takes 3 days." }],
      }),
    ]);
    const newer = buildKnowledgeChunks([
      doc({
        slug: "refund",
        version: "2026-06-01",
        effectiveDate: "2026-06-01",
        updatedAt: "2026-06-01",
        sections: [{ slug: "timelines", heading: "Refund timelines", plainText: "Refund takes 5 days." }],
      }),
    ]);
    const conflicting = buildKnowledgeChunks([
      doc({
        slug: "refund",
        version: "2026-07-01",
        effectiveDate: "2026-06-01",
        updatedAt: "2026-07-01",
        sections: [{ slug: "timelines", heading: "Refund timelines", plainText: "Refund takes 9 days." }],
      }),
    ]);
    const resolved = retrieveKnowledge([...older, ...newer], "How long does a refund take?");
    expect(resolved.abstained).toBe(false);
    expect(resolved.hits).toHaveLength(1);
    expect(resolved.hits[0]!.chunk.version).toBe("2026-06-01");
    expect(resolved.hits[0]!.chunk.text).toContain("5 days");

    const tie = retrieveKnowledge([...newer, ...conflicting], "How long does a refund take?");
    expect(tie.abstained).toBe(true);
    expect(tie.reason).toBe("version_conflict");
    expect(tie.hits).toEqual([]);

    const direct = resolveVersionConflicts([
      {
        chunk: newer[0]!,
        score: 0.8,
        lexicalScore: 0.8,
        semanticScore: null,
        matchedBaseTokens: ["refund"],
      },
      {
        chunk: conflicting[0]!,
        score: 0.7,
        lexicalScore: 0.7,
        semanticScore: null,
        matchedBaseTokens: ["refund"],
      },
    ]);
    expect(direct.conflict).toBe(true);
  });

  it("splits multi-aspect questions into at most two retrieval steps", () => {
    expect(splitQuerySteps("How long does a refund take?")).toEqual(["How long does a refund take?"]);
    const split = splitQuerySteps("What is the refund timeline and how long does delivery take?");
    expect(split.length).toBeLessThanOrEqual(2);
    expect(split.length).toBeGreaterThan(1);
    const result = retrieveKnowledge(
      loadApprovedKnowledgeChunks(),
      "What is the refund timeline and how long does delivery take?",
      { limit: 2 },
    );
    expect(result.hits.map((hit) => hit.chunk.slug)).toEqual(expect.arrayContaining(["refund", "shipping"]));
    expect(result.hits.length).toBeLessThanOrEqual(2);
    expect(retrieveKnowledge(loadApprovedKnowledgeChunks(), "What is the refund timeline and how long does delivery take?", { limit: 2, maxSteps: 1 }).hits.length).toBeLessThanOrEqual(2);
  });

  it("produces bounded context excerpts with explicit versioned citations", () => {
    const chunks = loadApprovedKnowledgeChunks();
    const result = retrieveKnowledge(chunks, "How long does a refund take?", { limit: 2 });
    const context = buildKnowledgeContextFromResult(result, "How long does a refund take?");
    expect(context.abstained).toBe(false);
    expect(context.citations).toEqual(result.hits);
    expect(context.context).toContain(`v${result.hits[0]!.chunk.version}`);
    expect(result.hits[0]!.chunk.version).toBe("2027-01-01");
    expect(context.context).toContain("(citation: /policies/refund#refund-timelines");
    expect(context.context).toContain("hash:");
    expect(context.context).toContain("5–7 business days");
    expect(context.context.length).toBeLessThan(2_400);
    for (const hit of result.hits) {
      const excerpt = excerptForKnowledgeHit(hit, "How long does a refund take?");
      expect(excerpt.length).toBeLessThanOrEqual(280);
    }
  });

  it("scopes cache keys by contract, index version, scope and normalized query", () => {
    const chunks = loadApprovedKnowledgeChunks();
    const version = knowledgeIndexVersion(chunks);
    expect(knowledgeCacheKey("How long does a refund take?", version)).toBe(
      knowledgeCacheKey("  how long does a REFUND take? ", version),
    );
    expect(knowledgeCacheKey("refund", version)).not.toBe(knowledgeCacheKey("refund", "other-version"));
    expect(knowledgeCacheKey("refund", version, "public")).toContain(":public:");
    expect(knowledgeCacheKey("refund", version, "internal")).not.toBe(
      knowledgeCacheKey("refund", version, "public"),
    );
  });
});

describe("approved policy corpus retrieval quality", () => {
  const chunks = loadApprovedKnowledgeChunks();

  it("only indexes approved public sections with provenance and citations", () => {
    expect(chunks.length).toBeGreaterThan(80);
    for (const chunk of chunks) {
      expect(chunk.approvalStatus).toBe("approved");
      expect(chunk.audience).toBe("public");
      expect(chunk.citationUrl).toMatch(/^\/policies\/[a-z-]+#[a-z0-9-]+$/);
      expect(chunk.provenance).toBe(`content/policies/${chunk.slug}.md`);
      expect(chunk.text.length).toBeGreaterThan(0);
      expect(chunk.text.length).toBeLessThanOrEqual(DEFAULT_CHUNK_MAX_CHARS);
      expect(APPROVED_PUBLIC_POLICY_SLUGS).toContain(chunk.slug);
    }
    clearKnowledgeIndexCache();
    expect(loadApprovedKnowledgeChunks()).toEqual(chunks);
  });

  const golden: { id: string; query: string; slug: string; oracle: RegExp }[] = [
    { id: "refund-timeline", query: "How long does a refund take?", slug: "refund", oracle: /5–7 business days/i },
    { id: "refund-timeline-after-inspection", query: "How long does a refund take after inspection?", slug: "refund", oracle: /5–7 business days/i },
    { id: "refund-not-available", query: "When is a refund not available?", slug: "refund", oracle: /outside the 7-day return window/i },
    { id: "refund-hinglish", query: "paisa wapas kab milega refund", slug: "refund", oracle: /5–7 business days/i },
    { id: "delivery-timeline", query: "How long does delivery take?", slug: "shipping", oracle: /business days/i },
    { id: "delivery-hinglish", query: "delivery kitne din me hoti hai", slug: "shipping", oracle: /business days/i },
    { id: "delivery-fee", query: "What is the delivery fee?", slug: "shipping", oracle: /₹79|₹999|free/i },
    { id: "return-window", query: "What is the return window?", slug: "returns", oracle: /7 calendar days/i },
    { id: "non-returnable", query: "Which items are not returnable?", slug: "returns", oracle: /not returnable/i },
    { id: "damaged-item", query: "How do I return a damaged item?", slug: "returns", oracle: /damaged|wrong|missing/i },
    { id: "pickup-fee", query: "What is the pickup fee for change of mind return?", slug: "returns", oracle: /₹99|pickup fee/i },
    { id: "exchange-size", query: "Can I exchange a size?", slug: "returns", oracle: /size exchange|7 days/i },
    { id: "cancel-after-dispatch", query: "Can I cancel my order after dispatch?", slug: "cancellation", oracle: /before dispatch/i },
    { id: "cancel-fee", query: "Is there a cancellation fee?", slug: "cancellation", oracle: /cancellation is free/i },
    { id: "upi", query: "Do you accept UPI payments?", slug: "payments", oracle: /UPI/i },
    { id: "cod", query: "Is cash on delivery available?", slug: "payments", oracle: /Cash on Delivery|cod/i },
    { id: "payment-methods", query: "What payment methods do you accept?", slug: "payments", oracle: /Card|UPI/i },
    { id: "password-reset", query: "How do I reset my password?", slug: "account", oracle: /password/i },
    { id: "delete-account", query: "How do I delete my account?", slug: "account", oracle: /delete/i },
    { id: "email-verification", query: "How long does email verification last?", slug: "account", oracle: /24 hours/i },
    { id: "cookies", query: "What cookies do you use?", slug: "cookies", oracle: /cookie/i },
    { id: "warranty", query: "What warranty do electronics have?", slug: "warranty", oracle: /6-month limited warranty/i },
    { id: "warranty-claim", query: "What is the warranty claim process?", slug: "warranty", oracle: /support@shopgrade\.example|2–3 business days/i },
    { id: "privacy-data", query: "What data do you collect?", slug: "privacy", oracle: /Account data|Order and delivery data/i },
    { id: "support-contact", query: "How do I contact support?", slug: "faq", oracle: /support|contact/i },
  ];

  it("meets top-1 slug and oracle thresholds on the frozen policy golden set", () => {
    let slugHits = 0;
    let oracleHits = 0;
    let mrr = 0;
    const misses: string[] = [];
    for (const testCase of golden) {
      const result = retrieveKnowledge(chunks, testCase.query, { limit: 3 });
      const rank = result.hits.findIndex((hit) => hit.chunk.slug === testCase.slug);
      if (rank === 0) slugHits += 1;
      if (rank >= 0) mrr += 1 / (rank + 1);
      const top = result.hits[0];
      const topExcerpt = top ? excerptForKnowledgeHit(top, testCase.query) : "";
      const oracleOk = Boolean(top && top.chunk.slug === testCase.slug && testCase.oracle.test(top.chunk.text));
      if (oracleOk) oracleHits += 1;
      else misses.push(`${testCase.id}: top=${top ? `${top.chunk.slug}::${top.chunk.sectionHeading}` : "ABSTAIN"} excerpt=${topExcerpt.slice(0, 80)}`);
    }
    const total = golden.length;
    if (misses.length > 0) console.log("Golden misses:\n" + misses.join("\n"));
    expect(slugHits / total).toBeGreaterThanOrEqual(0.96);
    expect(oracleHits / total).toBeGreaterThanOrEqual(0.96);
    expect(mrr / total).toBeGreaterThanOrEqual(0.97);
  });

  it("abstains on questions with no support in the approved corpus", () => {
    for (const query of [
      "who won the 2026 cricket world cup",
      "zxqv plork wibble",
      "What is ShopGrade's policy on cryptocurrency mining?",
    ]) {
      const result = retrieveKnowledge(chunks, query, { limit: 3 });
      expect(result.abstained).toBe(true);
      expect(result.hits).toEqual([]);
    }
  });
});
