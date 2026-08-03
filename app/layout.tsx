import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${protocol}://${host}`;
  const title = "方舟 AI｜企业投标知识与合规自动化平台";
  const description = "基于企业私有知识库和双路 RAG，自动解析招标要求、匹配真实证据、生成完整标书并检测废标风险。";

  return {
    title,
    description,
    icons: { icon: `${origin}/og.png`, shortcut: `${origin}/og.png` },
    openGraph: { title, description, type: "website", url: origin, images: [{ url: `${origin}/og-ark.png`, width: 1731, height: 909, alt: "方舟 AI 招标助手" }] },
    twitter: { card: "summary_large_image", title, description, images: [`${origin}/og.png`] },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>{children}</body>
    </html>
  );
}
