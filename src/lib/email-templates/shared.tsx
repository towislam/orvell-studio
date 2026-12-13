import React from 'react'
import { Section, Text, Hr, Link } from '@react-email/components'

export const SITE = 'https://orvellstudio.com'
export const CONTACT = 'hello@orvellstudio.com'
export const c = { ink: '#2b2a27', muted: '#716c63', olive: '#4d5239', ivory: '#f7f4ec', line: '#ddd6c8' }
export const serif = "Georgia, 'Times New Roman', serif"
export const sans = "Helvetica, Arial, sans-serif"

export const main = { backgroundColor: '#ffffff', fontFamily: sans, margin: 0, padding: '24px 0' }
export const container = { maxWidth: '560px', margin: '0 auto', padding: '0 24px' }
export const eyebrow = { fontFamily: sans, fontSize: '10px', letterSpacing: '2px', textTransform: 'uppercase' as const, color: c.olive, margin: '0 0 12px' }
export const h1 = { fontFamily: serif, fontWeight: 400, fontSize: '30px', lineHeight: '1.2', color: c.ink, margin: '0 0 20px' }
export const h2 = { fontFamily: serif, fontWeight: 400, fontSize: '21px', lineHeight: '1.3', color: c.ink, margin: '0 0 12px' }
export const p = { fontFamily: sans, fontSize: '14px', lineHeight: '1.75', color: c.ink, margin: '0 0 14px' }
export const small = { fontFamily: sans, fontSize: '12px', lineHeight: '1.7', color: c.muted, margin: '0 0 6px' }
export const hr = { borderColor: c.line, margin: '28px 0' }
export const link = { color: c.olive, textDecoration: 'underline' }
export const button = { backgroundColor: c.olive, color: '#ffffff', fontFamily: sans, fontSize: '12px', letterSpacing: '1px', textTransform: 'uppercase' as const, padding: '15px 26px', borderRadius: '2px', textDecoration: 'none', display: 'inline-block' }

export const Wordmark = () => (
  <Section style={{ textAlign: 'center', padding: '20px 0 26px', borderBottom: `1px solid ${c.line}`, marginBottom: '34px' }}>
    <Text style={{ fontFamily: serif, fontSize: '32px', lineHeight: '1', color: c.ink, margin: 0 }}>ORVELL</Text>
    <Text style={{ fontFamily: sans, fontSize: '9px', letterSpacing: '3px', color: c.ink, margin: '8px 0 0' }}>STUDIO</Text>
  </Section>
)

export const Summary = ({ rows }: { rows: [string, string][] }) => (
  <Section style={{ backgroundColor: c.ivory, border: `1px solid ${c.line}`, padding: '8px 22px', margin: '6px 0 4px' }}>
    <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ borderCollapse: 'collapse' }}>
      <tbody>
        {rows.map(([label, value], i) => (
          <tr key={label}>
            <td style={{ fontFamily: sans, fontSize: '12px', color: c.muted, padding: '13px 0', borderTop: i ? `1px solid ${c.line}` : 'none', width: '45%', verticalAlign: 'top' }}>{label}</td>
            <td style={{ fontFamily: sans, fontSize: '14px', color: c.ink, padding: '13px 0', borderTop: i ? `1px solid ${c.line}` : 'none', textAlign: 'right', wordBreak: 'break-word' }}>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </Section>
)

export const Rule = () => <Hr style={hr} />
export const A = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} style={link}>{children}</Link>
