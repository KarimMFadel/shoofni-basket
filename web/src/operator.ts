import { t } from './lang';

/**
 * Who runs the site, and what Karim and the lawyer still have to settle. Nothing here may be a
 * guess: an empty value shows as a marked gap on the legal pages, and while `inForce` is empty they say that they are drafts.
 */
export const operator = {
  /** The person or company responsible, as registered. */
  name: '',
  address: '',
  /** Where anyone can write, also without an account. */
  email: '',
  phone: '',
  /** Who hosts the server and the clips, and in which country. */
  hosting: '',
  /** Who sends the codes and messages. */
  messages: '',
  /** How long a backup keeps what was erased. */
  backups: '',
  /** How long reports, the history and what a coach wrote are kept. The code has no limit today. */
  records: '',
  /** That these companies protect the data as well as the policy promises. Apple asks for it. */
  protection: '',
  /** The day the texts start to count, such as 2027-03-01. */
  inForce: '',
};

/** What each gap is called on the page. */
export const gaps: Record<keyof typeof operator, string> = {
  name: t('اسم المسؤول عن الموقع', 'who runs the site'),
  address: t('العنوان', 'address'),
  email: t('إيميل التواصل', 'contact email'),
  phone: t('رقم التواصل', 'contact number'),
  hosting: t('شركة الاستضافة والبلد', 'hosting company and country'),
  messages: t('شركة الرسايل', 'messaging company'),
  backups: t('مدة النسخ الاحتياطية', 'how long backups are kept'),
  records: t('المدة. دلوقتي مالهاش نهاية', 'how long. There is no limit today'),
  protection: t('تأكيد إنها بنفس المستوى المكتوب هنا', 'confirmation that it is as good as this policy says'),
  inForce: t('تاريخ السريان', 'start date'),
};

/** What the privacy policy promises, in days. These are the backend's defaults; operator.test.ts compares them. */
export const keeps = {
  guardianWait: 7,
  held: 30,
  declined: 90,
  ended: 90,
  links: 365,
};

/**
 * The version of the terms in pages/legal.tsx. The server keeps the same text in its table `terms`, and
 * e2e/legal.spec.ts compares them. Whoever changes a word of the terms adds a version to both.
 */
export const termsVersion = 2;
