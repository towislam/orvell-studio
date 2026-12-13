import { describe, expect, it } from 'vitest';
import { emailLinkOrigin, isPreviewHost, PUBLIC_SITE_ORIGIN } from '@/lib/site-url';

describe('emailed account links', () => {
  it('never point at a private Lovable preview address', () => {
    for (const origin of [
      'https://e72d918e-5902-4cd1-9e7d-13b9dd2d6a3b.lovableproject.com',
      'https://id-preview--e72d918e-5902-4cd1-9e7d-13b9dd2d6a3b.lovable.app',
      'https://preview--everstill-wedding-stories.lovable.app',
    ]) expect(emailLinkOrigin(origin)).toBe(PUBLIC_SITE_ORIGIN);
  });

  it('keep the address of the public site they were requested from', () => {
    for (const origin of ['https://orvellstudio.com', 'https://www.orvellstudio.com', 'https://everstill-wedding-stories.lovable.app']) {
      expect(isPreviewHost(new URL(origin).hostname)).toBe(false);
      expect(emailLinkOrigin(origin)).toBe(origin);
    }
  });
});
