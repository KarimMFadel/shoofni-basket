import { useRef } from 'react';
import { useRevalidator } from 'react-router';
import { api, type Player } from '../api';
import { t } from '../lang';
import { shrink } from '../photo';
import { say, sure } from '../ui/ask';
import { Box, Go, Tag, useRun } from '../ui/parts';
import { photoStatuses, photoTones } from '../words';

/** The card's one photo. A new one waits for the reviewer while the one before it stays. */
export function PhotoBox({
  of: p,
  first,
  older,
}: {
  of: Player;
  /** The consent page, when nobody has agreed to anything yet. No photo leaves the phone before that. */ first?: string;
  /** The yes was to a text that didn't speak of a photo. */ older?: boolean;
}) {
  const { revalidate } = useRevalidator(),
    input = useRef<HTMLInputElement>(null),
    [run, busy] = useRun();
  const photos = p.photos ?? [],
    kept = photos.filter((x) => x.photo);
  const send = (file: File) =>
    run(async () => {
      await api.putPhoto(p.id, await shrink(file));
      say(t('الصورة وصلت، والمراجع هيشوفها الأول.', 'We have the photo. The reviewer looks at it first.'));
      await revalidate();
    });
  return (
    <Box title={t('الصورة', 'Photo')}>
      {photos.map((x) => (
        <div key={x.id} className="stack tight">
          {x.photo && <img className="photo" src={x.photo.large} alt={t(`صورة ${p.first_name}`, `Photo of ${p.first_name}`)} />}
          <p>
            <Tag tone={photoTones[x.status]}>{photoStatuses[x.status]}</Tag>
          </p>
          {x.reason && (
            <p>
              {t('المراجع كتب:', 'The reviewer wrote:')} {x.reason}
            </p>
          )}
        </div>
      ))}
      <p className="quiet">
        {t(
          'اختيارية. صورة فيها اللاعب لوحده بلبس الرياضة، من غير اسم مدرسة أو عنوان أو رقم تليفون. المراجع بيشوفها قبل أي حد.',
          'Optional. The player alone, in sports clothes, with no school name, address or phone number. The reviewer sees it before anyone else.',
        )}
      </p>
      {older && (
        <p className="quiet">
          {t(
            'الموافقة القديمة ما كانش فيها الصورة، فمش هتظهر غير بعد الموافقة الجديدة.',
            'The earlier consent did not cover a photo, so it shows only after the new one.',
          )}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label={t('اختار صورة', 'Choose a photo')}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // So that the same file can be tried again.
          if (file) void send(file);
        }}
      />
      <div className="wrap">
        {first ? (
          <Go to={first} look="small">
            {t('ضيف صورة', 'Add a photo')}
          </Go>
        ) : (
          <button type="button" className="btn small" aria-busy={busy} aria-disabled={busy || undefined} onClick={() => !busy && input.current?.click()}>
            {busy ? t('بنبعت الصورة', 'Sending the photo') : photos.length ? t('حط صورة تانية', 'Choose another photo') : t('ضيف صورة', 'Add a photo')}
          </button>
        )}
        {!!kept.length && (
          <button
            type="button"
            className="btn text bad"
            aria-disabled={busy || undefined}
            onClick={() =>
              void run(async () => {
                const yes = await sure(
                  t('تمسح الصورة؟', 'Delete the photo?'),
                  kept.length > 1
                    ? t('الصورة الظاهرة واللي عند المراجع هيتمسحوا نهائي.', 'The one that shows and the one with the reviewer are both deleted for good.')
                    : t('هتتمسح من عندنا نهائي.', "We'll delete it for good."),
                  t('امسح الصورة', 'Delete the photo'),
                );
                if (!yes) return;
                await api.deletePhoto(p.id);
                await revalidate();
              })
            }
          >
            {t('امسح الصورة', 'Delete the photo')}
          </button>
        )}
      </div>
    </Box>
  );
}
