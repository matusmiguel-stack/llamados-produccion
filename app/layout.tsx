import "./globals.css"
import type { Viewport } from "next"
import { ToastOverride } from "../components/ToastOverride"

// Sin webfont: la app usa la letra del sistema (San Francisco en Mac y iPhone).

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // La barra de pestañas del celular se acomoda con env(safe-area-inset-bottom)
  viewportFit: "cover",
  themeColor: "#FFFFFF",
}

export const metadata = {
  title: "Llamados Retro",
  description: "Sistema de llamados de producción audiovisual",
  manifest: "/manifest.json",

  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Llamados Retro",
  },

  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="es">
      <body>
        <ToastOverride />
        {children}
      </body>
    </html>
  )
}