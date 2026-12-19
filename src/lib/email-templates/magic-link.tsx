import * as React from 'react'
import { AuthEmail, P } from './auth-layout'

interface MagicLinkEmailProps {
  siteName: string
  confirmationUrl: string
}

export const MagicLinkEmail = ({ siteName, confirmationUrl }: MagicLinkEmailProps) => (
  <AuthEmail preview={`Your sign-in link for ${siteName}`} label="Sign in" title="Your sign-in link." action={{ href: confirmationUrl, label: 'Sign in' }} note="If you did not ask for this link, you can safely ignore this email.">
    <P>Use the button below to sign in to your {siteName} account. The link expires shortly and can be used once.</P>
  </AuthEmail>
)

export default MagicLinkEmail
