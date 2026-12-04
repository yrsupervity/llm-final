"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useChat } from "@/lib/chat-context";

/**
 * The workspace now lives inside the assistant hub on "/": the hub card expands into the full chat.
 * Old links to /workspace open the hub with the chat already expanded.
 * (Suggestion chips, status badges and conversation history from the old page live in components/assistant/*.)
 */
export default function Workspace() {
  const router = useRouter();
  const { setExpanded } = useChat();
  useEffect(() => {
    setExpanded(true);
    router.replace("/");
  }, [router, setExpanded]);
  return null;
}
