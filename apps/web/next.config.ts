import type { NextConfig } from 'next';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  // El Design System se consume como código fuente TypeScript del monorepo
  transpilePackages: ['@nohemi/ui'],
  poweredByHeader: false,
  reactStrictMode: true,
  // La API se sirve bajo el MISMO origen que la web: la cookie de sesión
  // (httpOnly, SameSite=Strict) viaja sin CORS ni cookies de terceros.
  async rewrites() {
    return [{ source: '/api/v1/:ruta*', destination: `${API_URL}/api/v1/:ruta*` }];
  },
};

export default nextConfig;