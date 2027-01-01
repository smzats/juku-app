/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production';
const scriptSrc = isProd
  ? "script-src 'self' 'unsafe-inline' https://static.line-scdn.net"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://static.line-scdn.net";
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co https://cover.openbd.jp https://books.google.com https://*.google.com https://i.vimeocdn.com https://*.vimeocdn.com https://profile.line-scdn.net https://sprofile.line-scdn.net https://*.line-scdn.net",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.openbd.jp https://www.googleapis.com https://api.line.me https://liff.line.me https://access.line.me",
      "media-src 'self' blob:",
      "worker-src 'self' blob:",
      "frame-src https://player.vimeo.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; '),
  },
];

const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

module.exports = nextConfig
