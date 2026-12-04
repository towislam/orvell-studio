import { z } from 'zod';
export const enquirySchema = z.object({
 name:z.string().trim().min(1).max(150), business_name:z.string().trim().min(1).max(200),
 email:z.email().max(254), website:z.string().trim().max(500),
 service:z.enum(['Photo Culling','Wedding Gallery Editing','Hero Image Retouching','Style Matching','White-label Delivery','A combination of services']),
 photo_count:z.number().int().nonnegative().max(1000000).nullable(), message:z.string().trim().min(1).max(5000),
 company_url:z.string().max(0),
});
