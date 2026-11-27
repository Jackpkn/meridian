import { NextRequest, NextResponse } from "next/server";
import { InvestmentMemoService } from "@/core/services/investment-memo.service";
import { getContainer } from "@/infrastructure/container";

const memoService = new InvestmentMemoService();

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ threadId: string }> }
) {
  const { threadId } = await context.params;
  const format = (req.nextUrl.searchParams.get("format") || "html").toLowerCase();
  const { conversations, investors } = getContainer();

  const thread = conversations.getThread(threadId);
  if (!thread) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: `Thread '${threadId}' not found.` },
      { status: 404 }
    );
  }

  const invContext = investors.loadContext(thread.investorId, threadId);
  if (!invContext) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Investor context not found." },
      { status: 404 }
    );
  }

  const messages = conversations.listMessages(threadId);
  const approvals = conversations.listApprovals(threadId);

  if (format === "markdown" || format === "md") {
    const md = memoService.renderMarkdownMemo({
      thread,
      context: invContext,
      messages,
      approvals,
    });
    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="meridian-brief-${invContext.profile.slug}.md"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const html = memoService.renderPrintableHtmlMemo({
    thread,
    context: invContext,
    messages,
    approvals,
  });

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
