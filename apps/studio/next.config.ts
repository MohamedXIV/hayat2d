import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  devIndicators: false,
  transpilePackages: ['@hayat2d/sdk', '@hayat2d/renderer-babylon'],
  webpack: (config, { isServer }) => {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      '.js': ['.ts', '.tsx', '.js'],
    };
    if (!isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        'node:fs/promises': false,
      };
    }
    return config;
  },
};

export default nextConfig;
