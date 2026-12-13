import { createFileRoute } from '@tanstack/react-router';
import { PageHeading } from '@/components/studio-layout';
import { pageHead } from '@/lib/studio-content';
import { refundPolicyEmail, refundPolicySections, refundPolicySite, refundPolicyUpdated } from '@/lib/refund-policy';

export const Route = createFileRoute('/refund-policy')({
  head: () => pageHead('Refund & Cancellation Policy', 'How ORVELL Studio handles cancellations, refund requests and corrections for wedding photography post-production packages.'),
  component: RefundPolicy,
});

// Turns the studio email and website inside a paragraph into links.
function PolicyText({ text }: { text: string }) {
  return (
    <>
      {text.split(new RegExp(`(${refundPolicyEmail}|${refundPolicySite})`)).map((part, index) =>
        part === refundPolicyEmail ? <a key={index} href={`mailto:${part}`}>{part}</a>
        : part === refundPolicySite ? <a key={index} href={part}>{part}</a>
        : part,
      )}
    </>
  );
}

function RefundPolicy() {
  return (
    <main>
      <PageHeading eyebrow="Policies" title="Refund & Cancellation Policy" description={`Last updated: ${refundPolicyUpdated}`} />
      <div className="policy">
        {refundPolicySections.map((section, index) => (
          <section key={section.title} aria-labelledby={`policy-${index + 1}`}>
            <h2 id={`policy-${index + 1}`}>{index + 1}. {section.title}</h2>
            {section.blocks.map((block, blockIndex) =>
              typeof block === 'string'
                ? <p key={blockIndex}><PolicyText text={block} /></p>
                : <ul key={blockIndex}>{block.map((item) => <li key={item}>{item}</li>)}</ul>,
            )}
          </section>
        ))}
      </div>
    </main>
  );
}
