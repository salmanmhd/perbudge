import { Inter, JetBrains_Mono } from "next/font/google"
import { ClerkProvider } from "@clerk/nextjs"

import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { cn } from "@/lib/utils";
import { RegisterServiceWorker } from "@/components/pwa/register-sw";

const fontSans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
})

const fontMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
})

export const metadata = {
  title: "Perbudge — Know your money. Control your future.",
  description: "AI-powered personal finance tracker built for Indian families. Log expenses with zero friction, get intelligent insights.",
  applicationName: "Perbudge",
  appleWebApp: {
    capable: true,
    title: "Perbudge",
    statusBarStyle: "default" as const,
  },
  icons: {
    apple: "/icons/apple-touch-icon.png",
  },
}

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover" as const,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <ClerkProvider>
      <html
        lang="en"
        suppressHydrationWarning
        className={cn("antialiased", fontSans.variable, fontMono.variable)}
      >
        <body className="font-sans">
          <ThemeProvider>
            {children}
            <RegisterServiceWorker />
          </ThemeProvider>
        </body>
      </html>
    </ClerkProvider>
  )
}
