// Shared by service displays and enquiry validation; contains no media imports.
export const serviceNames = ['Photo Culling', 'Wedding Gallery Editing', 'Personalised Style Matching', 'White-label Delivery'] as const;
// What a contact form message is about. Every package includes all services, so they are not listed one by one.
export const enquiryServiceOptions = ['A question before ordering', 'Help choosing a package', 'A larger or custom collection', 'An existing order', 'Something else'] as const;
const descriptions = [
 "Carefully selecting the strongest photographs, removing duplicates and unwanted images while preserving the complete story of the wedding.",
 "Professional full-gallery editing, including consistent colour grading, exposure correction and a polished finish that complements the photographer's work.",
 "Understanding and matching each photographer's established editing style, creative preferences and visual identity.",
 "Delivering completed photographs under the photographer's own brand, allowing them to provide the finished work to their clients as their own studio's work.",
] as const;
export const services = serviceNames.map((title, index) => ({ title, description: descriptions[index] ?? '', detail: descriptions[index] ?? '' }));
