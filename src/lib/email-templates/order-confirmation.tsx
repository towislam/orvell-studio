import React from 'react'
import { Body, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { A, CONTACT, Rule, SITE, Summary, Wordmark, container, eyebrow, h1, h2, main, p, small } from './shared'

export interface OrderConfirmationProps {
  name?: string
  orderReference?: string
  packageName?: string
  photographs?: string
  amountPaid?: string
  /** An owner test order: no payment was taken, so the email never says one was received. */
  ownerTest?: boolean
}

const steps = [
  'We will send you the secure MASV upload instructions in a separate email, now that your payment has been received.',
  'When you upload your photographs, please complete the project information form, including your wedding date, project name, editing preferences and special editing instructions.',
  'Once we have everything we need, we begin work on your gallery. Our target turnaround is 2–3 working days after all required files and editing instructions have been received, subject to project size and workload. This is a target, not a guarantee.',
  'Your finished gallery is delivered to you through MASV using a secure download link.',
]

const OrderConfirmation = ({ name, orderReference, packageName, photographs, amountPaid, ownerTest }: OrderConfirmationProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>We have received your order{orderReference ? ` ${orderReference}` : ''}. Here is what happens next.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Order confirmation</Text>
        <Heading style={h1}>Thank you. We have received your order.</Heading>
        <Text style={p}>{name ? `Dear ${name},` : 'Hello,'}</Text>
        <Text style={p}>{ownerTest ? 'This is an ORVELL Studio owner test order. No payment was taken. Your order is confirmed and everything else works exactly as for a customer.' : 'Your payment has been received and your order with ORVELL Studio is confirmed. Please keep this email for your records.'}</Text>
        <Summary rows={[
          ['Order reference', orderReference ?? '—'],
          ['Package', packageName ?? '—'],
          ['Edited photographs', photographs ?? '—'],
          ownerTest ? ['Payment', 'None (owner test order)'] : ['Amount paid', amountPaid ?? '—'],
        ]} />
        <Rule />
        <Heading as="h2" style={h2}>What happens next</Heading>
        {(ownerTest ? [(steps[0] ?? '').replace(', now that your payment has been received', ''), ...steps.slice(1)] : steps).map((step, i) => (
          <Text key={i} style={p}><span style={{ color: '#4d5239' }}>{String(i + 1).padStart(2, '0')}</span>&nbsp;&nbsp;{step}</Text>
        ))}
        <Text style={p}>Please keep your own backup copies of all original photographs before uploading them.</Text>
        <Rule />
        <Heading as="h2" style={h2}>Questions?</Heading>
        <Text style={p}>Reply to this email or write to us at <A href={`mailto:${CONTACT}`}>{CONTACT}</A>, quoting your order reference.</Text>
        <Rule />
        <Text style={small}>ORVELL Studio · <A href={SITE}>orvellstudio.com</A></Text>
        <Text style={small}><A href={`${SITE}/terms-and-conditions`}>Terms &amp; Conditions</A> · <A href={`${SITE}/refund-policy`}>Refund &amp; Cancellation Policy</A> · <A href={`${SITE}/privacy-policy`}>Privacy Policy</A></Text>
        <Text style={small}>You are receiving this email because you placed an order with ORVELL Studio.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: OrderConfirmation,
  subject: (data: Record<string, any>) => data['orderReference'] ? `Your ORVELL Studio order ${data['orderReference']} is confirmed` : 'Your ORVELL Studio order is confirmed',
  displayName: 'Customer order confirmation',
  previewData: { name: 'Emma Clarke', orderReference: 'ORV-2026-0001', packageName: 'SIGNATURE', photographs: '800', amountPaid: '£320.00' },
} satisfies TemplateEntry
