import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../data/uploads.dart';
import '../ui/common.dart';
import '../ui/theme.dart';
import 'add_clip.dart';
import 'player_form.dart';
import 'players.dart';
import 'watch.dart';

/// The card of a player who signed up, as the first page of their app.
class MyCard extends StatelessWidget {
  const MyCard({super.key});

  @override
  Widget build(BuildContext context) => Loader<List<Player>>(
        load: (api) => api.players(),
        builder: (context, cards, reload) => cards.isNotEmpty
            ? _PlayerView(cards.first, reload)
            : Empty(
                title: t('حسابك اتفتح', 'Your account is open'),
                body: t('اعمل كارتك: مركزك وطولك ولعبت فين. هياخد حوالي ٣ دقايق.', 'Make your card: your position, height and where you have played. It takes about 3 minutes.'),
                action: ActionButton(t('اعمل الكارت', 'Make the card'), () async {
                  final birth = (await context.api.mySignUp()).birthDate;
                  if (birth == null) return reload(); // There is a card already, made on another phone.
                  if (context.mounted) unawaited(context.open<String>(PlayerForm(birth: birth)).then((_) => reload()));
                })),
      );
}

/// One player, for the guardian: what is done, what is left, and the clips.
class PlayerScreen extends StatelessWidget {
  const PlayerScreen(this.id, {super.key});
  final String id;

  @override
  Widget build(BuildContext context) => Loader<Player>(
        load: (api) => api.player(id),
        builder: (context, player, reload) => _PlayerView(player, reload),
      )._scaffold();
}

extension on Widget {
  Widget _scaffold() => Scaffold(appBar: AppBar(title: Text(t('كارت اللاعب', 'Player card'))), body: this);
}

class _PlayerView extends StatefulWidget {
  const _PlayerView(this.player, this.reload);
  final Player player;
  final Future<void> Function() reload;

  @override
  State<_PlayerView> createState() => _PlayerViewState();
}

class _PlayerViewState extends State<_PlayerView> {
  late final Uploads _uploads = context.session.uploads;
  late final StreamSubscription<String> _finished = _uploads.finished.listen((_) => widget.reload());
  Timer? _again;

  Player get _player => widget.player;

  /// The player looks at their own card. Consents are the guardian's.
  bool get _mine => context.session.me!.isPlayer;

  @override
  void initState() {
    super.initState();
    _finished;
    _follow();
  }

  @override
  void didUpdateWidget(_PlayerView old) {
    super.didUpdateWidget(old);
    _follow();
  }

  /// Preparing a clip takes the server under a minute, so look again until it's done.
  void _follow() {
    _again?.cancel();
    if (_player.videos.any((v) => v.status == 'processing')) _again = Timer(const Duration(seconds: 4), widget.reload);
  }

  @override
  void dispose() {
    _again?.cancel();
    _finished.cancel();
    super.dispose();
  }

  /// Shows the text to agree to, if there is no yes yet. False means there still isn't.
  Future<bool> _agree(String kind) async {
    if (_player.consent(kind) != null) return true;
    if (await context.open<bool>(ConsentScreen(
        name: _player.firstName, kind: kind, title: consentTitles[kind]!,
        agree: (api, text) => api.grantConsent(_player.id, text, language: language.value))) != true) {
      return false;
    }
    await widget.reload();
    return mounted;
  }

  Future<void> _addClip() async {
    // The guardian's yes to the player's own account covers keeping clips. Showing them needs another.
    if (!_player.ownAccount && !await _agree('show_profile')) return;
    if (!mounted) return;
    await context.open<void>(AddClip(_player));
    await widget.reload();
  }

  Future<void> _submit() async {
    if (!_mine && !await _agree('show_profile') || !mounted) return;
    await context.api.submitPlayer(_player.id);
    await widget.reload();
  }

  Future<void> _withdraw(String kind) async {
    final show = kind == 'show_profile';
    final yes = await sure(context,
        title: t('تسحب الموافقة؟', 'Withdraw consent?'),
        body: show
            ? t('الكارت هيختفي من عند المدربين فورًا، والدعوات هتتلغي، والفيديوهات هتتمسح نهائي.', 'Coaches will stop seeing the card at once, invitations will be cancelled, and the videos will be deleted for good.')
            : t('المدرب مش هيقدر يسأل عن ${_player.firstName} في ناديه السابق.', "The coach won't be able to ask about ${_player.firstName} at the previous club."),
        yes: t('اسحب الموافقة', 'Withdraw consent'));
    if (!yes || !mounted) return;
    await context.api.withdrawConsent(_player.id, kind);
    if (show) {
      for (final v in _player.videos) {
        await _uploads.cancel(v.id);
      }
    }
    await widget.reload();
  }

