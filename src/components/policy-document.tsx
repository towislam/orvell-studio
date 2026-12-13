import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { policyEmail, policySite, type PolicySection } from '@/lib/policy-blocks';

// Another policy page that this text refers to by name; every mention becomes a link to it.
export type PolicyCrossLink = { phrase: string; to: '/refund-policy' | '/terms-and-conditions' };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Links the studio email, website and cross-referenced policy inside a run of text.
function linked(text: string, crossLink: PolicyCrossLink | undefined, key: string): ReactNode[] {
  const phrases = [policyEmail, policySite, ...(crossLink ? [crossLink.phrase] : [])];
  return text.split(new RegExp(`(${phrases.map(escape).join('|')})`)).map((part, index) =>
    part === policyEmail ? <a key={`${key}-${index}`} href={`mailto:${part}`}>{part}</a>
    : part === policySite ? <a key={`${key}-${index}`} href={part}>{part}</a>
    : crossLink && part === crossLink.phrase ? <Link key={`${key}-${index}`} to={crossLink.to}>{part}</Link>
    : part,
  );
}

// **bold** marks emphasis; everything else is shown exactly as written.
function PolicyText({ text, crossLink }: { text: string; crossLink?: PolicyCrossLink | undefined }) {
  return <>{text.split('**').map((part, index) => index % 2 === 1
    ? <strong key={index}>{linked(part, crossLink, `b${index}`)}</strong>
    : linked(part, crossLink, `t${index}`))}</>;
}

export function PolicyDocument({ sections, crossLink }: { sections: readonly PolicySection[]; crossLink?: PolicyCrossLink | undefined }) {
  return (
    <div className="policy">
      {sections.map((section, index) => (
        <section key={section.title} aria-labelledby={`policy-${index + 1}`}>
          <h2 id={`policy-${index + 1}`}>{index + 1}. {section.title}</h2>
          {section.blocks.map((block, blockIndex) =>
            typeof block === 'string' ? <p key={blockIndex}><PolicyText text={block} crossLink={crossLink} /></p>
            : 'rows' in block ? (
              <div key={blockIndex} className="policy-table">
                <table>
                  <thead><tr>{block.head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
                  <tbody>{block.rows.map((row) => <tr key={row.join('|')}>{row.map((cell, cellIndex) => cellIndex === 0 ? <th key={cellIndex} scope="row">{cell}</th> : <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )
            : <ul key={blockIndex}>{block.map((item) => <li key={item}><PolicyText text={item} crossLink={crossLink} /></li>)}</ul>,
          )}
        </section>
      ))}
    </div>
  );
}
