import { useEffect, useState } from 'react';
import { keepDraft, readDraft } from '../drafts';
import { t } from '../lang';
import { useSession } from './page';
import { Note } from './parts';

/** The answers of one form. They outlive the page until the form is sent, the person signs out, or the tab closes. */
export function useDraft<T extends object>(name: string, first: T) {
  const key = `${useSession().me!.id}:${name}`;
  const [start] = useState(first),
    [old, setOld] = useState(() => readDraft(key, start));
  const [value, setValue] = useState<T>(old ?? start);
  useEffect(() => keepDraft(key, start, value), [key, start, value]);
  return {
    value,
    setValue,
    /** After the form is sent. */
    forget: () => keepDraft(key, start, start),
    note: old && (
      <Note icon="undo" title={t('رجّعنالك اللي كنت كاتبه.', 'We kept what you were writing.')}>
        <p>{t('لسه ما اتحفظش.', "It isn't saved yet.")}</p>
        <button
          type="button"
          className="btn text"
          onClick={() => {
            setValue(start);
            setOld(undefined);
          }}
        >
          {t('ابدأ من الأول', 'Start again')}
        </button>
      </Note>
    ),
  };
}
