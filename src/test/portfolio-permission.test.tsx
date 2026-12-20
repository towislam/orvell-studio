import { render } from '@react-email/components';
import { describe, expect, it } from 'vitest';
import { template } from '@/lib/email-templates/files-received';
import { portfolioPermissionAnswer, portfolioPermissionSchema, portfolioPermissionToSave } from '@/lib/upload-invitations';

const Email = template.component;
const base = { name: 'Emma Clarke', orderReference: 'ORV-2026-0001', projectName: 'Clarke & Shaw wedding' };
const html = (props: Record<string, unknown>) => render(<Email {...base} {...props} />);
const SECTION = [
  'Thank you for allowing ORVELL Studio to showcase selected photographs from your project.',
  'Your permission allows us to consider selected images for our website, portfolio, social media and marketing materials.',
  'We will only use selected photographs for these purposes and will handle them in accordance with our privacy policy.',
  'If you wish to withdraw your permission, please contact',
];
const strip = (value: string) => value.replace(/<!--.*?-->/g, '');

describe('portfolio and marketing permission', () => {
  it('saves YES as given and NO as refused, and lets both go on', () => {
    expect(portfolioPermissionToSave(null, 'yes')).toEqual({ ok: true, save: true });
    expect(portfolioPermissionToSave(null, 'no')).toEqual({ ok: true, save: false });
  });

  it('refuses a missing or unknown answer and never reads it as YES', () => {
    expect(portfolioPermissionToSave(null, undefined)).toEqual({ ok: false });
    expect(portfolioPermissionToSave(undefined, 'maybe' as never)).toEqual({ ok: false });
    expect(portfolioPermissionSchema.safeParse('').success).toBe(false);
    expect(portfolioPermissionSchema.safeParse(null).success).toBe(false);
    expect(portfolioPermissionAnswer(null)).toBeNull();
    expect(portfolioPermissionAnswer(undefined)).toBeNull();
  });

  it('keeps the first answer through retries and refreshes', () => {
    expect(portfolioPermissionToSave(true, 'no')).toEqual({ ok: true, save: null });
    expect(portfolioPermissionToSave(false, 'yes')).toEqual({ ok: true, save: null });
    expect(portfolioPermissionToSave(false, undefined)).toEqual({ ok: true, save: null });
    expect(portfolioPermissionAnswer(true)).toBe('yes');
    expect(portfolioPermissionAnswer(false)).toBe('no');
  });

  it('adds the permission section to the confirmation email after YES', async () => {
    const out = strip(await html({ portfolioPermission: true }));
    for (const line of SECTION) expect(out).toContain(line);
    expect(out).toContain('mailto:hello@orvellstudio.com');
  });

  it('leaves the email exactly as before after NO or with no answer', async () => {
    const before = strip(await html({}));
    expect(strip(await html({ portfolioPermission: false }))).toBe(before);
    for (const line of SECTION) expect(before).not.toContain(line);
    expect(before).not.toMatch(/portfolio|marketing/i);
    expect(before).toContain('We have received your photographs.');
  });
});
