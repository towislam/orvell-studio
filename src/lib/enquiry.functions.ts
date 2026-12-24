import { createServerFn } from '@tanstack/react-start';
import { enquirySchema } from './enquiry-schema';
export const submitEnquiry = createServerFn({ method:'POST' })
 .inputValidator((input:unknown)=>enquirySchema.parse(input))
 .handler(async ({data})=>{
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const {company_url: _honeypot,...submission}=data;
  const {data:saved,error}=await supabaseAdmin.from('contact_submissions').insert(submission).select('id').single();
  if(error) throw new Error('Your enquiry could not be saved. Please try again.');
  // The enquiry is already saved: this never throws, so an email problem cannot lose it.
  const {notifyNewEnquiry}=await import('./notifications.server');
  await notifyNewEnquiry(saved.id,submission);
  return {success:true};
 });
