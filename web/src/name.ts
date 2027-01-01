import { t } from './lang';

/** Karim's name for now. This is the only place to change it, beside the picture in public/favicon.svg. */
export const siteName = t('شوفني باسكت', 'Shoofni Basket');
/** How the name is drawn: the second half takes the colour. */
export const wordmark = t(['شوفني', 'باسكت'] as const, ['SHOOFNI', 'BASKET'] as const);
