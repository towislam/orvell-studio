import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/studio-layout';
import { supabase } from '@/integrations/supabase/client';
import { emailLinkOrigin } from '@/lib/site-url';

// Sign-in only: accounts are created by the studio or automatically after a paid order, so this page has no registration form.
export const Route = createFileRoute('/auth')({
  head: () => ({ meta: [{ title: 'Sign In | ORVELL Studio' }, { name: 'description', content: 'Private sign-in for ORVELL Studio.' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Auth,
});

function Auth() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'signin' | 'forgot'>('signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) void navigate({ to: '/account', replace: true });
    });
  }, [navigate]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    setBusy(true);
    setError('');
    setNotice('');
    if (mode === 'forgot') {
      await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${emailLinkOrigin(window.location.origin)}/reset-password` });
      setNotice('If that address has an account, a link to set a new password has been sent.');
      setBusy(false);
      return;
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password: String(form.get('password') ?? '') });
    setBusy(false);
    if (signInError) {
      setError('The email or password is incorrect.');
      return;
    }
    await navigate({ to: '/account', replace: true });
  }

  function switchMode(next: 'signin' | 'forgot') {
    setMode(next);
    setError('');
    setNotice('');
  }

  return (
    <main>
      <PageHeading eyebrow="Private area" title={mode === 'signin' ? 'Sign in' : 'Set a new password'} description={mode === 'signin' ? 'For ORVELL Studio accounts only.' : 'Enter your account email and we will send a link to choose a new password.'} />
      <section className="section">
        <form className="contact-form max-w-md" onSubmit={handleSubmit}>
          <div className="form-field form-wide"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={254} /></div>
          {mode === 'signin' && <div className="form-field form-wide"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} /></div>}
          {error && <p className="form-wide text-sm text-destructive" role="alert">{error}</p>}
          {notice && <p className="form-wide privacy-note" role="status">{notice}</p>}
          <div className="form-wide"><Button type="submit" className="studio-button" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign In' : 'Send Link'}</Button></div>
          {mode === 'signin' && <p className="form-wide privacy-note">Placed an order? Your account uses the email you paid with. Choose the link below to set your password the first time.</p>}
          <p className="form-wide privacy-note">
            <button type="button" className="underline underline-offset-4" onClick={() => switchMode(mode === 'signin' ? 'forgot' : 'signin')}>{mode === 'signin' ? 'Forgot or need to set your password?' : 'Back to sign in'}</button>
          </p>
        </form>
      </section>
    </main>
  );
}
