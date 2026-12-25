import type { ComponentType } from 'react'
import { template as orderConfirmation } from './order-confirmation'
import { template as newOrderAdmin } from './new-order-admin'
import { template as uploadInstructions } from './upload-instructions'
import { template as filesReceived } from './files-received'
import { template as deliveryReadyAdmin } from './delivery-ready-admin'
import { template as deliverySent } from './delivery-sent'
import { template as accountReady } from './account-ready'
import { template as automationAlert } from './automation-alert'
import { template as newEnquiryAdmin } from './new-enquiry-admin'
import { template as enquiryReply } from './enquiry-reply'
import { template as trialOffer } from './trial-offer'

export interface TemplateEntry {
  component: ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  displayName?: string
  previewData?: Record<string, any>
  /** Fixed recipient — overrides caller-provided recipientEmail when set. */
  to?: string
}

/**
 * Template registry — maps template names to their React Email components.
 * Import and register new templates here after creating them in this directory.
 *
 * Example:
 *   import { template as welcomeTemplate } from './welcome'
 *   // then add to TEMPLATES: 'welcome': welcomeTemplate
 */
export const TEMPLATES: Record<string, TemplateEntry> = {
  'order-confirmation': orderConfirmation,
  'new-order-admin': newOrderAdmin,
  'upload-instructions': uploadInstructions,
  'files-received': filesReceived,
  'delivery-ready-admin': deliveryReadyAdmin,
  'delivery-sent': deliverySent,
  'account-ready': accountReady,
  'automation-alert': automationAlert,
  'new-enquiry-admin': newEnquiryAdmin,
  'enquiry-reply': enquiryReply,
  'trial-offer': trialOffer,
}
