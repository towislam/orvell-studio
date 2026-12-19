import React from 'react'
import { Body, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { A, CONTACT, Rule, SITE, Summary, Wordmark, container, eyebrow, h1, h2, main, p, small } from './shared'

export interface DeliverySentProps {
  name?: string
  orderReference?: string
  photographs?: string
}

const DeliverySent = ({ name, orderReference, photographs }: DeliverySentProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>Your edited photographs{orderReference ? ` for ${orderReference}` : ''} have been sent.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Delivery</Text>
        <Heading style={h1}>Your edited photographs have been sent.</Heading>
        <Text style={p}>{name ? `Dear ${name},` : 'Hello,'}</Text>
        <Text style={p}>Your gallery has passed our final quality check and has been sent to this email address through MASV. Please look for a separate email from MASV containing your secure download link.</Text>
        <Summary rows={[
          ['Order reference', orderReference ?? '—'],
          ['Photographs delivered', photographs ?? '—'],
        ]} />
        <Text style={p}>Please download your files promptly and keep your own copy.</Text>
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
  subject: (data: Record<string, any>) => data['orderReference'] ? `Your ORVELL Studio delivery for ${data['orderReference']} has been sent` : 'Your ORVELL Studio delivery has been sent',
  displayName: 'Customer delivery notification',
  previewData: { name: 'Emma Clarke', orderReference: 'ORV-2026-0001', photographs: '800' },
} satisfies TemplateEntry
