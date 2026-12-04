import hero from '@/assets/wedding-hero.asset.json';
import bride from '@/assets/bride-editorial.asset.json';
import couple from '@/assets/couple.asset.json';
import reception from '@/assets/reception.asset.json';
import candid from '@/assets/candid.asset.json';
import details from '@/assets/details.asset.json';
export const photos = { hero:hero.url, bride:bride.url, couple:couple.url, reception:reception.url, candid:candid.url, details:details.url };
export const services = [
 { title:'Photo Culling', description:'Thoughtful selection of the strongest photographs, preserving the story of the day.', detail:'We look beyond the technically perfect frame to the moments that matter. Duplicates, missed focus and unnecessary frames are removed, while genuine emotion, meaningful details and the rhythm of the day remain.' },
 { title:'Wedding Gallery Editing', description:'Consistent, scene-aware colour and exposure, from the first look to the last dance.', detail:'From changing daylight to the warmth of the reception, each scene receives considered colour, exposure and tonal adjustments. The full collection feels cohesive without losing the atmosphere of each moment.' },
 { title:'Hero Image Retouching', description:'A considered finishing touch for your portraits and portfolio-worthy moments.', detail:'Selected photographs receive closer attention: subtle skin refinement, distracting elements and the small details that make a difference. The intention is always natural, sensitive finishing—not an overworked image.' },
 { title:'Style Matching', description:'Your signature look, carefully understood and carried through every image.', detail:'We take time to understand your finished work, reference galleries and creative preferences. Your approach to colour, contrast and skin tones guides the edit, so the result feels recognisably yours.' },
];
export const gallery = [
 { src:photos.couple, category:'Bride & Groom', alt:'A newlywed couple laughing together in a garden' },
 { src:photos.bride, category:'Bride & Groom', alt:'An editorial bridal portrait with an ivory rose bouquet' },
 { src:photos.reception, category:'Reception', alt:'A candlelit wedding reception table with flowers and linen' },
 { src:photos.candid, category:'Ceremony', alt:'Newlyweds leaving a ceremony beneath falling confetti' },
 { src:photos.details, category:'Details', alt:'Wedding rings, ivory flowers and stationery on silk' },
 { src:photos.hero, category:'Candid Moments', alt:'A couple sharing a quiet moment in a country garden' },
];
export function pageHead(title:string, description:string, image?:string) {
 return { meta:[{title:`${title} | Everstill Studio`},{name:'description',content:description},{property:'og:title',content:`${title} | Everstill Studio`},{property:'og:description',content:description},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'},...(image ? [{property:'og:image',content:image},{name:'twitter:image',content:image}] : [])] };
}
