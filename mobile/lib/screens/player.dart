import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../data/uploads.dart';
import '../ui/common.dart';
import '../ui/theme.dart';
import 'add_clip.dart';
import 'player_form.dart';
import 'players.dart';
import 'watch.dart';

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
  Widget _scaffold() => Scaffold(appBar: AppBar(title: const Text('كارت اللاعب')), body: this);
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
    if (await context.open<bool>(ConsentScreen(player: _player, kind: kind)) != true) return false;
    await widget.reload();
    return mounted;
  }

  Future<void> _addClip() async {
    if (!await _agree('show_profile') || !mounted) return;
    await context.open<void>(AddClip(_player));
    await widget.reload();
  }

  Future<void> _submit() async {
    if (!await _agree('show_profile') || !mounted) return;
    await context.api.submitPlayer(_player.id);
    await widget.reload();
  }

  Future<void> _withdraw(String kind) async {
    final show = kind == 'show_profile';
    final yes = await sure(context,
        title: 'تسحب الموافقة؟',
        body: show
            ? 'الكارت هيختفي من عند المدربين فورًا، والدعوات هتتلغي، والفيديوهات هتتمسح نهائي.'
            : 'المدرب مش هيقدر يسأل عن ${_player.firstName} في ناديه السابق.',
        yes: 'اسحب الموافقة');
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
        title: 'تمسح كارت ${_player.firstName}؟',
        body: 'الكارت والفيديوهات والدعوات هيتمسحوا نهائي، ومفيش رجوع.',
        yes: 'امسح الكارت');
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
    final waiting = p.status == 'draft' || p.status == 'rejected';
    return Screen(
      bottom: waiting ? ActionButton('ابعت الكارت للمراجعة', _submit) : null,
      children: [
        PlayerHead(p,
            lines: ['${years(ageOn(p.birthDate, DateTime.now()))}، ${p.governorate}'],
            tag: Tag(playerStatuses[p.status] ?? p.status, tone: playerTone(p.status))),
        if (p.heightCm != null) HeightRuler(height: p.heightCm!, note: measured(p)),
        if (p.status == 'rejected' && p.reviewNote.isNotEmpty)
          Note(p.reviewNote, title: 'المراجع كتب:', tone: Tone.bad),
        if (p.status == 'draft')
          const Note('راجعه، وضيف فيديو لو عندك، وابعته.', title: 'المدربين مش شايفين الكارت لسه', icon: Icons.info_outline),
        Box(
          title: 'الفيديو',
          trailing: Text('${minutes(used)} من ${minutes(Duration(seconds: meta.maxSeconds))}', style: context.text.titleSmall),
          children: [
            LinearProgressIndicator(
                value: (used.inMilliseconds / 1000 / meta.maxSeconds).clamp(0, 1),
                minHeight: 10,
                borderRadius: Round.bar),
            if (p.videos.isEmpty)
              Text('لحد ${ar(meta.maxClips)} فيديوهات، مجموعهم ${minutes(Duration(seconds: meta.maxSeconds))} دقيقة. '
                  'أحسن فيديو من ماتش، ورقم القميص باين.'),
            ListenableBuilder(
              listenable: _uploads,
              builder: (context, _) => Column(children: [
                for (final v in p.videos) _ClipRow(player: p, video: v, upload: _uploads.of(v.id), changed: widget.reload),
              ]),
            ),
            if (room) ActionButton('ضيف فيديو', _addClip, main: false, icon: Icons.add),
          ],
        ),
        Box(title: 'عن ${p.firstName}', trailing: TextButton(onPressed: () async {
          final saved = await context.open<String>(PlayerForm(player: p));
          if (saved != null) await widget.reload();
        }, child: const Text('عدّل')), children: [
          CardFacts(p),
        ]),
        Box(title: 'موافقتك', children: [
          for (final MapEntry(key: kind, value: title) in consentTitles.entries)
            Row(spacing: 8, children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: context.text.bodyLarge),
                  Text(switch (p.consent(kind)) { null => 'مش موافق', final c => 'موافق لحد ${shortDate(c.expiresAt)}' },
                      style: context.text.bodySmall),
                ]),
              ),
              if (p.consent(kind) == null)
                TextButton(onPressed: () => _agree(kind), child: const Text('اقرا ووافق'))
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
                    child: const Text('اسحب')),
            ]),
        ]),
        ActionButton('امسح الكارت', _delete, main: false, danger: true),
      ],
    );
  }
}

