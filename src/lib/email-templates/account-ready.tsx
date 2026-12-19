import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { A, CONTACT, Rule, SITE, Wordmark, button, container, eyebrow, h1, main, p, small } from './shared'

export interface AccountReadyProps {
  name?: string
  email?: string
}

const AccountReady = ({ name, email }: AccountReadyProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>Follow your ORVELL Studio orders in your private account.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Your account</Text>
        <Heading style={h1}>Follow your order online.</Heading>
        <Text style={p}>{name ? `Dear ${name},` : 'Hello,'}</Text>
        <Text style={p}>We have set up a private account{email ? ` for ${email}` : ''} where you can see your orders, payments and the progress of each project.</Text>
        <Text style={p}>To sign in for the first time, open the sign-in page, choose “Forgot or need to set your password?”, enter this email address and follow the link we send you.</Text>
        <Text style={{ ...p, margin: '30px 0 8px' }}><Button href={`${SITE}/auth`} style={button}>Open the sign-in page</Button></Text>
        <Rule />
        <Text style={p}>Questions? Write to us at <A href={`mailto:${CONTACT}`}>{CONTACT}</A>.</Text>
        <Text style={small}>ORVELL Studio · <A href={SITE}>orvellstudio.com</A></Text>
        <Text style={small}>You are receiving this email because you placed an order with ORVELL Studio.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: AccountReady,
  subject: 'Your ORVELL Studio account',
  displayName: 'Customer account ready',
  previewData: { name: 'Emma Clarke', email: 'emma@example.com' },
} satisfies TemplateEntry
