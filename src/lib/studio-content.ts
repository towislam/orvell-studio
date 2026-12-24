import hero from '@/assets/wedding-hero.asset.json';
import bride from '@/assets/bride-editorial.asset.json';
import couple from '@/assets/couple.asset.json';
import reception from '@/assets/reception.asset.json';
import candid from '@/assets/candid.asset.json';
import details from '@/assets/details.asset.json';
import { absoluteUrl } from './seo';
export const photos = { hero:hero.url, bride:bride.url, couple:couple.url, reception:reception.url, candid:candid.url, details:details.url };
export { services } from './service-catalog';
export const gallery = [
 { src:photos.couple, category:'Bride & Groom', alt:'A newlywed couple laughing together in a garden' },
 { src:photos.bride, category:'Bride & Groom', alt:'An editorial bridal portrait with an ivory rose bouquet' },
 { src:photos.reception, category:'Reception', alt:'A candlelit wedding reception table with flowers and linen' },
 { src:photos.candid, category:'Ceremony', alt:'Newlyweds leaving a ceremony beneath falling confetti' },
 { src:photos.details, category:'Details', alt:'Wedding rings, ivory flowers and stationery on silk' },
 { src:photos.hero, category:'Candid Moments', alt:'A couple sharing a quiet moment in a country garden' },
];
export function pageHead(title:string, description:string, path?:string, image?:string) {
 const picture=image ? absoluteUrl(image) : undefined;
 return { links:path ? [{rel:'canonical',href:absoluteUrl(path)}] : [], meta:[...(path ? [{property:'og:url',content:absoluteUrl(path)}] : []),{property:'og:site_name',content:'ORVELL Studio'},{property:'og:locale',content:'en_GB'},{title:`${title} | ORVELL Studio`},{name:'description',content:description},{property:'og:title',content:`${title} | ORVELL Studio`},{property:'og:description',content:description},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'},...(picture ? [{property:'og:image',content:picture},{name:'twitter:image',content:picture}] : [])] };
}
