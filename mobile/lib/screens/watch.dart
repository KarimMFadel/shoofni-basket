import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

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
        _open(p.value.position, play: true);
      } else {
        setState(() => _error = p.value.errorDescription ?? '');
      }
    }
  }

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
        PlayerFrame(
          player: _player,
          error: _error == null ? null : (_error is ApiError || _error is Offline ? errorText(_error!) : 'الفيديو مش راضي يشتغل'),
          retry: () {
            _breaks = 0;
            _open(Duration.zero, play: true);
          },
        ),
        if (widget.video.moments.isNotEmpty)
          Wrap(spacing: 8, runSpacing: 4, children: [
            for (final m in widget.video.moments)
              ActionChip(
                avatar: const Icon(Icons.play_arrow, size: 18, color: Court.ball),
                label: Text('${moments[m.kind] ?? m.kind} ${minutes(m.at)}'),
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
                  if (widget.video.jersey.isNotEmpty) 'القميص: ${widget.video.jersey}',
                ].nonNulls.join('، '),
                style: context.text.bodySmall),
          ),
          TextButton(
            onPressed: _player == null
                ? null
                : () {
                    _sharper = !_sharper;
                    _open(_player!.value.position, play: _player!.value.isPlaying);
                  },
            child: Text(_sharper ? 'وفّر النت' : 'أوضح'),
          ),
        ]),
      ]);
}

/// The picture with a play button and a line to move along.
class PlayerFrame extends StatelessWidget {
  const PlayerFrame({required this.player, this.error, this.retry, super.key});
  final VideoPlayerController? player;
  final String? error;
  final VoidCallback? retry;

  static VideoPlayerController ofFile(File file) => VideoPlayerController.file(file);

  @override
  Widget build(BuildContext context) {
    final p = player;
    if (p == null || !p.value.isInitialized) {
      return AspectRatio(
        aspectRatio: 16 / 9,
        child: Container(
          decoration: BoxDecoration(color: Court.ink, borderRadius: BorderRadius.circular(12)),
          alignment: Alignment.center,
          child: error == null
              ? const CircularProgressIndicator(color: Colors.white)
              : Column(mainAxisSize: MainAxisSize.min, children: [
                  Text(error!, style: const TextStyle(color: Colors.white), textAlign: TextAlign.center),
                  if (retry != null)
                    TextButton(onPressed: retry, style: TextButton.styleFrom(foregroundColor: Colors.white), child: const Text('جرّب تاني')),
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
            borderRadius: BorderRadius.circular(12),
            child: ConstrainedBox(
              constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * .5),
              child: ColoredBox(
                color: Court.ink,
                child: Center(
                  heightFactor: 1,
                  child: AspectRatio(
                    aspectRatio: v.aspectRatio,
                    child: Semantics(
                      button: true,
                      label: v.isPlaying ? 'وقّف' : 'شغّل',
                      child: GestureDetector(
                        onTap: () => v.isPlaying ? p.pause() : p.play(),
                        child: Stack(alignment: Alignment.center, children: [
                          VideoPlayer(p),
                          if (!v.isPlaying)
                            const CircleAvatar(radius: 30, backgroundColor: Court.ball, child: Icon(Icons.play_arrow, size: 36, color: Colors.white)),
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
              Text(minutes(v.position), style: context.text.bodySmall),
              Expanded(
                child: Slider(
                  value: v.position.inMilliseconds.clamp(0, v.duration.inMilliseconds).toDouble(),
                  max: v.duration.inMilliseconds.toDouble().clamp(1, double.infinity),
                  onChanged: (ms) => p.seekTo(Duration(milliseconds: ms.round())),
                ),
              ),
              Text(minutes(v.duration), style: context.text.bodySmall),
            ]),
          ),
        ]);
      },
    );
  }
}
