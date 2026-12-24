import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { A, CONTACT, Rule, SITE, Summary, Wordmark, button, container, eyebrow, h1, h2, main, p, small } from './shared'

export interface UploadInstructionsProps {
  name?: string
  orderReference?: string
  packageName?: string
  photographs?: string
  uploadUrl?: string
  expiresOn?: string
  /** The most photographs this order may upload (free trial only). */
  uploadLimit?: number
}

const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <Text style={p}><span style={{ color: '#4d5239' }}>{String(n).padStart(2, '0')}</span>&nbsp;&nbsp;{children}</Text>
)

const UploadInstructions = ({ name, orderReference, packageName, photographs, uploadUrl, expiresOn, uploadLimit }: UploadInstructionsProps) => (
  <Html lang="en-GB" dir="ltr">
    <Head />
    <Preview>How to send us your original photographs{orderReference ? ` for ${orderReference}` : ''}.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Wordmark />
        <Text style={eyebrow}>Upload instructions</Text>
        <Heading style={h1}>Please send us your original photographs.</Heading>
        <Text style={p}>{name ? `Dear ${name},` : 'Hello,'}</Text>
        <Text style={p}>Thank you for your order. We receive your original photographs through MASV, a secure file transfer service. Your work begins once your files and editing instructions have arrived.</Text>
        <Summary rows={[
          ['Order reference', orderReference ?? '—'],
          ['Package', packageName ?? '—'],
          ['Edited photographs', photographs ?? '—'],
          ...(expiresOn ? [['Upload link valid until', expiresOn] as [string, string]] : []),
        ]} />
        {uploadUrl ? <Text style={{ ...p, margin: '30px 0 8px' }}><Button href={uploadUrl} style={button}>Open the secure upload page</Button></Text> : null}
        <Rule />
        <Heading as="h2" style={h2}>How to upload</Heading>
        <Step n={1}>Open your personal upload page using the button above. The link belongs to this order only, so your order reference is attached automatically. No MASV account is needed.</Step>
        <Step n={2}>Complete the project information form: your wedding date, project name and editing style. Editing preferences and special instructions are optional.</Step>
        <Step n={3}>{uploadLimit ? `Add up to ${uploadLimit} original photographs from one wedding.` : 'Add your original photographs for this order.'} You can select individual files or a whole folder.</Step>
        <Step n={4}>If you would like us to match a style (optional), put a few edited photographs you love in a folder named <strong>Reference</strong> and add that folder too. We use them only as a guide to the style: they are not edited or delivered. Please include only photographs you are allowed to share.</Step>
        <Step n={5}>Start the upload and keep the page open until it confirms that your photographs have been received. Large uploads can take some time, depending on your connection.</Step>
        <Text style={p}>If your upload is interrupted, open the same link again and start it again. The link can be used for one completed upload{expiresOn ? ` and is valid until ${expiresOn}` : ''}; if you need a new one, reply to this email.</Text>
        <Text style={p}>Please keep your own backup copies of all original photographs before uploading them.</Text>
        <Rule />
        <Heading as="h2" style={h2}>What happens after you upload</Heading>
        <Text style={p}>We check that your files and instructions have arrived and are complete, and we will write to you if anything is missing. We then begin work on your gallery.</Text>
        <Text style={p}>Our target turnaround is 2–3 working days after all required files and editing instructions have been received, subject to project size and workload. This is a target, not a guarantee.</Text>
        <Text style={p}>Your finished gallery is delivered to you through MASV using a secure download link.</Text>
        <Rule />
        <Heading as="h2" style={h2}>Need help?</Heading>
        <Text style={p}>Reply to this email or write to us at <A href={`mailto:${CONTACT}`}>{CONTACT}</A>, quoting your order reference.</Text>
        <Rule />
        <Text style={small}>ORVELL Studio · <A href={SITE}>orvellstudio.com</A></Text>
        <Text style={small}>You are receiving this email because you placed an order with ORVELL Studio.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: UploadInstructions,
  subject: (data: Record<string, any>) => data['orderReference'] ? `Upload your photographs for ORVELL Studio order ${data['orderReference']}` : 'Upload your photographs for your ORVELL Studio order',
  displayName: 'Customer upload instructions',
  previewData: { name: 'Emma Clarke', orderReference: 'ORV-2026-0001', packageName: 'SIGNATURE', photographs: '800', uploadUrl: 'https://orvellstudio.com/upload/preview', expiresOn: '2 January 2027' },
} satisfies TemplateEntry
