import * as React from 'react'
import { AuthEmail, P } from './auth-layout'

interface SignupEmailProps {
  siteName: string
  siteUrl: string
  recipient: string
  confirmationUrl: string
}

export const SignupEmail = ({ siteName, recipient, confirmationUrl }: SignupEmailProps) => (
  <AuthEmail preview={`Confirm your email address for ${siteName}`} label="Your account" title="Confirm your email address." action={{ href: confirmationUrl, label: 'Confirm email address' }} note="If you did not create an account, you can safely ignore this email.">
    <P>Please confirm that {recipient} is your email address to finish setting up your {siteName} account.</P>
  </AuthEmail>
)

export default SignupEmail
