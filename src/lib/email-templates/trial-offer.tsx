import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { trialOffer, trialOfferPackages } from '@/lib/trial-offer'
import { A, CONTACT, Rule, SITE, Wordmark, button, c, container, eyebrow, h1, h2, main, p, sans, small } from './shared'

const pounds = (pence: number) => `£${pence % 100 ? (pence / 100).toFixed(2) : pence / 100}`
const cell = { fontFamily: sans, fontSize: '14px', color: c.ink, padding: '13px 0' }

const TrialOffer = ({ name }: { name?: string }) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>{`${trialOffer.percent}% off your first order with ORVELL Studio.`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Thank you</Text>
        <Heading style={h1}>{trialOffer.percent}% off your first order</Heading>
        <Text style={p}>{name ? `Dear ${name},` : 'Hello,'}</Text>
        <Text style={p}>Thank you for trying ORVELL Studio. We hope you like your edited photographs.</Text>
        <Text style={p}>If you would like the rest of your wedding edited, here is {trialOffer.percent}% off your first order. Choose how many photographs you need and the discount is already added at checkout.</Text>
        <Section style={{ backgroundColor: c.ivory, border: `1px solid ${c.line}`, padding: '8px 22px', margin: '18px 0' }}>
          <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ borderCollapse: 'collapse' }}>
            <tbody>
              {trialOfferPackages().map((item, i) => {
                const line = { ...cell, borderTop: i ? `1px solid ${c.line}` : 'none' }
                return (
                  <tr key={item.name}>
                    <td style={line}>{item.photographs.toLocaleString('en-GB')} photographs</td>
                    <td style={{ ...line, textAlign: 'right' }}><span style={{ color: c.muted, textDecoration: 'line-through' }}>{pounds(item.pricePence)}</span>&nbsp; <strong>{pounds(item.offerPence)}</strong></td>
                    <td style={{ ...line, textAlign: 'right', width: '70px' }}><A href={item.url}>Order</A></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Section>
        <Text style={p}>Your code is <strong>{trialOffer.code}</strong>. If it is not filled in, type it at checkout.</Text>
        <Text style={{ ...p, margin: '18px 0 8px' }}><Button href={`${SITE}/services`} style={button}>See What Is Included</Button></Text>
        <Rule />
        <Heading as="h2" style={h2}>Questions?</Heading>
        <Text style={p}>Reply to this email or write to us at <A href={`mailto:${CONTACT}`}>{CONTACT}</A>.</Text>
        <Rule />
        <Text style={small}>The code works once, on your first paid order. It cannot be used on an order you have already placed.</Text>
        <Text style={small}>ORVELL Studio · <A href={SITE}>orvellstudio.com</A></Text>
        <Text style={small}>You are receiving this email because you had a free trial with ORVELL Studio.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: TrialOffer,
  subject: `${trialOffer.percent}% off your first ORVELL Studio order`,
  displayName: 'Free trial discount email',
  previewData: { name: 'Emma Clarke' },
} satisfies TemplateEntry
