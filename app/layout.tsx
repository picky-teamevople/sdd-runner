import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "SDD Runner",
  description:
    "자연어 한 줄 입력으로 Plan-Design-Build-Review 파이프라인이 실시간으로 실행되는 과정을 확인하는 도구",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-screen bg-gray-50 text-gray-900 antialiased">
        {children}
      </body>
    </html>
  );
}
