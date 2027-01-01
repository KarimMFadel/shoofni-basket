import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../data/media.dart';
import '../ui/common.dart';
import '../ui/theme.dart';
import 'watch.dart';

/// Choose a clip, keep the best part, mark the moments, send.
class AddClip extends StatefulWidget {
  const AddClip(this.player, {super.key});
  final Player player;

  @override
  State<AddClip> createState() => _AddClipState();
}

class _AddClipState extends State<AddClip> {
  final _jersey = TextEditingController();
  final List<Moment> _moments = [];
  File? _file;
  VideoPlayerController? _preview;
  RangeValues _part = const RangeValues(0, 0); // Milliseconds.
  String? _setting;
  DateTime? _recordedOn;
  double? _shrinking;
  bool _tried = false;
  late final _media = context.session.media;

  /// Only the moments inside the part that will be sent.
  List<Moment> get _kept =>
      [for (final m in _moments) if (m.at.inMilliseconds >= _part.start && m.at.inMilliseconds <= _part.end) m];

  /// What is left of the player's time.
  late final int _room = context.session.meta.maxSeconds * 1000 -
      widget.player.videos.where((v) => v.counts).fold(0, (sum, v) => sum + v.length.inMilliseconds);

  @override
  void initState() {
    super.initState();
    _media;
    _findLost();
  }

  Future<void> _findLost() async {
    final file = await context.session.media.lost();
    if (file != null && mounted) await _show(file);
  }

  @override
  void dispose() {
    _jersey.dispose();
    _preview?.dispose();
    if (_file case final file?) unawaited(_media.forget(file));
    super.dispose();
  }

  Future<void> _pick({required bool camera}) async {
    final file = await context.session.media.pick(camera: camera, limit: Duration(milliseconds: _room));
    if (file != null && mounted) await _show(file);
  }

  Future<void> _show(File file) async {
    final next = PlayerFrame.ofFile(file);
    try {
      await next.initialize();
    } catch (_) {
      await next.dispose();
      if (mounted) context.say(t('الموبايل مش قادر يقرا الفيديو ده. جرّب واحد تاني.', "This phone can't read that video. Try another one."));
      return;
    }
    final old = _preview, before = _file;
    if (!mounted) return next.dispose();
    setState(() {
      _file = file;
      _preview = next;
      _moments.clear();
      _part = RangeValues(0, next.value.duration.inMilliseconds.clamp(0, _room).toDouble());
    });
    await old?.dispose();
    if (before != null && before.path != file.path) await _media.forget(before);
  }

  void _move(RangeValues next) {
    final fromMoved = next.start != _part.start;
    // Dragging one end past the limit pulls the other end along.
    if (next.end - next.start > _room) {
      next = fromMoved ? RangeValues(next.start, next.start + _room) : RangeValues(next.end - _room, next.end);
    }
    if (next.end - next.start < 1000) return;
    setState(() => _part = next);
    _preview!.seekTo(Duration(milliseconds: (fromMoved ? next.start : next.end).round()));
  }

  void _mark(String kind) {
    final at = _preview!.value.position;
    if (at.inMilliseconds < _part.start || at.inMilliseconds > _part.end) {
      return context.say(t('اللحظة دي بره الجزء اللي اخترته', 'This moment is outside the part you chose'));
    }
    setState(() => _moments.add(Moment(kind, at)));
  }

