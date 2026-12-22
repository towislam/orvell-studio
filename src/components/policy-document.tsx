import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { policyEmail, policySite, type PolicySection } from '@/lib/policy-blocks';

// Other policy pages that this text refers to by name; every mention becomes a link to them.
export type PolicyCrossLink = { phrase: string; to: '/refund-policy' | '/terms-and-conditions' | '/privacy-policy' | '/data-processing-schedule' };
type CrossLinks = readonly PolicyCrossLink[];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const webAddress = 'https:\\/\\/[^\\s]*[^\\s.,)]';

// Links the studio email, web addresses and cross-referenced policies inside a run of text.
function linked(text: string, crossLinks: CrossLinks, key: string): ReactNode[] {
  const phrases = [policyEmail, ...crossLinks.map((link) => link.phrase)].map(escape);
  return text.split(new RegExp(`(${[...phrases, webAddress].join('|')})`)).map((part, index) => {
    const crossLink = crossLinks.find((link) => link.phrase === part);
    return part === policyEmail ? <a key={`${key}-${index}`} href={`mailto:${part}`}>{part}</a>
    : part === policySite ? <a key={`${key}-${index}`} href={part}>{part}</a>
    : part.startsWith('https://') ? <a key={`${key}-${index}`} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
    : crossLink ? <Link key={`${key}-${index}`} to={crossLink.to}>{part}</Link>
    : part;
  });
}

// **bold** marks emphasis; everything else is shown exactly as written.
function PolicyText({ text, crossLinks }: { text: string; crossLinks: CrossLinks }) {
  return <>{text.split('**').map((part, index) => index % 2 === 1
    ? <strong key={index}>{linked(part, crossLinks, `b${index}`)}</strong>
    : linked(part, crossLinks, `t${index}`))}</>;
}

export function PolicyDocument({ sections, crossLinks = [] }: { sections: readonly PolicySection[]; crossLinks?: CrossLinks }) {
  return (
    <div className="policy">
      {sections.map((section, index) => (
        <section key={section.title} aria-labelledby={`policy-${index + 1}`}>
          <h2 id={`policy-${index + 1}`}>{index + 1}. {section.title}</h2>
          {section.blocks.map((block, blockIndex) =>
            typeof block === 'string' ? <p key={blockIndex}><PolicyText text={block} crossLinks={crossLinks} /></p>
            : 'rows' in block ? (
              <div key={blockIndex} className="policy-table">
                <table>
                  <thead><tr>{block.head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
                  <tbody>{block.rows.map((row) => <tr key={row.join('|')}>{row.map((cell, cellIndex) => cellIndex === 0 ? <th key={cellIndex} scope="row">{cell}</th> : <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )
            : <ul key={blockIndex}>{block.map((item) => <li key={item}><PolicyText text={item} crossLinks={crossLinks} /></li>)}</ul>,
          )}
        </section>
      ))}
    </div>
  );
}
