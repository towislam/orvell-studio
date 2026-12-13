import { describe, expect, it } from 'vitest';
import { enquirySchema } from '@/lib/enquiry-schema';
const enquiry = {name:'Test Photographer',business_name:'Test Photography',email:'photographer@example.com',website:'',service:'Photo Culling',photo_count:1200,message:'Please discuss my gallery.',company_url:''};
describe('Enquiry validation',()=>{
 it('accepts all seven requested fields',()=>{expect(enquirySchema.parse(enquiry).photo_count).toBe(1200);});
 it('requires a valid email',()=>{expect(enquirySchema.safeParse({...enquiry,email:'not-an-email'}).success).toBe(false);});
 it.each(['Photo Culling','Wedding Gallery Editing','Personalised Style Matching','White-label Delivery'])('accepts the approved service %s',(service)=>{expect(enquirySchema.safeParse({...enquiry,service}).success).toBe(true);});
 it('rejects the removed retouching service',()=>{expect(enquirySchema.safeParse({...enquiry,service:'Hero Image Retouching'}).success).toBe(false);});
 it('rejects the outdated style matching name',()=>{expect(enquirySchema.safeParse({...enquiry,service:'Style Matching'}).success).toBe(false);});
 it('keeps the existing combination enquiry choice',()=>{expect(enquirySchema.safeParse({...enquiry,service:'A combination of services'}).success).toBe(true);});
 it('rejects an unknown service',()=>{expect(enquirySchema.safeParse({...enquiry,service:'Unknown'}).success).toBe(false);});
 it('rejects filled spam trap',()=>{expect(enquirySchema.safeParse({...enquiry,company_url:'spam'}).success).toBe(false);});
});