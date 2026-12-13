import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { packages, packageInclusions, pricePerPhotographPence } from '@/lib/pricing-catalog';

export function StudioPricing() {
  return <section id="pricing" className="section pricing-section" aria-labelledby="pricing-heading">
    <div className="section-top">
      <div><p className="eyebrow text-olive mb-4">Wedding post-production packages</p><h2 id="pricing-heading" className="section-heading">Your gallery.<br/><em>Beautifully finished.</em></h2></div>
      <p className="section-copy pricing-intro">One considered process. One clear flat rate.<br/><span className="text-foreground">£{(pricePerPhotographPence / 100).toFixed(2)} per final edited photograph.</span></p>
    </div>
    <div className="pricing-grid">
      {packages.map(item => <article key={item.name} aria-label={`${item.name} package`} className={`pricing-card${item.recommended ? ' pricing-card-recommended' : ''}`}>
        <div className="pricing-recommendation">{item.recommended && <span>Recommended</span>}</div>
        <h3>{item.name}</h3>
        <p className="pricing-count"><strong>{item.photographs.toLocaleString('en-GB')}</strong><br/>edited photographs</p>
        <p className="pricing-price">£{item.pricePence / 100}</p>
        <p className="pricing-rate">£{(pricePerPhotographPence / 100).toFixed(2)} per final edited photograph</p>
        <Button asChild variant={item.recommended ? 'default' : 'outline'} className="studio-button pricing-action"><Link to="/contact" search={{ package: item.name }} aria-label={`Choose Package — ${item.name}`}>Choose Package <ArrowUpRight/></Link></Button>
      </article>)}
    </div>
    <div className="pricing-details">
      <div><p className="eyebrow text-olive mb-5">Included in every package</p><ul className="pricing-inclusions">{packageInclusions.map(inclusion => <li key={inclusion}><Check aria-hidden="true"/>{inclusion}</li>)}</ul></div>
      <div className="pricing-notes"><p className="section-copy"><span className="text-foreground">Turnaround target: 2–3 working days</span> after all required files and editing instructions have been received, subject to project size and workload.</p><p className="section-copy">Need a different number of edited photographs? Contact our customer service team for a custom quotation.</p><Link to="/contact" className="text-link">Request a Custom Quotation <ArrowUpRight size={15}/></Link></div>
    </div>
  </section>;
}