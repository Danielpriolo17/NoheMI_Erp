import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // El Design System se consume como código fuente TypeScript del monorepo
  transpilePackages: ['@nohemi/ui'],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;