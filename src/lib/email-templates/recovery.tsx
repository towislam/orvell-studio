import * as React from 'react'
import { AuthEmail, P } from './auth-layout'

interface RecoveryEmailProps {
  siteName: string
  confirmationUrl: string
}

export const RecoveryEmail = ({ siteName, confirmationUrl }: RecoveryEmailProps) => (
  <AuthEmail preview={`Choose a password for your ${siteName} account`} label="Your account" title="Choose your password." action={{ href: confirmationUrl, label: 'Choose a password' }} note="If you did not ask for this email, you can safely ignore it. Your password will not be changed.">
    <P>We received a request to set or reset the password for your {siteName} account. Use the button below to choose a new password.</P>
  </AuthEmail>
)

export default RecoveryEmail
