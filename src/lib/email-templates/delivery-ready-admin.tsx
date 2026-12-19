import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { CONTACT, Rule, Summary, Wordmark, button, container, eyebrow, h1, main, p, small } from './shared'

export interface DeliveryReadyAdminProps {
  orderReference?: string
  orderUrl?: string
  deliveryVersion?: string
  photographs?: string
  businessName?: string
}

const DeliveryReadyAdmin = (o: DeliveryReadyAdminProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>{`${o.orderReference ?? 'An order'} is ready for your quality check.`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Ready for QC</Text>
        <Heading style={h1}>{o.orderReference ?? 'An order'} is ready for your review</Heading>
        <Text style={p}>Production has finished and the delivery is waiting for you. Nothing is released to the photographer until you approve it.</Text>
        <Summary rows={[
          ['Order reference', o.orderReference ?? '—'],
          ['Photographer', o.businessName ?? '—'],
          ['Version', o.deliveryVersion ?? '—'],
          ['Photographs', o.photographs ?? '—'],
        ]} />
        {o.orderUrl ? (
          <Text style={{ ...p, margin: '30px 0 8px' }}><Button href={o.orderUrl} style={button}>Review and decide</Button></Text>
        ) : null}
        <Text style={small}>You will be asked to sign in as the administrator.</Text>
        <Rule />
        <Text style={small}>Sent automatically by the ORVELL Studio order system.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: DeliveryReadyAdmin,
  subject: (data: Record<string, any>) => `Ready for QC: ${data['orderReference'] ?? 'order'}`,
  displayName: 'Admin ready for QC notification',
  to: CONTACT,
  previewData: { orderReference: 'ORV-2026-0001', orderUrl: 'https://orvellstudio.com/admin/orders/example', deliveryVersion: 'v1', photographs: '800', businessName: 'Emma Clarke Photography' },
} satisfies TemplateEntry
