import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { t } from '../lang';
import { Note } from './parts';

const news = 'new-terms';
/** This page holds the older terms. Loads the newer ones, which say there why they ask again. */
export function loadNewTerms() {
  try {
    sessionStorage.setItem(news, '1');
  } catch {
    // Storage may be off. Then the tick is only empty again.
  }
  location.reload();
}
const isNews = () => {
  try {
    return !!sessionStorage.getItem(news);
  } catch {
    return false;
  }
};

/** Stands right beside the tick, in the size of the rest: nobody should meet this only behind a link. */
export function TermsLine({ others }: { others?: boolean }) {
  const [changed] = useState(isNews);
  useEffect(() => {
    if (changed) sessionStorage.removeItem(news);
  }, [changed]);
  return (
    <>
      {changed && <Note title={t('الشروط اتغيّرت من شوية. اقرا الجديدة قبل ما توافق.', 'The terms have just changed. Read the new ones before you agree.')} />}
      <p>
        {others
          ? t(
              'الشروط بتسمح لنا نستخدم اللي بيترفع على الموقع من صور وفيديوهات وبيانات في التسويق للموقع.',
              'The terms let us use photos, videos and details that are uploaded to market the site.',
            )
          : t(
              'الشروط بتسمح لنا نستخدم الصور والفيديوهات وبيانات الكارت في التسويق للموقع.',
              'The terms let us use the photos, videos and card details to market the site.',
            )}{' '}
        <Link to="/terms">{t('اقرا شروط الاستخدام', 'Read the terms of use')}</Link>.
      </p>
    </>
  );
}
