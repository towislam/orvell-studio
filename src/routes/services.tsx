import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeading, FinalCTA } from '@/components/studio-layout';
import { services, pageHead } from '@/lib/studio-content';
import { StudioPricing } from '@/components/studio-pricing';
export const Route=createFileRoute('/services')({head:()=>pageHead('Our Services','Professional photo culling, wedding gallery editing, personalised style matching and white-label delivery from ORVELL Studio.','/services'),component:Services});
function Services(){return <main><PageHeading eyebrow="Thoughtful post-production" title="Considered at every step." description="From thousands of raw frames to a cohesive finished collection, our services are shaped around your photography, your style and your workflow."/><section className="section service-details">{services.map((s,i)=><article className="service-detail" key={s.title}><span className="service-number">0{i+1}</span><h2>{s.title}</h2><p className="section-copy">{s.detail}</p></article>)}<div className="mt-12"><p className="section-copy max-w-xl mb-6">Every collection is different. Tell us which services you need and the approximate size of your gallery, and we’ll discuss a tailored quote.</p><Button asChild className="studio-button"><Link to="/contact">Request a Tailored Quote <ArrowUpRight/></Link></Button></div></section><StudioPricing/><FinalCTA/></main>;}
