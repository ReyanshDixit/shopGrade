import type { ReactNode } from "react";
import Link from "next/link";

function slugifyHeading(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\[([^\]]+)\]\(([^)]+)\))|(\*\*([^*]+)\*\*)|(`([^`]+)`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const key = `${keyPrefix}-${index++}`;
    if (match[2] && match[3]) {
      const label = match[2];
      const href = match[3];
      if (href.startsWith("/")) {
        nodes.push(
          <Link key={key} href={href} className="font-semibold text-moss underline decoration-moss/40 underline-offset-2 hover:text-forest">
            {label}
          </Link>,
        );
      } else if (/^https?:\/\//.test(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-moss underline decoration-moss/40 underline-offset-2 hover:text-forest"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(label);
      }
    } else if (match[5]) {
      nodes.push(<strong key={key} className="font-semibold text-ink">{match[5]}</strong>);
    } else if (match[7]) {
      nodes.push(
        <code key={key} className="rounded-md bg-cream px-1.5 py-0.5 font-mono text-[0.85em] text-ink">
          {match[7]}
        </code>,
      );
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

interface Block {
  type: "heading" | "paragraph" | "ul" | "ol" | "table" | "quote" | "hr";
  level?: number;
  text?: string;
  items?: string[];
  headers?: string[];
  rows?: string[][];
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const heading = /^(#{2,4})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1]!.length, text: heading[2]!.replace(/\s+#+$/, "") });
      index += 1;
      continue;
    }
    if (/^---+\s*$/.test(line.trim())) {
      blocks.push({ type: "hr" });
      index += 1;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index] ?? "")) {
        quoteLines.push((lines[index] ?? "").replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "quote", text: quoteLines.join(" ").trim() });
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(/^\s*[-*]\s+/, "").trim());
        index += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(/^\s*\d+[.)]\s+/, "").trim());
        index += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }
    if (line.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1] ?? "")) {
      const headers = splitTableRow(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && (lines[index] ?? "").includes("|") && (lines[index] ?? "").trim()) {
        rows.push(splitTableRow(lines[index] ?? ""));
        index += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }
    const paragraphLines: string[] = [line.trim()];
    index += 1;
    while (
      index < lines.length &&
      (lines[index] ?? "").trim() &&
      !/^(#{2,4})\s+/.test(lines[index] ?? "") &&
      !/^\s*[-*]\s+/.test(lines[index] ?? "") &&
      !/^\s*\d+[.)]\s+/.test(lines[index] ?? "") &&
      !/^>\s?/.test(lines[index] ?? "") &&
      !/^---+\s*$/.test((lines[index] ?? "").trim())
    ) {
      paragraphLines.push((lines[index] ?? "").trim());
      index += 1;
    }
    blocks.push({ type: "paragraph", text: paragraphLines.join(" ") });
  }
  return blocks;
}

export function PolicyMarkdown({ markdown }: { markdown: string }) {
  const blocks = parseBlocks(markdown);
  return (
    <div className="space-y-5 text-[15px] leading-7 text-ink/85">
      {blocks.map((block, blockIndex) => {
        const key = `block-${blockIndex}`;
        if (block.type === "heading") {
          if (block.level === 2) {
            return (
              <h2
                key={key}
                id={slugifyHeading(block.text ?? "")}
                className="scroll-mt-28 pt-4 font-display text-[1.6rem] font-extrabold leading-tight tracking-[-0.035em] text-ink"
              >
                {block.text}
              </h2>
            );
          }
          if (block.level === 3) {
            return (
              <h3
                key={key}
                id={slugifyHeading(block.text ?? "")}
                className="scroll-mt-28 pt-2 font-display text-xl font-bold leading-snug tracking-[-0.025em] text-ink"
              >
                {block.text}
              </h3>
            );
          }
          return (
            <h4 key={key} className="scroll-mt-28 pt-1 text-base font-bold text-ink">
              {block.text}
            </h4>
          );
        }
        if (block.type === "hr") {
          return <hr key={key} className="border-line" />;
        }
        if (block.type === "quote") {
          return (
            <blockquote key={key} className="rounded-2xl bg-cream px-5 py-4 text-sm text-muted">
              {renderInline(block.text ?? "", key)}
            </blockquote>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={key} className="space-y-2.5 pl-1">
              {(block.items ?? []).map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`} className="flex gap-3">
                  <span className="mt-[0.62rem] h-1.5 w-1.5 shrink-0 rounded-full bg-moss" aria-hidden="true" />
                  <span>{renderInline(item, `${key}-${itemIndex}`)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={key} className="space-y-2.5">
              {(block.items ?? []).map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`} className="flex gap-3">
                  <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-forest text-xs font-bold text-lime">
                    {itemIndex + 1}
                  </span>
                  <span className="pt-0.5">{renderInline(item, `${key}-${itemIndex}`)}</span>
                </li>
              ))}
            </ol>
          );
        }
        if (block.type === "table") {
          return (
            <div key={key} className="overflow-x-auto rounded-2xl border border-[#e6e1d6]">
              <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                <thead className="bg-cream">
                  <tr>
                    {(block.headers ?? []).map((header, headerIndex) => (
                      <th key={`${key}-h-${headerIndex}`} scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-[0.08em] text-moss">
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(block.rows ?? []).map((row, rowIndex) => (
                    <tr key={`${key}-r-${rowIndex}`} className="border-t border-[#eee9de]">
                      {row.map((cell, cellIndex) => (
                        <td key={`${key}-r-${rowIndex}-c-${cellIndex}`} className="px-4 py-3 align-top leading-6 text-ink/80">
                          {renderInline(cell, `${key}-r-${rowIndex}-c-${cellIndex}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={key} className="text-pretty">
            {renderInline(block.text ?? "", key)}
          </p>
        );
      })}
    </div>
  );
}