  Future<void> _delete() async {
    final yes = await sure(context,
        title: t('تمسح كارت ${_player.firstName}؟', "Delete ${_player.firstName}'s card?"),
        body: _player.ownAccount
            ? t('الكارت ده تبع حساب ${_player.firstName}. الحساب هيتمسح كمان، ومعاه الفيديوهات والدعوات. مفيش رجوع بعد كده.',
                "${_player.firstName} has their own account. It will be deleted too, with the card, videos and invitations. This can't be undone.")
            : t('الكارت والفيديوهات والدعوات هيتمسحوا نهائي، ومفيش رجوع.', "The card, videos and invitations will be deleted for good. This can't be undone."),
        yes: _player.ownAccount ? t('امسح الكارت والحساب', 'Delete the card and account') : t('امسح الكارت', 'Delete card'));
    if (!yes || !mounted) return;
    final navigator = Navigator.of(context);
    await context.api.deletePlayer(_player.id); // First: without it the clips must stay.
    for (final v in _player.videos) {
      await _uploads.cancel(v.id);
    }
    navigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    final p = _player, meta = context.session.meta;
    final used = p.videos.where((v) => v.counts).fold(Duration.zero, (sum, v) => sum + v.length);
    final left = Duration(seconds: meta.maxSeconds) - used;
    final room = p.videos.where((v) => v.counts).length < meta.maxClips && left.inSeconds >= 1;
    final waiting = p.status == 'draft' || p.status == 'rejected', agreed = p.consent('show_profile') != null;
    return Screen(
      bottom: waiting && (agreed || !_mine) ? ActionButton(t('ابعت الكارت للمراجعة', 'Send the card for review'), _submit) : null,
      children: [
        PlayerHead(p,
            lines: [t('${years(ageOn(p.birthDate, DateTime.now()))}، ${p.governorate}', '${years(ageOn(p.birthDate, DateTime.now()))}, ${placeName(p.governorate)}')],
            tag: Tag(playerStatuses[p.status] ?? p.status, tone: playerTone(p.status))),
        if (p.heightCm != null) HeightRuler(height: p.heightCm!, note: measured(p)),
        if (p.status == 'rejected' && p.reviewNote.isNotEmpty)
          Note(p.reviewNote, title: t('المراجع كتب:', 'The reviewer wrote:'), tone: Tone.bad),
        if (_mine && waiting && !agreed)
          Note(t('كمّل الكارت وضيف فيديوهاتك. بعدها ولي أمرك يفتح حسابه ويوافق على عرض الكارت، وساعتها تقدر تبعته للمراجعة.',
                  'Finish the card and add your videos. Then your guardian opens their account and agrees to showing the card, and you can send it for review.'),
              title: t('لسه محتاج موافقة ولي أمرك على العرض', 'Your guardian still has to agree to showing it'))
        else if (p.ownAccount && p.status == 'in_review')
          Note(_mine ? t('ممكن المراجع يكلّم ولي أمرك الأول.', 'The reviewer may call your guardian first.') : t('ممكن المراجع يكلّمك على رقمك الأول.', 'The reviewer may call you on your number first.'),
              title: t('الكارت عند المراجع', 'The reviewer has the card'), icon: Icons.info_outline)
        else if (p.status == 'draft')
          Note(t('راجعه، وضيف فيديو لو عندك، وابعته.', 'Check it, add a video if you have one, and send it.'), title: t('المدربين مش شايفين الكارت لسه', "Coaches can't see the card yet"), icon: Icons.info_outline),
        Box(
          title: t('الفيديو', 'Video'),
          trailing: Text(t('${minutes(used)} من ${minutes(Duration(seconds: meta.maxSeconds))}', '${minutes(used)} of ${minutes(Duration(seconds: meta.maxSeconds))}'), style: context.text.titleSmall),
          children: [
            LinearProgressIndicator(
                value: (used.inMilliseconds / 1000 / meta.maxSeconds).clamp(0, 1),
                minHeight: 10,
                borderRadius: Round.bar),
            if (p.videos.isEmpty)
              Text(t('لحد ${digits(meta.maxClips)} فيديوهات، مجموعهم ${minutes(Duration(seconds: meta.maxSeconds))} دقيقة. '
                  'أحسن فيديو من ماتش، ورقم القميص باين.', 'Up to ${digits(meta.maxClips)} videos, ${minutes(Duration(seconds: meta.maxSeconds))} in total. ' 'A game video is best, with the shirt number in view.')),
            ListenableBuilder(
              listenable: _uploads,
              builder: (context, _) => Column(children: [
                for (final v in p.videos) _ClipRow(player: p, video: v, upload: _uploads.of(v.id), changed: widget.reload),
              ]),
            ),
            if (room) ActionButton(t('ضيف فيديو', 'Add video'), _addClip, main: false, icon: Icons.add),
          ],
        ),
        Box(title: t('عن ${p.firstName}', 'About ${p.firstName}'), trailing: TextButton(onPressed: () async {
          final saved = await context.open<String>(PlayerForm(player: p));
          if (saved != null) await widget.reload();
        }, child: Text(t('عدّل', 'Edit'))), children: [
          CardFacts(p),
        ]),
        Box(title: _mine ? t('موافقة ولي أمرك', "Your guardian's consent") : t('موافقتك', 'Your consent'), children: [
          for (final MapEntry(key: kind, value: title) in consentTitles.entries)
            Row(spacing: 8, children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: context.text.bodyLarge),
                  Text(switch (p.consent(kind)) { null => t('مش موافق', 'Not agreed'), final c => t('موافق لحد ${shortDate(c.expiresAt)}', 'Agreed until ${shortDate(c.expiresAt)}') },
                      style: context.text.bodySmall),
                ]),
              ),
              if (_mine)
                const SizedBox.shrink()
              else if (p.consent(kind) == null)
                TextButton(onPressed: () => _agree(kind), child: Text(t('اقرا ووافق', 'Read and agree')))
              else
                TextButton(
                    onPressed: () async {
                      try {
                        await _withdraw(kind);
                      } catch (e) {
                        if (context.mounted) context.say(errorText(e));
                      }
                    },
                    style: TextButton.styleFrom(foregroundColor: context.look.bad),
                    child: Text(t('اسحب', 'Withdraw'))),
            ]),
        ]),
        if (!_mine) ActionButton(t('امسح الكارت', 'Delete card'), _delete, main: false, danger: true),
      ],
    );
  }
}

