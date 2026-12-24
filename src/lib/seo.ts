import { PUBLIC_SITE_ORIGIN } from './site-url';

// What search engines are told about the studio. Everything here must also be true on the pages themselves.

/** Every public page search engines should list. public/sitemap.xml must hold exactly these (seo.test.ts). */
export const indexedPaths = ['/', '/services', '/about', '/portfolio', '/contact', '/terms-and-conditions', '/privacy-policy', '/data-processing-schedule', '/refund-policy'] as const;

export const absoluteUrl = (path: string) => new URL(path, PUBLIC_SITE_ORIGIN).href;

const businessId = `${PUBLIC_SITE_ORIGIN}/#business`;

/** A JSON-LD script for a route's head(). "<" is escaped so text can never close the script tag. */
export function structuredData(...graph: object[]) {
  return { type: 'application/ld+json', children: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c') };
}

export const business = {
  '@type': 'Organization', '@id': businessId, name: 'ORVELL Studio', url: `${PUBLIC_SITE_ORIGIN}/`, email: 'hello@orvellstudio.com',
  description: 'Thoughtful wedding photography post-production for UK photographers.',
  logo: `${PUBLIC_SITE_ORIGIN}/favicon.svg`,
  address: { '@type': 'PostalAddress', addressLocality: 'London', addressCountry: 'GB' },
};
export const website = { '@type': 'WebSite', '@id': `${PUBLIC_SITE_ORIGIN}/#website`, url: `${PUBLIC_SITE_ORIGIN}/`, name: 'ORVELL Studio', inLanguage: 'en-GB', publisher: { '@id': businessId } };
