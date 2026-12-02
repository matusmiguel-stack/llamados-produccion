import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  experimental: {
    viewTransition: true,
  },
  // La propuesta de Contacto ya es la página de Contacto
  async redirects() {
    return [{ source: "/contacto/propuesta", destination: "/contacto", permanent: false }]
  },
}

export default nextConfig
