import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { CONTACT, Rule, Wordmark, button, container, eyebrow, h1, main, p, small } from './shared'

export interface AutomationAlertProps {
  title?: string
  detail?: string
  actionUrl?: string
  actionLabel?: string
}

const AutomationAlert = (o: AutomationAlertProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>{o.title ?? 'An automated step needs your attention.'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Needs your attention</Text>
        <Heading style={h1}>{o.title ?? 'An automated step did not complete'}</Heading>
        <Text style={p}>{o.detail ?? 'Please check the admin dashboard.'}</Text>
        {o.actionUrl ? (
          <Text style={{ ...p, margin: '30px 0 8px' }}><Button href={o.actionUrl} style={button}>{o.actionLabel ?? 'Open admin'}</Button></Text>
        ) : null}
        <Rule />
        <Text style={small}>Sent automatically by the ORVELL Studio order system. No customer details are included in this email.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: AutomationAlert,
  subject: (data: Record<string, any>) => `Attention needed: ${data['title'] ?? 'automated step did not complete'}`,
  displayName: 'Admin automation alert',
  to: CONTACT,
  previewData: { title: 'A paid payment has not become an order', detail: 'Stripe confirmed a payment that could not be turned into an order. It is listed under Payment Exceptions.', actionUrl: 'https://orvellstudio.com/admin/payment-exceptions', actionLabel: 'Review payment exceptions' },
} satisfies TemplateEntry
