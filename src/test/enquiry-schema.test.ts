import { describe, expect, it } from 'vitest';
import { enquiryServiceOptions, serviceNames } from '@/lib/service-catalog';
import { enquirySchema } from '@/lib/enquiry-schema';
const enquiry = {name:'Test Photographer',business_name:'Test Photography',email:'photographer@example.com',website:'',service:'Help choosing a package',photo_count:1200,message:'Please discuss my gallery.',company_url:''};
describe('Enquiry validation',()=>{
 it('accepts all seven requested fields',()=>{expect(enquirySchema.parse(enquiry).photo_count).toBe(1200);});
 it('requires a valid email',()=>{expect(enquirySchema.safeParse({...enquiry,email:'not-an-email'}).success).toBe(false);});
 it.each(enquiryServiceOptions)('accepts the option %s',(service)=>{expect(enquirySchema.safeParse({...enquiry,service}).success).toBe(true);});
 it('no longer lists the services one by one',()=>{for(const service of [...serviceNames,'A combination of services'])expect(enquirySchema.safeParse({...enquiry,service}).success).toBe(false);});
 it('rejects an unknown service',()=>{expect(enquirySchema.safeParse({...enquiry,service:'Unknown'}).success).toBe(false);});
 it('rejects filled spam trap',()=>{expect(enquirySchema.safeParse({...enquiry,company_url:'spam'}).success).toBe(false);});
});