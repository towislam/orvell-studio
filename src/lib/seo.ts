import { packages, pricePerPhotographPence } from './pricing-catalog';
import { services } from './service-catalog';
import { PUBLIC_SITE_ORIGIN } from './site-url';

// What search engines are told about the studio. Everything here must also be true on the pages themselves.

/** Every public page search engines should list. public/sitemap.xml must hold exactly these (seo.test.ts). */
export const indexedPaths = ['/', '/wedding-photo-editing', '/services', '/about', '/portfolio', '/contact', '/terms-and-conditions', '/privacy-policy', '/data-processing-schedule', '/refund-policy'] as const;

export const absoluteUrl = (path: string) => new URL(path, PUBLIC_SITE_ORIGIN).href;

const pounds = (pence: number) => (pence / 100).toFixed(2);
const businessId = `${PUBLIC_SITE_ORIGIN}/#business`;

/** A JSON-LD script for a route's head(). "<" is escaped so text can never close the script tag. */
export function structuredData(...graph: object[]) {
  return { type: 'application/ld+json', children: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c') };
}

export const business = {
  '@type': 'Organization', '@id': businessId, name: 'ORVELL Studio', url: `${PUBLIC_SITE_ORIGIN}/`, email: 'hello@orvellstudio.com',
  description: 'Wedding photo editing and culling studio in the United Kingdom.',
  logo: `${PUBLIC_SITE_ORIGIN}/favicon.svg`,
  address: { '@type': 'PostalAddress', addressLocality: 'London', addressCountry: 'GB' },
};
export const website = { '@type': 'WebSite', '@id': `${PUBLIC_SITE_ORIGIN}/#website`, url: `${PUBLIC_SITE_ORIGIN}/`, name: 'ORVELL Studio', inLanguage: 'en-GB', publisher: { '@id': businessId } };
export const editingService = {
  '@type': 'Service', name: 'Wedding photo editing', serviceType: 'Wedding photo culling and editing', areaServed: { '@type': 'Country', name: 'United Kingdom' }, provider: business,
  description: services.map((service) => service.title).join(', '),
  offers: packages.map((item) => ({ '@type': 'Offer', name: `${item.name}: ${item.photographs.toLocaleString('en-GB')} edited photographs`, price: pounds(item.pricePence), priceCurrency: 'GBP', url: absoluteUrl('/wedding-photo-editing') })),
};

const smallest = packages[0]!;
const largest = packages[packages.length - 1]!;

/** Shown on /wedding-photo-editing and given to search engines word for word. */
export const editingQuestions = [
  { question: 'How much does wedding photo editing cost?', answer: `£${pounds(pricePerPhotographPence)} for each finished photograph. Packages run from ${smallest.photographs} edited photographs for £${smallest.pricePence / 100} to ${largest.photographs.toLocaleString('en-GB')} for £${largest.pricePence / 100}. Choosing the best photographs from everything you send is included.` },
  { question: 'How long does it take?', answer: 'Our target is 2–3 working days after we have all your photographs and instructions. Very large galleries can take longer.' },
  { question: 'Can I send RAW files?', answer: 'Yes. RAW files are best, because they hold the most light and colour to work with. After you order we email you a private link to upload the whole wedding.' },
  { question: 'Do I have to choose the photographs myself?', answer: 'No. Send everything. We remove duplicates, blinks and missed focus, and keep the photographs that tell the story of the day.' },
  { question: 'Can you match a style I like?', answer: 'Yes. Put a few example photographs in a folder named Reference inside your upload. We use them as a guide for light and colour. An exact copy of another editor’s style cannot be promised.' },
  { question: 'Do you use AI?', answer: 'Yes, to help choose and edit the photographs. The owner of ORVELL Studio checks and approves every gallery before it is delivered. You can ask us not to use an outside AI service for your order.' },
  { question: 'Can professional photographers order?', answer: 'Orders from professional photographers and other businesses are paused at the moment. Please contact us first and we will tell you when they open.' },
] as const;

export const questionsData = { '@type': 'FAQPage', mainEntity: editingQuestions.map((item) => ({ '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer } })) };
