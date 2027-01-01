import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/theme.dart';

/// Links from the server stop working after a few minutes, so this asks for a
/// new one when playing breaks, and goes on from the same second.
class Watch extends StatefulWidget {
  const Watch(this.video, {super.key});
  final Video video;

  @override
  State<Watch> createState() => _WatchState();
}

class _WatchState extends State<Watch> {
  VideoPlayerController? _player;
  Object? _error;
  bool _sharper = false;
  int _breaks = 0;
  Duration _at = Duration.zero;

  @override
  void initState() {
    super.initState();
    _open(Duration.zero, play: false);
  }

  @override
  void dispose() {
    _player?.dispose();
    super.dispose();
  }

  Future<void> _open(Duration from, {required bool play}) async {
    final old = _player;
    setState(() {
      _player = null;
      _error = null;
    });
    old?.removeListener(_watch);
    await old?.dispose();
    if (!mounted) return;
    VideoPlayerController? next;
    try {
      final link = await context.api.watchLink(widget.video.id, sharper: _sharper);
      next = link.scheme == 'asset' ? VideoPlayerController.asset(link.path) : VideoPlayerController.networkUrl(link);
      await next.initialize();
      if (!mounted) {
        await next.dispose();
        return;
      }
      if (from > Duration.zero) await next.seekTo(from);
      if (play) await next.play();
      next.addListener(_watch);
      setState(() => _player = next);
    } catch (e) {
      await next?.dispose();
      if (mounted) setState(() => _error = e);
    }
  }

  void _watch() {
    final p = _player;
    if (p == null) return;
    if (p.value.hasError) {
      if (_breaks++ < 3) {
        _open(_at, play: true); // The player has forgotten where it was.
      } else {
        setState(() => _error = p.value.errorDescription ?? '');
      }
    } else {
      _at = p.value.position;
    }
  }

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
        PlayerFrame(
          player: _player,
          marks: [for (final m in widget.video.moments) m.at],
          error: _error == null ? null : (_error is ApiError || _error is Offline ? errorText(_error!) : t('الفيديو مش راضي يشتغل', "The video won't play")),
          retry: () {
            _breaks = 0;
            _open(Duration.zero, play: true);
          },
        ),
        if (widget.video.moments.isNotEmpty)
          // Runs with the line above it, from left to right.
          Wrap(textDirection: TextDirection.ltr, alignment: t(WrapAlignment.end, WrapAlignment.start), spacing: 10, runSpacing: 10, children: [
            for (final m in widget.video.moments)
              ActionChip(
                avatar: Icon(Icons.play_arrow, size: 20, color: context.look.accent),
                label: Text('${moments[m.kind] ?? m.kind} ${minutes(m.at)}', textDirection: reading),
                onPressed: _player == null
                    ? null
                    : () async {
                        await _player!.seekTo(m.at);
                        await _player!.play();
                      },
              ),
          ]),
        Row(children: [
          Expanded(
            child: Text(
                [
                  settings[widget.video.setting],
                  if (widget.video.recordedOn != null) shortDate(DateTime.parse(widget.video.recordedOn!)),
                  if (widget.video.jersey.isNotEmpty) t('القميص: ${widget.video.jersey}', 'Shirt: ${widget.video.jersey}'),
                ].nonNulls.join(t('، ', ', ')),
                style: context.text.bodySmall),
          ),
          TextButton(
            onPressed: _player == null
                ? null
                : () {
                    _sharper = !_sharper;
                    _open(_player!.value.position, play: _player!.value.isPlaying);
                  },
            child: Text(_sharper ? t('وفّر النت', 'Save data') : t('أوضح', 'Sharper')),
          ),
        ]),
      ]);
}

/// The picture with a play button and a line to move along.
class PlayerFrame extends StatelessWidget {
  const PlayerFrame({required this.player, this.marks = const [], this.error, this.retry, super.key});
  final VideoPlayerController? player;
  final String? error;
  final VoidCallback? retry;

