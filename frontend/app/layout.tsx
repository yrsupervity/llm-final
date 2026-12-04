import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { ConfigProvider } from "@/lib/config-context";
import { ChatProvider } from "@/lib/chat-context";
import { Shell } from "@/components/shell";
import { Motion } from "@/components/motion";
import { ToastProvider } from "@/components/toast";

export const metadata: Metadata = {
  title: "Atlas SkillTech University · LLM Workbench",
  description: "An AI assistant with retrieval, tool calling and structured extraction on Gemini, with built-in evaluation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="font-sans">
        <Motion>
          <ConfigProvider>
            <ChatProvider>
              <ToastProvider>
                <Shell>{children}</Shell>
              </ToastProvider>
            </ChatProvider>
          </ConfigProvider>
        </Motion>
      </body>
    </html>
  );
}
