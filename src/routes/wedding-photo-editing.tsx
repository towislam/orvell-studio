import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import { FinalCTA, PageHeading } from '@/components/studio-layout';
import { StudioPricing } from '@/components/studio-pricing';
import { editingQuestions, editingService, questionsData, structuredData } from '@/lib/seo';
import { pageHead } from '@/lib/studio-content';

export const Route = createFileRoute('/wedding-photo-editing')({
  head: () => ({
    ...pageHead('Wedding Photo Editing Service UK', 'Send us your wedding photographs and we choose the best, then edit them with natural skin tones and consistent colour. £0.40 per finished photograph. Target 2–3 working days.', '/wedding-photo-editing'),
    scripts: [structuredData(editingService, questionsData)],
  }),
  component: WeddingPhotoEditing,
});

const work = [
  { title: 'Choosing the best', copy: 'We go through every photograph, leave out duplicates, blinks and missed focus, and keep the moments that tell the whole day.' },
  { title: 'Light and colour', copy: 'Dark rooms, mixed lighting and bright sun are balanced, so the ceremony and the dance floor feel like one wedding.' },
  { title: 'Natural skin tones', copy: 'Skin is kept true to life in every scene. We never change how people look.' },
  { title: 'One finished gallery', copy: 'Your photographs come back sorted into the couple, the guests and the event, at full size and ready to keep.' },
];

function WeddingPhotoEditing() {
  return (
    <main>
      <PageHeading eyebrow="Wedding photo editing · United Kingdom" title="Wedding photo editing, from RAW files to finished gallery." description="You have the photographs. We choose the best ones and edit them, so your wedding looks the way you remember it." />
      <section className="section pt-0" aria-labelledby="editing-work">
        <h2 id="editing-work" className="section-heading">What we do with your photographs</h2>
        <div className="process-grid">
          {work.map((item, i) => <article className="process-item" key={item.title}><span className="service-number">0{i + 1}</span><h3>{item.title}</h3><p>{item.copy}</p></article>)}
        </div>
      </section>
      <StudioPricing />
      <section className="section" aria-labelledby="editing-questions">
        <h2 id="editing-questions" className="section-heading">Questions people ask</h2>
        <div className="mt-10">
          {editingQuestions.map((item) => <article className="border-t border-border py-7 md:grid md:grid-cols-2 md:gap-10" key={item.question}><h3 className="mb-3 text-2xl">{item.question}</h3><p className="section-copy">{item.answer}</p></article>)}
        </div>
        <Link to="/contact" className="text-link mt-8">Ask Us Something Else <ArrowUpRight size={15} /></Link>
      </section>
      <FinalCTA />
    </main>
  );
}
