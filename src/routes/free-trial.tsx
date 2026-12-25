import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowUpRight, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/studio-layout';
import { freeTrial } from '@/lib/pricing-catalog';
import { trialOffer } from '@/lib/trial-offer';
import { pageHead } from '@/lib/studio-content';

// Opened from our adverts and social pages only: nothing on the website links here and search engines are asked to skip it.
export const Route = createFileRoute('/free-trial')({
  head: () => {
    const head = pageHead('Free Trial', `Send us up to ${freeTrial.uploadLimit} wedding photographs and we edit ${freeTrial.photographs} of them, free.`);
    return { meta: [...head.meta, { name: 'robots', content: 'noindex, nofollow' }] };
  },
  component: FreeTrial,
});

const steps = [
  { title: 'Start your trial', detail: 'Enter your name and email at our secure checkout. The total is £0 and no card is needed.' },
  { title: 'Upload your photographs', detail: `We email you a private upload link. Send up to ${freeTrial.uploadLimit} photographs from one wedding.` },
  { title: 'We choose and edit', detail: `We pick the strongest ${freeTrial.photographs}, then correct the light, colour and skin tones by scene.` },
  { title: 'Download your edits', detail: `When your ${freeTrial.photographs} finished photographs have been checked, we email you the download link.` },
];

const included = [
  `${freeTrial.photographs} edited photographs, chosen from up to ${freeTrial.uploadLimit}`,
  'An editing style matched to your photographs',
  'Every edit checked before it reaches you',
  'Full-size files to download and keep',
  `${trialOffer.percent}% off your first order, emailed after your trial`,
];

function StartTrial() {
  return freeTrial.paymentUrl
    ? <Button asChild className="studio-button"><a href={freeTrial.paymentUrl}>Start Free Trial <ArrowUpRight /></a></Button>
    : <p className="section-copy" role="status">The free trial is not open yet. Please check back soon.</p>;
}

function FreeTrial() {
  return (
    <main>
      <div className="grid items-center px-[7.5%] lg:grid-cols-[1.35fr_1fr] lg:gap-16 [&_.page-heading]:px-0!">
        <div>
          <PageHeading eyebrow="Free trial" title={`${freeTrial.photographs} wedding photographs, edited free.`} description={`Send us up to ${freeTrial.uploadLimit} photographs from one wedding. We choose the best ${freeTrial.photographs}, edit them and send them back. See our work on your own pictures before you spend anything.`} />
          <div className="pb-14"><StartTrial /></div>
        </div>
        <section className="pb-20 lg:py-20" aria-label="What you get">
          <article aria-label="Free trial" className="pricing-card pricing-card-recommended">
            <h2 className="eyebrow text-olive">What you get</h2>
            <p className="pricing-count"><strong>{freeTrial.photographs}</strong><br />edited photographs</p>
            <p className="pricing-price">£0</p>
            <p className="pricing-rate">No card needed. No obligation to order.</p>
            <div className="mb-8"><ul className="pricing-inclusions">{included.map((line) => <li key={line}><Check aria-hidden="true" />{line}</li>)}</ul></div>
            <StartTrial />
          </article>
        </section>
      </div>
      <section className="section pricing-section" aria-labelledby="trial-steps">
        <h2 id="trial-steps" className="section-heading">How it works</h2>
        <div className="process-grid">
          {steps.map((step, i) => <article className="process-item" key={step.title}><span className="service-number">0{i + 1}</span><h3>{step.title}</h3><p>{step.detail}</p></article>)}
        </div>
        <div className="pricing-details">
          <div><p className="eyebrow text-olive mb-5">Good to know</p><p className="section-copy">One free trial per person. Places are limited each month. Please send at least {freeTrial.photographs} photographs; sending more gives us a better choice.</p></div>
          <div className="pricing-notes"><p className="section-copy">Our target is 2–3 working days after your photographs arrive. Your trial is covered by our <Link to="/terms-and-conditions" className="underline">Terms &amp; Conditions</Link> and <Link to="/privacy-policy" className="underline">Privacy Policy</Link>.</p></div>
        </div>
      </section>
    </main>
  );
}
