"use client";

import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Standard Markdown renderer powered by `react-markdown` + `remark-gfm`.
 */
export function Markdown({ content }: { content: string }) {
  return (
    <div className="space-y-2.5 text-[13.5px] leading-relaxed text-ink">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="font-serif text-lg font-semibold text-ink pt-1">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-serif text-base font-semibold text-ink pt-1">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-sm font-semibold text-ink pt-1">{children}</h3>
          ),
          h4: ({ children }) => (
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-ink pt-1">
              {children}
            </h4>
          ),
          ul: ({ children }) => <ul className="list-disc pl-5 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1">{children}</ol>,
          code: ({ children, className }) =>
            className ? (
              <code className="block overflow-x-auto rounded-lg border border-rule bg-linen/60 p-3 font-mono text-xs">
                {children}
              </code>
            ) : (
              <code className="rounded bg-linen px-1.5 py-0.5 font-mono text-[12px]">
                {children}
              </code>
            ),
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-xl border border-rule bg-paper">
              <table className="w-full text-left text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-b border-rule bg-linen/60 font-mono text-[11px] uppercase text-muted-ink">
              {children}
            </thead>
          ),
          th: ({ children }) => <th className="px-3 py-2 font-medium">{children}</th>,
          td: ({ children }) => (
            <td className="border-t border-rule/60 px-3 py-2 align-top">{children}</td>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="underline decoration-rule hover:decoration-ink"
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
