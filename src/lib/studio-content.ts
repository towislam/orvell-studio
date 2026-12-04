import hero from '@/assets/wedding-hero.asset.json';
import bride from '@/assets/bride-editorial.asset.json';
import couple from '@/assets/couple.asset.json';
import reception from '@/assets/reception.asset.json';
import candid from '@/assets/candid.asset.json';
import details from '@/assets/details.asset.json';
import southAsianCouple from '@/assets/south-asian-couple-stock.asset.json';
import bengaliBride from '@/assets/bengali-bride-stock.asset.json';
import nikkah from '@/assets/nikkah-stock.asset.json';
import family from '@/assets/family-stock.asset.json';
import bengaliCeremony from '@/assets/bengali-ceremony-stock.asset.json';
import weddingStage from '@/assets/wedding-stage-stock.asset.json';
import groom from '@/assets/groom-stock.asset.json';
export const photos = { hero:hero.url, bride:bride.url, couple:couple.url, reception:reception.url, candid:candid.url, details:details.url };
export const southAsianPhotos = { couple:southAsianCouple.url, bridalDetails:bengaliBride.url, nikkah:nikkah.url, family:family.url, bengaliCeremony:bengaliCeremony.url, stage:weddingStage.url, groom:groom.url };
export const services = [
 { title:'Photo Culling', description:'Thoughtful selection of the strongest photographs, preserving the story of the day.', detail:'We look beyond the technically perfect frame to the moments that matter. Duplicates, missed focus and unnecessary frames are removed, while genuine emotion, meaningful details and the rhythm of the day remain.' },
 { title:'Wedding Gallery Editing', description:'Consistent, scene-aware colour and exposure, from the first look to the last dance.', detail:'From changing daylight to the warmth of the reception, each scene receives considered colour, exposure and tonal adjustments. The full collection feels cohesive without losing the atmosphere of each moment.' },
 { title:'Hero Image Retouching', description:'A considered finishing touch for your portraits and portfolio-worthy moments.', detail:'Selected photographs receive closer attention: subtle skin refinement, distracting elements and the small details that make a difference. The intention is always natural, sensitive finishing—not an overworked image.' },
 { title:'Style Matching', description:'Your signature look, carefully understood and carried through every image.', detail:'We take time to understand your finished work, reference galleries and creative preferences. Your approach to colour, contrast and skin tones guides the edit, so the result feels recognisably yours.' },
];
export const gallery = [
 { src:southAsianPhotos.couple, category:'Bride & Groom', alt:'South Asian bride in a red and gold lehenga beside a groom in an ivory sherwani' },
 { src:photos.couple, category:'Bride & Groom', alt:'A newlywed couple laughing together in a garden' },
 { src:southAsianPhotos.bengaliCeremony, category:'Ceremony', alt:'Bengali bride in a red saree and gold jewellery during a wedding ritual' },
 { src:photos.bride, category:'Bride & Groom', alt:'An editorial bridal portrait with an ivory rose bouquet' },
 { src:southAsianPhotos.nikkah, category:'Ceremony', alt:'Groom signing the marriage contract during a Pakistani Nikkah ceremony' },
 { src:photos.reception, category:'Reception', alt:'A candlelit wedding reception table with flowers and linen' },
 { src:southAsianPhotos.stage, category:'Reception', alt:'South Asian newlyweds on a floral wedding stage beneath celebratory lights' },
 { src:photos.candid, category:'Ceremony', alt:'Newlyweds leaving a ceremony beneath falling confetti' },
 { src:southAsianPhotos.family, category:'Candid Moments', alt:'South Asian newlyweds laughing with family and guests in traditional clothing' },
 { src:photos.details, category:'Details', alt:'Wedding rings, ivory flowers and stationery on silk' },
 { src:southAsianPhotos.bridalDetails, category:'Details', alt:'Bengali bride displaying intricate mehndi with traditional jewellery and floral adornments' },
 { src:photos.hero, category:'Candid Moments', alt:'A couple sharing a quiet moment in a country garden' },
 { src:southAsianPhotos.groom, category:'Bride & Groom', alt:'South Asian groom wearing an ivory sherwani, red turban and embroidered stole' },
];
export function pageHead(title:string, description:string, image?:string) {
 return { meta:[{title:`${title} | Everstill Studio`},{name:'description',content:description},{property:'og:title',content:`${title} | Everstill Studio`},{property:'og:description',content:description},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'},...(image ? [{property:'og:image',content:image},{name:'twitter:image',content:image}] : [])] };
}
