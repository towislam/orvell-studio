import React from 'react'
import { Body, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { Rule, Wordmark, container, eyebrow, h1, main, p, small } from './shared'

export interface EnquiryReplyProps {
  name?: string
  reply?: string
  original?: string
}

const EnquiryReply = (o: EnquiryReplyProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>A reply to your message to ORVELL Studio.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Your enquiry</Text>
        <Heading style={h1}>{o.name ? `Hello ${o.name},` : 'Hello,'}</Heading>
        <Text style={{ ...p, whiteSpace: 'pre-wrap' }}>{o.reply ?? ''}</Text>
        <Text style={p}>ORVELL Studio</Text>
        <Rule />
        {o.original ? (
          <>
            <Text style={small}>Your message to us:</Text>
            <Text style={{ ...small, whiteSpace: 'pre-wrap' }}>{o.original}</Text>
          </>
        ) : null}
        <Text style={small}>To answer, simply reply to this email.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: EnquiryReply,
  subject: 'Re: your message to ORVELL Studio',
  displayName: 'Reply to a website enquiry',
  previewData: { name: 'Emma Clarke', reply: 'Thank you for your message.\n\nA gallery of 800 photographs usually takes a few days.', original: 'Hello, could you tell me how long a gallery of 800 photographs takes?' },
} satisfies TemplateEntry