  Future<void> _send() async {
    final session = context.session, navigator = Navigator.of(context);
    final from = Duration(milliseconds: _part.start.round()), to = Duration(milliseconds: _part.end.round());
    if (_setting == null) {
      setState(() => _tried = true);
      return showProblem(context);
    }
    await _preview!.pause();
    setState(() => _shrinking = 0);
    File? small;
    var taken = false;
    try {
      small = await session.media.shrink(_file!, from, to, (p) {
        if (mounted) setState(() => _shrinking = p);
      });
      final size = await small.length();
      if (size > session.meta.maxUploadBytes) throw const ApiError(422, 'file_too_big');
      final id = await session.api.startVideo(widget.player.id, {
        'size_bytes': size,
        'duration_ms': (to - from).inMilliseconds,
        'setting': _setting,
        if (_recordedOn != null) 'recorded_on': wireDate(_recordedOn!),
        'jersey': _jersey.text.trim(),
        'moments': [for (final m in _kept) Moment(m.kind, m.at - from).write()],
      });
      taken = true;
      await session.uploads.start(id, small);
      await session.media.forget(_file!);
      if (mounted) context.say(t('الرفع بدأ. لو النت قطع هيكمّل لوحده.', 'The upload has started. If the internet drops, it will carry on by itself.'));
      navigator.pop();
    } on MediaError {
      if (mounted) context.say(t('الموبايل ما قدرش يجهّز الفيديو ده. جرّب جزء أقصر أو فيديو تاني.', "This phone couldn't prepare that video. Try a shorter part or another video."));
    } finally {
      if (!taken && small != null && small.path != _file!.path && small.existsSync()) await small.delete();
      if (mounted) setState(() => _shrinking = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final room = minutes(Duration(milliseconds: _room));
    final p = _preview;
    if (p == null) {
      return Scaffold(
        appBar: AppBar(title: Text(t('فيديو جديد', 'New video'))),
        body: Screen(children: [
          Box(title: t('فاضل ${digits(room)} دقيقة لـ${widget.player.firstName}', '${digits(room)} left for ${widget.player.firstName}'), children: [
            for (final tip in [
              t('من ماتش أحسن من تمرين', 'A game is better than practice'),
              t('رقم القميص باين، والموبايل بالعرض', 'Shirt number in view, phone held sideways'),
              t('لقطات بالكورة، ومن غيرها، وتسديد', 'Moments with the ball, off the ball, and shooting'),
              t('لو الفيديو طويل، هتختار الجزء اللي يترفع', 'If the video is long, you will choose the part to upload'),
            ])
              Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
                Icon(Icons.check, color: context.look.accent),
                Expanded(child: Text(tip)),
              ]),
          ]),
          Note(keepSafe, title: t('خلّي بالك', 'Stay safe'), icon: Icons.shield_outlined),
          MainButton(onPressed: () => _pick(camera: false), icon: Icons.video_library_outlined, child: Text(t('اختار من الموبايل', 'Choose from this phone'))),
          OutlinedButton.icon(
              onPressed: () => _pick(camera: true), icon: const Icon(Icons.videocam_outlined), label: Text(t('صوّر دلوقتي', 'Record now'))),
        ]),
      );
    }
    final total = p.value.duration.inMilliseconds.toDouble();
    final length = Duration(milliseconds: (_part.end - _part.start).round());
    return PopScope(
      canPop: _shrinking == null,
      child: Scaffold(
        appBar: AppBar(title: Text(t('فيديو جديد', 'New video'))),
        body: _shrinking != null
            ? Empty(
                title: t('بنصغّر الفيديو عشان يترفع أسرع', 'Making the video smaller so it uploads faster'),
                body: t('ده بيوفّر باقة النت. سيب التطبيق مفتوح شوية.', 'This saves your data. Keep the app open for a little while.'),
                action: LinearProgressIndicator(value: _shrinking! > 0 ? _shrinking : null, minHeight: 6, borderRadius: Round.bar),
              )
            : Screen(
                bottom: ActionButton(t('ارفع ${minutes(length)} دقيقة', 'Upload ${minutes(length)}'), _send),
                children: [
                  PlayerFrame(player: p),
                  Box(title: t('الجزء اللي هيترفع', 'Part to upload'), trailing: Tag(minutes(length)), children: [
                    if (total > _room) Text(t('الفيديو أطول من المتاح. اختار أحسن $room دقيقة فيه.', 'The video is longer than the time left. Choose its best $room.')),
                    Directionality(
                      textDirection: TextDirection.ltr,
                      child: SliderTheme(
                        data: SliderTheme.of(context).copyWith(
                            rangeTrackShape: TrimTrack(context.look), rangeThumbShape: const TrimHandle(), overlayShape: SliderComponentShape.noOverlay),
                        child: RangeSlider(
                        values: _part,
                        max: total,
                        labels: RangeLabels(minutes(Duration(milliseconds: _part.start.round())), minutes(Duration(milliseconds: _part.end.round()))),
                        divisions: (total / 500).ceil().clamp(1, 4000),
                        semanticFormatterCallback: (ms) => minutes(Duration(milliseconds: ms.round())),
                        onChanged: _move,
                      )),
                    ),
                  ]),
                  Box(title: t('علّم اللحظات المهمة', 'Mark the key moments'), children: [
                    Text(t('شغّل الفيديو، ولما توصل للحظة دوس عليها. المدرب هيروحلها بدوسة.', 'Play the video and press a moment when it comes. The coach can jump straight to it.')),
                    Wrap(spacing: 10, runSpacing: 10, children: [
                      for (final MapEntry(:key, :value) in moments.entries)
                        ActionChip(avatar: const Icon(Icons.add, size: 18), label: Text(value), onPressed: _moments.length < 20 ? () => _mark(key) : null),
                    ]),
                    if (_kept.isNotEmpty)
                      Wrap(spacing: 10, runSpacing: 10, children: [
                        for (final m in _kept)
                          InputChip(
                              label: Text('${moments[m.kind]} ${minutes(m.at)}'),
                              backgroundColor: context.look.tint,
                              deleteButtonTooltipMessage: t('شيل', 'Remove'),
                              onDeleted: () => setState(() => _moments.remove(m))),
                      ]),
                  ]),
                  Box(title: t('عن الفيديو', 'About the video'), children: [
                    Pick(label: t('ماتش ولا تمرين؟', 'Game or practice?'), options: settings, value: _setting, onChanged: (v) => setState(() => _setting = v), error: _tried && _setting == null ? t('اختار ماتش ولا تمرين', 'Choose game or practice') : null),
                    Labeled(t('رقم القميص ولونه', 'Shirt number and colour'),
                        child: TextField(
                            controller: _jersey,
                            maxLength: 60,
                            decoration: InputDecoration(hintText: t('مثال: ٧ أزرق', 'Example: 7 blue'), counterText: ''))),
                    PickField(
                      label: t('اتصوّر إمتى؟ (اختياري)', 'When was it recorded? (optional)'),
                      value: _recordedOn == null ? null : shortDate(_recordedOn!),
                      empty: t('اختار التاريخ', 'Choose the date'),
                      icon: Icons.calendar_today_outlined,
                      onTap: () async {
                        final now = DateTime.now();
                        final day = await showDatePicker(
                            context: context, initialDate: _recordedOn ?? now, firstDate: DateTime(now.year - 3), lastDate: now);
                        if (day != null) setState(() => _recordedOn = day);
                      },
                    ),
                  ]),
                  Text(t('الرفع بيكمّل والتطبيق مقفول. لو الموبايل سألك عن الإشعارات، وافق عشان تشوف وصل لفين.', 'The upload carries on with the app closed. If the phone asks about notifications, allow them to see how far it has got.'), style: context.text.bodySmall),
                  TextButton(onPressed: () => _pick(camera: false), child: Text(t('اختار فيديو تاني', 'Choose another video'))),
                ],
              ),
      ),
    );
  }
}
