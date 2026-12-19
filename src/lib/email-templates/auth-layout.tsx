import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import { A, CONTACT, Rule, SITE, Wordmark, button, container, eyebrow, h1, main, p, small } from './shared'

/** One frame for every sign-in email, so they match the order emails. */
export const AuthEmail = ({ preview, label, title, children, action, note }: { preview: string; label: string; title: string; children: React.ReactNode; action?: { href: string; label: string }; note: string }) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>{preview}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>{label}</Text>
        <Heading style={h1}>{title}</Heading>
        {children}
        {action ? <Text style={{ ...p, margin: '30px 0 8px' }}><Button href={action.href} style={button}>{action.label}</Button></Text> : null}
        <Rule />
        <Text style={small}>{note}</Text>
        <Text style={small}>Questions? Write to us at <A href={`mailto:${CONTACT}`}>{CONTACT}</A>.</Text>
        <Text style={small}>ORVELL Studio · <A href={SITE}>orvellstudio.com</A></Text>
      </Container>
    </Body>
  </Html>
)

export const P = ({ children }: { children: React.ReactNode }) => <Text style={p}>{children}</Text>