String? measured(PlayerCard card) =>
    card.heightMeasuredOn == null ? null : t('اتقاس في ${month(DateTime.parse(card.heightMeasuredOn!))}', 'Measured in ${month(DateTime.parse(card.heightMeasuredOn!))}');

class CardFacts extends StatelessWidget {
  const CardFacts(this.card, {this.more = const [], super.key});
  final PlayerCard card;
  final List<(String, String?)> more;

  @override
  Widget build(BuildContext context) => Facts([
        (t('مركز تاني', 'Second position'), positions[card.secondPosition]),
        if (card.heightCm == null) (t('الطول', 'Height'), height(null)),
        (t('الإيد الأساسية', 'Main hand'), hands[card.dominantHand]),
        (t('لعب فين', 'Played at'), card.experience),
        (t('القيد', 'Registration'), t('${registrations[card.registration] ?? card.registration} (حسب كلامه)', '${registrations[card.registration] ?? card.registration} (not checked)')),
        (t('أقوى حاجة', 'Strengths'), card.strengths.join(t('، ', ', '))),
        (t('بيحسّن', 'Working on'), card.improving),
        (t('إحصائيات', 'Statistics'), card.stats),
        (t('المحافظة', 'Governorate'), placeName(card.governorate)),
        (t('يسافر لحد', 'Can travel to'), card.travel),
        (t('أيامه', 'Days'), card.trainingDays.map((d) => days[d] ?? d).join(t('، ', ', '))),
        (t('مصدر الكلام', 'Source'), sources[card.source]),
        ...more,
      ]);
}

class _ClipRow extends StatelessWidget {
  const _ClipRow({required this.player, required this.video, required this.upload, required this.changed});
  final Player player;
  final Video video;
  final UploadState? upload;
  final Future<void> Function() changed;

