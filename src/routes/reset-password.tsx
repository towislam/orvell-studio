import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/studio-layout';
import { supabase } from '@/integrations/supabase/client';

export const Route = createFileRoute('/reset-password')({
  head: () => ({ meta: [{ title: 'Set a New Password | ORVELL Studio' }, { name: 'description', content: 'Choose a new password for your ORVELL Studio account.' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: ResetPassword,
});

const MIN_PASSWORD_LENGTH = 12;

function ResetPassword() {
  const navigate = useNavigate();
  // The emailed link signs the visitor in for this one purpose; without it there is nothing to reset.
  const [link, setLink] = useState<'checking' | 'valid' | 'invalid'>('checking');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setLink(data.session ? 'valid' : 'invalid'));
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Please use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== String(form.get('confirm') ?? '')) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) {
      setError(updateError.message || 'Your password could not be saved. Please try again.');
      return;
    }
    await navigate({ to: '/account', replace: true });
  }

  return (
    <main>
      <PageHeading eyebrow="Private area" title="Choose a new password" description="Use a long password that you do not use anywhere else." />
      <section className="section">
        {link === 'checking' && <p className="section-copy" role="status">Checking your link…</p>}
        {link === 'invalid' && <div><p className="section-copy" role="alert">This link is no longer valid. Please request a new one.</p><Button asChild variant="outline" className="studio-button mt-8"><Link to="/auth">Back to Sign In</Link></Button></div>}
        {link === 'valid' && (
          <form className="contact-form max-w-md" onSubmit={handleSubmit}>
            <div className="form-field form-wide"><label htmlFor="password">New password</label><input id="password" name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} maxLength={200} /></div>
            <div className="form-field form-wide"><label htmlFor="confirm">Repeat new password</label><input id="confirm" name="confirm" type="password" autoComplete="new-password" required maxLength={200} /></div>
            {error && <p className="form-wide text-sm text-destructive" role="alert">{error}</p>}
            <div className="form-wide"><Button type="submit" className="studio-button" disabled={busy}>{busy ? 'Saving…' : 'Save Password'}</Button></div>
          </form>
        )}
      </section>
    </main>
  );
}
