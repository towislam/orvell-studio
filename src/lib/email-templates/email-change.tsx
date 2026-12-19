import * as React from 'react'
import { AuthEmail, P } from './auth-layout'

interface EmailChangeEmailProps {
  siteName: string
  oldEmail: string
  email: string
  newEmail: string
  confirmationUrl: string
}

export const EmailChangeEmail = ({ siteName, oldEmail, newEmail, confirmationUrl }: EmailChangeEmailProps) => (
  <AuthEmail preview={`Confirm your new email address for ${siteName}`} label="Your account" title="Confirm your new email address." action={{ href: confirmationUrl, label: 'Confirm email change' }} note="If you did not ask for this change, please secure your account straight away.">
    <P>You asked to change the email address of your {siteName} account{oldEmail && newEmail ? ` from ${oldEmail} to ${newEmail}` : ''}. Use the button below to confirm the change.</P>
  </AuthEmail>
)

export default EmailChangeEmail