  @override
  Widget build(BuildContext context) {
    final up = upload, sending = video.status == 'uploading';
    final String note;
    if (sending && up != null) {
      note = switch (up.failure) {
        null => up.progress >= .99 ? t('اترفع، وبنتأكد منه', 'Uploaded, and we are checking it') : t('بنرفع ${digits((up.progress * 100).round())}٪', 'Uploading ${digits((up.progress * 100).round())}%'),
        'closed' => t('الرفع واقف. هيكمّل لما الحساب يتفتح', 'The upload is paused. It will carry on when the account opens'),
        'signed_out' => t('سجّل دخولك من تاني عشان يكمّل', 'Sign in again so it can carry on'),
        _ => t('الرفع واقف. هيكمّل من مكانه أول ما تفتح التطبيق والنت شغال', 'The upload is paused. It will carry on when the app is open and the internet works'),
      };
    } else if (sending) {
      note = t('الرفع اتوقف، أو بدأ من موبايل تاني. كمّله من هناك، أو امسحه وارفع تاني.', 'The upload stopped, or began on another phone. Carry on there, or delete it and upload again.');
    } else if (video.status == 'failed') {
      note = videoFailureText(video.failure);
    } else if (video.status == 'rejected' && video.failure.isNotEmpty) {
      note = t('المراجع كتب: ${video.failure}', 'The reviewer wrote: ${video.failure}');
    } else {
      // No coach sees a clip while the card itself isn't out.
      note = video.status == 'approved' && player.status != 'published'
          ? t('المراجع وافق عليه', 'Approved')
          : videoStatuses[video.status] ?? video.status;
    }
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(children: [
        IconButton.filledTonal(
          style: IconButton.styleFrom(
              fixedSize: const Size(48, 48),
              backgroundColor: context.look.tint,
              foregroundColor: context.look.accent,
              shape: const RoundedRectangleBorder(borderRadius: Round.control)),
          tooltip: t('شغّل الفيديو', 'Play the video'),
          onPressed: video.playable
              ? () => context.open<void>(Scaffold(
                  appBar: AppBar(title: Text(t('فيديو ${player.firstName}', "${player.firstName}'s video"))),
                  body: Screen(children: [Watch(video)])))
              : null,
          icon: video.status == 'processing'
              ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
              : Icon(sending ? Icons.cloud_upload_outlined : Icons.play_arrow_rounded),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(t('${settings[video.setting] ?? 'فيديو'}، ${minutes(video.length)}', '${settings[video.setting] ?? 'Video'}, ${minutes(video.length)}'), style: context.text.bodyLarge),
            if (sending && up != null && up.failure == null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: LinearProgressIndicator(value: up.progress, minHeight: 10, borderRadius: Round.bar),
              ),
            Text(note, style: context.text.bodySmall),
          ]),
        ),
        IconButton(
          tooltip: t('امسح الفيديو', 'Delete video'),
          icon: Icon(Icons.delete_outline, color: context.look.quiet),
          onPressed: () async {
            if (!await sure(context, title: t('تمسح الفيديو؟', 'Delete the video?'), body: t('هيتمسح من عندنا نهائي.', 'We will delete it for good.'), yes: t('امسح', 'Delete')) || !context.mounted) return;
            final uploads = context.session.uploads;
            try {
              await context.api.deleteVideo(video.id);
              await uploads.cancel(video.id);
              await changed();
            } catch (e) {
              if (context.mounted) context.say(errorText(e));
            }
          },
        ),
      ]),
    );
  }
}

/// The whole text comes first, and the yes is a separate act under it.
class ConsentScreen extends StatelessWidget {
  const ConsentScreen({required this.name, required this.kind, required this.title, required this.agree, super.key});
  final String name, kind, title;
  final Future<void> Function(Api api, ConsentText text) agree;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: FittedBox(fit: BoxFit.scaleDown, child: Text(title))),
        body: Loader<ConsentText>(
          load: (api) async => (await api.consentTexts()).firstWhere((t) => t.kind == kind),
          builder: (context, text, reload) => Screen(
            bottom: ActionButton(t('قريت وموافق', 'I have read this and agree'), () async {
              final navigator = Navigator.of(context);
              try {
                await agree(context.api, text);
              } on ApiError catch (e) {
                if (e.code == 'consent_text_changed') await reload();
                rethrow;
              }
              navigator.pop(true);
            }),
            children: [
              Box(title: t('بالنيابة عن $name', 'On behalf of $name'), children: [
                Text(text.body, style: context.text.bodyLarge!.copyWith(height: 1.8)),
              ]),
              Text(t('الموافقة سارية ${digits(text.validDays)} يوم، وتقدر تسحبها في أي وقت من حسابك.', 'Consent lasts ${digits(text.validDays)} days, and you can withdraw it at any time from your account.'), style: context.text.bodySmall),
            ],
          ),
        ),
      );
}
