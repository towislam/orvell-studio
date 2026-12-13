import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { CONTACT, Rule, Summary, Wordmark, button, container, eyebrow, h1, h2, main, p, small } from './shared'

export interface NewOrderAdminProps {
  orderReference?: string
  orderUrl?: string
  packageName?: string
  photographs?: string
  amountPaid?: string
  customerName?: string
  businessName?: string
  customerEmail?: string
  customerPhone?: string
  weddingDate?: string
  stylePreferences?: string
}

const missing = 'Not provided at checkout'
const awaiting = 'Awaiting customer upload'

const NewOrderAdmin = (o: NewOrderAdminProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>{`${o.packageName ?? 'Package'} · ${o.amountPaid ?? ''} · ${o.customerName ?? 'New customer'}`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Admin notification</Text>
        <Heading style={h1}>New paid order {o.orderReference ?? ''}</Heading>
        <Text style={p}>Stripe has confirmed the payment and the order has been created. A confirmation email has been sent to the customer separately.</Text>
        <Heading as="h2" style={h2}>Order</Heading>
        <Summary rows={[
          ['Order reference', o.orderReference ?? '—'],
          ['Package', o.packageName ?? '—'],
          ['Edited photographs', o.photographs ?? '—'],
          ['Amount paid', o.amountPaid ?? '—'],
        ]} />
        <Rule />
        <Heading as="h2" style={h2}>Customer</Heading>
        <Summary rows={[
          ['Name', o.customerName ?? '—'],
          ['Business', o.businessName ?? '—'],
          ['Email', o.customerEmail ?? '—'],
          ['Phone', o.customerPhone || missing],
        ]} />
        <Rule />
        <Heading as="h2" style={h2}>Project information</Heading>
        <Summary rows={[
          ['Wedding date', o.weddingDate || awaiting],
          ['Style preferences', o.stylePreferences || awaiting],
        ]} />
        {o.orderUrl ? (
          <Text style={{ ...p, margin: '30px 0 8px' }}><Button href={o.orderUrl} style={button}>Open order in admin</Button></Text>
        ) : null}
        <Text style={small}>You will be asked to sign in as the administrator.</Text>
        <Rule />
        <Text style={small}>Sent automatically by the ORVELL Studio order system. Replying to this email does not reach the customer.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: NewOrderAdmin,
  subject: (data: Record<string, any>) => `New paid order ${data['orderReference'] ?? ''}`.trim(),
  displayName: 'Admin new order notification',
  // Always goes to the studio inbox, whatever the caller passes.
  to: CONTACT,
  previewData: { orderReference: 'ORV-2026-0001', orderUrl: 'https://orvellstudio.com/admin/orders/example', packageName: 'SIGNATURE', photographs: '800', amountPaid: '£320.00', customerName: 'Emma Clarke', businessName: 'Emma Clarke Photography', customerEmail: 'emma@example.com' },
} satisfies TemplateEntry