  /// The moments worth a look, shown on the line.
  final List<Duration> marks;

  static VideoPlayerController ofFile(File file) => VideoPlayerController.file(file);

  @override
  Widget build(BuildContext context) {
    final p = player;
    if (p == null || !p.value.isInitialized) {
      return AspectRatio(
        aspectRatio: 16 / 9,
        child: Container(
          decoration: BoxDecoration(color: Colors.black, borderRadius: Round.card),
          alignment: Alignment.center,
          child: error == null
              ? const CircularProgressIndicator(color: Colors.white)
              : Column(mainAxisSize: MainAxisSize.min, children: [
                  Text(error!, style: const TextStyle(color: Colors.white), textAlign: TextAlign.center),
                  if (retry != null)
                    TextButton(onPressed: retry, style: TextButton.styleFrom(foregroundColor: Colors.white), child: Text(t('جرّب تاني', 'Try again'))),
                ]),
        ),
      );
    }
    return ListenableBuilder(
      listenable: p,
      builder: (context, _) {
        final v = p.value;
        return Column(children: [
          ClipRRect(
            borderRadius: Round.card,
            child: ConstrainedBox(
              constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * .5),
              child: ColoredBox(
                color: Colors.black,
                child: Center(
                  heightFactor: 1,
                  child: AspectRatio(
                    aspectRatio: v.aspectRatio,
                    child: Semantics(
                      button: true,
                      label: v.isPlaying ? t('وقّف', 'Pause') : t('شغّل', 'Play'),
                      child: GestureDetector(
                        onTap: () => v.isPlaying ? p.pause() : p.play(),
                        child: Stack(alignment: Alignment.center, children: [
                          VideoPlayer(p),
                          if (!v.isPlaying)
                            Container(
                              width: 68,
                              height: 68,
                              decoration: BoxDecoration(shape: BoxShape.circle, gradient: Look.heat, boxShadow: context.look.shine),
                              child: const Icon(Icons.play_arrow_rounded, size: 44, color: Look.onHeat),
                            ),
                        ]),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
          Directionality(
            textDirection: TextDirection.ltr, // Time runs from left to right on every player.
            child: Row(children: [
              Text(minutes(v.position), style: tagText),
              Expanded(
                child: Stack(children: [
                  Slider(
                  padding: const EdgeInsets.symmetric(horizontal: _side, vertical: 16),
                  value: v.position.inMilliseconds.clamp(0, v.duration.inMilliseconds).toDouble(),
                  max: v.duration.inMilliseconds.toDouble().clamp(1, double.infinity),
                  semanticFormatterCallback: (ms) => minutes(Duration(milliseconds: ms.round())),
                  onChanged: (ms) => p.seekTo(Duration(milliseconds: ms.round())),
                ),
                  if (marks.isNotEmpty) Positioned.fill(child: IgnorePointer(child: CustomPaint(painter: _Marks(context.look, marks, v.duration)))),
                ]),
              ),
              Text(minutes(v.duration), style: tagText),
            ]),
          ),
        ]);
      },
    );
  }
}

/// Room for the slider's handle at both ends of the line.
const _side = 14.0;

class _Marks extends CustomPainter {
  const _Marks(this.look, this.marks, this.length);
  final Look look;
  final List<Duration> marks;
  final Duration length;

  @override
  void paint(Canvas canvas, Size size) {
    for (final at in marks) {
      final x = _side + (size.width - 2 * _side) * (at.inMilliseconds / length.inMilliseconds).clamp(0, 1);
      canvas.drawRRect(
          RRect.fromRectAndRadius(Rect.fromCenter(center: Offset(x, size.height / 2), width: 6, height: 20), const Radius.circular(3)),
          Paint()..color = look.accent);
    }
  }

  @override
  bool shouldRepaint(_Marks old) => old.marks != marks || old.length != length || old.look != look;
}
