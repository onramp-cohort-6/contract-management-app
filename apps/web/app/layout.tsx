import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'

const inter = localFont({
  src: './fonts/inter-variable.woff2',
  weight: '100 900',
  display: 'swap',
  variable: '--font-inter',
})
export const metadata: Metadata = {
  title: 'Pactly | Contract workspace',
  description:
    'A contract management prototype for reviewing agreements and tracking renewals.',
}
export const viewport: Viewport = {
  themeColor: '#f7f8fa',
  colorScheme: 'light',
}
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="bg-background">
      <body className={`${inter.variable} font-sans antialiased isolate`}>
        {children}
      </body>
    </html>
  )
}
