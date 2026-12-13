// Shapes shared by the owner-approved policy texts and the page that renders them.
export type PolicyTable = { readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] };
export type PolicyBlock = string | readonly string[] | PolicyTable;
export type PolicySection = { readonly title: string; readonly blocks: readonly PolicyBlock[] };
export const policyEmail = 'hello@orvellstudio.com';
export const policySite = 'https://orvellstudio.com';
