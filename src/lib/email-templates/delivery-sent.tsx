import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { A, CONTACT, Rule, SITE, Summary, Wordmark, button, container, eyebrow, h1, h2, main, p, small } from './shared'

export interface DeliverySentProps {
  name?: string
  orderReference?: string
  photographs?: string
  /** The customer's own download address. The email is never sent without it. */
  downloadUrl?: string
  /** The last day the download link works, already formatted (e.g. "5 February 2027"). Omitted when unknown. */
  availableUntil?: string
}

const DeliverySent = ({ name, orderReference, photographs, downloadUrl, availableUntil }: DeliverySentProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>Your edited photographs{orderReference ? ` for ${orderReference}` : ''} are ready to download.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Delivery</Text>
        <Heading style={h1}>Your edited photographs are ready!</Heading>
        <Text style={p}>{name ? `Dear ${name},` : 'Hello,'}</Text>
        <Text style={p}>Your gallery has passed our final quality check and is now ready for download.</Text>
        <Summary rows={[
          ['Order reference', orderReference ?? '—'],
          ['Photographs delivered', photographs ?? '—'],
        ]} />
        {downloadUrl ? (
          <>
            <Text style={{ ...p, margin: '26px 0 0' }}>Click the button below to securely download your photographs.</Text>
            <Text style={{ ...p, margin: '18px 0 8px' }}><Button href={downloadUrl} style={button}>Download Your Photographs</Button></Text>
            {availableUntil ? <Text style={p}>This download link is available until <strong>{availableUntil}</strong>. Please download your photographs before then.</Text> : null}
          </>
        ) : null}
        <Rule />
        <Heading as="h2" style={h2}>Keep this link private</Heading>
        <Text style={p}>This link gives access to your photographs. Please do not forward this email or share the link with anyone who should not have them, and download your files promptly and keep your own copy.</Text>
        <Rule />
        <Heading as="h2" style={h2}>Questions?</Heading>
        <Text style={p}>Reply to this email or write to us at <A href={`mailto:${CONTACT}`}>{CONTACT}</A>, quoting your order reference.</Text>
        <Rule />
        <Text style={small}>ORVELL Studio · <A href={SITE}>orvellstudio.com</A></Text>
        <Text style={small}>You are receiving this email because you placed an order with ORVELL Studio.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: DeliverySent,
  subject: (data: Record<string, any>) => data['orderReference'] ? `Your ORVELL Studio photographs for ${data['orderReference']} are ready to download` : 'Your ORVELL Studio photographs are ready to download',
  displayName: 'Customer delivery email',
  previewData: { name: 'Emma Clarke', orderReference: 'ORV-2026-0001', photographs: '800', downloadUrl: 'https://orvellstudio.com' },
} satisfies TemplateEntry
