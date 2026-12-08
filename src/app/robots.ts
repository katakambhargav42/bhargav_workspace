import type { MetadataRoute } from 'next';

// Note: robots.txt is never a security boundary; private routes enforce server-side auth.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      disallow: ['/'],
    },
  };
}
