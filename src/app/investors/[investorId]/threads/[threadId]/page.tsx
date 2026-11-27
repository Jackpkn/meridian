import React from "react";
import { ThreadWorkspace } from "@/components/workspace/thread-workspace";

export default async function InvestorThreadPage({
  params,
}: {
  params: Promise<{ investorId: string; threadId: string }>;
}) {
  const { threadId } = await params;
  return <ThreadWorkspace threadId={threadId} />;
}