String? measured(PlayerCard card) =>
    card.heightMeasuredOn == null ? null : 'اتقاس في ${month(DateTime.parse(card.heightMeasuredOn!))}';

class CardFacts extends StatelessWidget {
  const CardFacts(this.card, {this.more = const [], super.key});
  final PlayerCard card;
  final List<(String, String?)> more;

  @override
  Widget build(BuildContext context) => Facts([
        ('مركز تاني', positions[card.secondPosition]),
        if (card.heightCm == null) ('الطول', height(null)),
        ('الإيد الأساسية', hands[card.dominantHand]),
        ('لعب فين', card.experience),
        ('القيد', '${registrations[card.registration] ?? card.registration} (حسب كلامه)'),
        ('أقوى حاجة', card.strengths.join('، ')),
        ('بيحسّن', card.improving),
        ('إحصائيات', card.stats),
        ('المحافظة', card.governorate),
        ('يسافر لحد', card.travel),
        ('أيامه', card.trainingDays.map((d) => days[d] ?? d).join('، ')),
        ('مصدر الكلام', sources[card.source]),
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
        null => up.progress >= .99 ? 'اترفع، وبنتأكد منه' : 'بنرفع ${ar((up.progress * 100).round())}٪',
        'signed_out' => 'سجّل دخولك من تاني عشان يكمّل',
        _ => 'الرفع واقف. هيكمّل من مكانه أول ما تفتح التطبيق والنت شغال',
      };
    } else if (sending) {
      note = 'الرفع اتوقف، أو بدأ من موبايل تاني. كمّله من هناك، أو امسحه وارفع تاني.';
    } else if (video.status == 'failed') {
      note = videoFailureText(video.failure);
    } else if (video.status == 'rejected' && video.failure.isNotEmpty) {
      note = 'المراجع كتب: ${video.failure}';
    } else {
      note = videoStatuses[video.status] ?? video.status;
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
          tooltip: 'شغّل الفيديو',
          onPressed: video.playable
              ? () => context.open<void>(Scaffold(
                  appBar: AppBar(title: Text('فيديو ${player.firstName}')),
                  body: Screen(children: [Watch(video)])))
              : null,
          icon: video.status == 'processing'
              ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
              : Icon(sending ? Icons.cloud_upload_outlined : Icons.play_arrow_rounded),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${settings[video.setting] ?? 'فيديو'}، ${minutes(video.length)}', style: context.text.bodyLarge),
            if (sending && up != null && up.failure == null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: LinearProgressIndicator(value: up.progress, minHeight: 10, borderRadius: Round.bar),
              ),
            Text(note, style: context.text.bodySmall),
          ]),
        ),
        IconButton(
          tooltip: 'امسح الفيديو',
          icon: Icon(Icons.delete_outline, color: context.look.quiet),
          onPressed: () async {
            if (!await sure(context, title: 'تمسح الفيديو؟', body: 'هيتمسح من عندنا نهائي.', yes: 'امسح') || !context.mounted) return;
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
  const ConsentScreen({required this.player, required this.kind, super.key});
  final Player player;
  final String kind;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(consentTitles[kind]!)),
        body: Loader<ConsentText>(
          load: (api) async => (await api.consentTexts()).firstWhere((t) => t.kind == kind),
          builder: (context, text, reload) => Screen(
            bottom: ActionButton('قريت وموافق', () async {
              final navigator = Navigator.of(context);
              try {
                await context.api.grantConsent(player.id, text);
              } on ApiError catch (e) {
                if (e.code == 'consent_text_changed') await reload();
                rethrow;
              }
              navigator.pop(true);
            }),
            children: [
              Box(title: 'بالنيابة عن ${player.firstName}', children: [
                Text(text.body, style: context.text.bodyLarge!.copyWith(height: 1.8)),
              ]),
              Text('الموافقة سارية ${ar(text.validDays)} يوم، وتقدر تسحبها في أي وقت من كارت اللاعب.', style: context.text.bodySmall),
            ],
          ),
        ),
      );
}
