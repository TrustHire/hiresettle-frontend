/** @type {import('next').NextConfig} */
const path = require('path');
const webpack = require('webpack');

// The Content-Security-Policy header is set per request in src/middleware.ts
// (see src/lib/security/csp.ts) so each response gets a fresh script nonce.

const nextConfig = {
  reactStrictMode: true,
  webpack(config) {
    if (process.env.PLAYWRIGHT_E2E === '1') {
      config.resolve.alias['@stellar/freighter-api$'] = path.resolve(
        __dirname,
        'tests/e2e/mocks/freighter-api.ts',
      );
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(
          /@\/lib\/stellar\/contract$/,
          path.resolve(__dirname, 'tests/e2e/mocks/contract.ts'),
        ),
      );
    }
    return config;
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
