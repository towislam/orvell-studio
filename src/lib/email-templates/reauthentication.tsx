import * as React from 'react'
import { Text } from '@react-email/components'
import { AuthEmail, P } from './auth-layout'
import { c, serif } from './shared'

interface ReauthenticationEmailProps {
  token: string
}

export const ReauthenticationEmail = ({ token }: ReauthenticationEmailProps) => (
  <AuthEmail preview="Your ORVELL Studio verification code" label="Your account" title="Confirm it is you." note="This code expires shortly. If you did not ask for it, you can safely ignore this email.">
    <P>Enter this code to confirm your identity:</P>
    <Text style={{ fontFamily: serif, fontSize: '30px', letterSpacing: '4px', color: c.ink, margin: '0 0 20px' }}>{token}</Text>
  </AuthEmail>
)

export default ReauthenticationEmail
