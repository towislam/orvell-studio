import React from 'react'
import { Body, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { A, CONTACT, Rule, SITE, Summary, Wordmark, container, eyebrow, h1, h2, main, p, small } from './shared'

export interface FilesReceivedProps {
  name?: string
  orderReference?: string
  projectName?: string
  /** 'yes' only when the customer answered YES on the upload page; anything else leaves the section out. */
  portfolioPermission?: string
}

const FilesReceived = ({ name, orderReference, projectName, portfolioPermission }: FilesReceivedProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>We have received your photographs{orderReference ? ` for ${orderReference}` : ''}.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Files received</Text>
        <Heading style={h1}>We have received your photographs.</Heading>
        <Text style={p}>{name ? `Dear ${name},` : 'Hello,'}</Text>
        <Text style={p}>Your upload completed successfully and your original photographs and project information are now with us.</Text>
        <Summary rows={[
          ['Order reference', orderReference ?? '—'],
          ...(projectName ? [['Project', projectName] as [string, string]] : []),
        ]} />
        <Rule />
        <Heading as="h2" style={h2}>What happens next</Heading>
        <Text style={p}>We check that everything we need is included and will write to you if anything is missing. Your project then joins our editing queue.</Text>
        <Text style={p}>Our target turnaround is 2–3 working days after all required files and editing instructions have been received, subject to project size and workload. This is a target, not a guarantee.</Text>
        <Text style={p}>Your finished gallery is delivered to you through MASV using a secure download link.</Text>
        {portfolioPermission === 'yes' && (
          <>
            <Rule />
            <Heading as="h2" style={h2}>Portfolio &amp; marketing permission</Heading>
            <Text style={p}>Thank you for allowing ORVELL Studio to showcase selected photographs from your project.</Text>
            <Text style={p}>Your permission allows us to consider selected images for our website, portfolio, social media and marketing materials.</Text>
            <Text style={p}>We will only use selected photographs for these purposes and will handle them in accordance with our privacy policy.</Text>
            <Text style={p}>If you wish to withdraw your permission, please contact <A href={`mailto:${CONTACT}`}>{CONTACT}</A>.</Text>
          </>
        )}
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
  component: FilesReceived,
  subject: (data: Record<string, any>) => data['orderReference'] ? `We have received your photographs for ${data['orderReference']}` : 'We have received your photographs',
  displayName: 'Customer files received',
  previewData: { name: 'Emma Clarke', orderReference: 'ORV-2026-0001', projectName: 'Clarke & Shaw wedding' },
} satisfies TemplateEntry
