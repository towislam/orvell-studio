import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { CONTACT, Rule, Summary, Wordmark, button, container, eyebrow, h1, h2, main, p, small } from './shared'

export interface NewEnquiryAdminProps {
  name?: string
  businessName?: string
  email?: string
  service?: string
  photographs?: string
  website?: string
  message?: string
  messagesUrl?: string
}

const NewEnquiryAdmin = (o: NewEnquiryAdminProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>{`${o.name ?? 'Someone'} sent a message through the website.`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>New message</Text>
        <Heading style={h1}>{o.name ?? 'Someone'} sent you a message</Heading>
        <Text style={{ ...p, whiteSpace: 'pre-wrap' }}>{o.message ?? ''}</Text>
        {o.messagesUrl ? (
          <Text style={{ ...p, margin: '30px 0 8px' }}><Button href={o.messagesUrl} style={button}>Reply in admin</Button></Text>
        ) : null}
        <Rule />
        <Heading as="h2" style={h2}>Details</Heading>
        <Summary rows={[
          ['Name', o.name ?? '—'],
          ['Business', o.businessName ?? '—'],
          ['Email', o.email ?? '—'],
          ['Service', o.service ?? '—'],
          ['Photographs', o.photographs || 'Not given'],
          ['Website or Instagram', o.website || 'Not given'],
        ]} />
        <Rule />
        <Text style={small}>Sent automatically by the ORVELL Studio website contact form. Replying to this email also reaches the customer, but only replies sent in admin are kept there.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: NewEnquiryAdmin,
  // The name comes from a public form, so line breaks are removed before it goes into a subject.
  subject: (data: Record<string, any>) => `New message from ${String(data['name'] ?? 'the website').replace(/\s+/g, ' ').slice(0, 80)}`,
  displayName: 'Admin new message notification',
  // Always goes to the studio inbox, whatever the caller passes.
  to: CONTACT,
  previewData: { name: 'Emma Clarke', businessName: 'Emma Clarke Photography', email: 'emma@example.com', service: 'Wedding gallery editing', photographs: '800', website: '', message: 'Hello, could you tell me how long a gallery of 800 photographs takes?', messagesUrl: 'https://orvellstudio.com/admin/messages' },
} satisfies TemplateEntry
