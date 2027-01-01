import { Link } from 'react-router';
import { t } from '../lang';

/** Stands right beside the tick, in the size of the rest: nobody should meet this only behind a link. */
export const TermsLine = ({ others }: { others?: boolean }) => (
  <p>
    {others
      ? t(
          'الشروط بتسمح لنا نستخدم اللي بيترفع على الموقع من صور وفيديوهات وبيانات في التسويق للموقع.',
          'The terms let us use photos, videos and details that are uploaded to market the site.',
        )
      : t(
          'الشروط بتسمح لنا نستخدم الصور والفيديوهات وبيانات البطاقة في التسويق للموقع.',
          'The terms let us use the photos, videos and card details to market the site.',
        )}{' '}
    <Link to="/terms">{t('اقرا شروط الاستخدام', 'Read the terms of use')}</Link>.
  </p>
);
