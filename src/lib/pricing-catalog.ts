export const pricePerPhotographPence = 40;
export const packages = [
  { name: 'ESSENTIAL', photographs: 300 },
  { name: 'CLASSIC', photographs: 500 },
  { name: 'SIGNATURE', photographs: 800 },
  { name: 'PREMIUM', photographs: 1000 },
  { name: 'ULTIMATE', photographs: 1500 },
].map(item => ({ ...item, pricePence: item.photographs * pricePerPhotographPence, recommended: item.name === 'SIGNATURE' }));

export const packageInclusions = [
  'Professional photo culling',
  'Full wedding gallery editing',
  'Personalised style matching',
  'Human quality control',
  'White-label delivery',
];

export function findPackage(name?: string) {
  return packages.find(item => item.name === name);
}

export function packageEnquiryMessage(name?: string) {
  const item = findPackage(name);
  return item ? `I would like to enquire about the ${item.name} package: ${item.photographs.toLocaleString('en-GB')} edited photographs for £${item.pricePence / 100}.` : '';
}