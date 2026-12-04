import { createServerFn } from '@tanstack/react-start';
import { enquirySchema } from './enquiry-schema';
export const submitEnquiry = createServerFn({ method:'POST' })
 .inputValidator((input:unknown)=>enquirySchema.parse(input))
 .handler(async ({data})=>{
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const {company_url: _honeypot,...submission}=data;
  const {error}=await supabaseAdmin.from('contact_submissions').insert(submission);
  if(error) throw new Error('Your enquiry could not be saved. Please try again.');
  return {success:true};
 });
