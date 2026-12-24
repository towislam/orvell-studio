import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { packages, pricePerPhotographPence } from '@/lib/pricing-catalog';
import { absoluteUrl, editingQuestions, editingService, indexedPaths, structuredData } from '@/lib/seo';
import { pageHead } from '@/lib/studio-content';

describe('search engine setup', () => {
  it('lists exactly the public pages in the sitemap, and robots.txt points to it', () => {
    const xml = readFileSync('public/sitemap.xml', 'utf8');
    expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual(indexedPaths.map(absoluteUrl));
    expect(xml).not.toMatch(/free-trial|admin|auth|upload/);
    expect(readFileSync('public/robots.txt', 'utf8')).toContain('Sitemap: https://orvellstudio.com/sitemap.xml');
  });
  it('gives every listed page its own canonical address', () => {
    for (const path of indexedPaths) {
      const file = `src/routes/${path === '/' ? 'index' : path.slice(1)}.tsx`;
      expect(existsSync(file)).toBe(true);
      const source = readFileSync(file, 'utf8');
      expect(source.includes(`'${path}'`) && source.includes('pageHead(')).toBe(true);
      expect(source).not.toContain('noindex');
    }
    expect(pageHead('A', 'B', '/about', '/x.jpg')).toMatchObject({ links: [{ rel: 'canonical', href: 'https://orvellstudio.com/about' }] });
    expect(JSON.stringify(pageHead('A', 'B', '/about', '/x.jpg'))).toContain('https://orvellstudio.com/x.jpg');
  });
  it('states the real prices', () => {
    expect(editingService.offers.map((o) => Number(o.price) * 100)).toEqual(packages.map((p) => p.pricePence));
    expect(editingQuestions[0].answer).toContain('from 300 edited photographs for £120 to 1,500 for £600');
    const page = readFileSync('src/routes/wedding-photo-editing.tsx', 'utf8');
    expect(page).toContain(`£${(pricePerPhotographPence / 100).toFixed(2)} per finished photograph`);
  });
  it('cannot be broken out of by text', () => {
    expect(structuredData({ name: '</script>' }).children).not.toContain('<');
  });
});
