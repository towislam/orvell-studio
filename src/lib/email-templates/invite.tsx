import * as React from 'react'
import { AuthEmail, P } from './auth-layout'

interface InviteEmailProps {
  siteName: string
  siteUrl: string
  confirmationUrl: string
}

export const InviteEmail = ({ siteName, confirmationUrl }: InviteEmailProps) => (
  <AuthEmail preview={`Your invitation to ${siteName}`} label="Your account" title="You have been invited." action={{ href: confirmationUrl, label: 'Accept invitation' }} note="If you were not expecting this invitation, you can safely ignore this email.">
    <P>You have been invited to a private {siteName} account. Use the button below to accept the invitation and set up your sign-in.</P>
  </AuthEmail>
)

export default InviteEmail
