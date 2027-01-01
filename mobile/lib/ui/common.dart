import 'package:flutter/services.dart' show PlatformException;
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../data/session.dart';
import 'court.dart';
import 'parts.dart';
import 'theme.dart';

export 'parts.dart';

/// Gives every screen the session, without passing it by hand.
class SessionScope extends InheritedNotifier<Session> {
  const SessionScope({required Session session, required super.child, super.key}) : super(notifier: session);

  /// Rebuilds the caller when the session changes.
  static Session of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<SessionScope>()!.notifier!;
}

extension Reach on BuildContext {
  /// For use in callbacks: doesn't subscribe.
  Session get session => getInheritedWidgetOfExactType<SessionScope>()!.notifier!;
  Api get api => session.api;
  TextTheme get text => Theme.of(this).textTheme;

  Future<T?> open<T>(Widget screen) => Navigator.of(this).push<T>(MaterialPageRoute(builder: (_) => screen));

  void say(String message) => ScaffoldMessenger.of(this)
    ..clearSnackBars()
    ..showSnackBar(SnackBar(content: Text(message)));
}

/// Loads [T], shows a wait or a problem with a way out, and reloads on pull.
class Loader<T> extends StatefulWidget {
  const Loader({required this.load, required this.builder, this.wayOut, super.key});

  /// What can still be done when nothing could be loaded.
  final Widget? wayOut;
  final Future<T> Function(Api api) load;
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;

  @override
  State<Loader<T>> createState() => _LoaderState<T>();
}

class _LoaderState<T> extends State<Loader<T>> {
  T? _data;
  Object? _error;
  int _turn = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final turn = ++_turn;
    try {
      final data = await widget.load(context.api);
      if (mounted && turn == _turn) {
        setState(() {
          _data = data;
          _error = null;
        });
      }
    } catch (e) {
      if (!mounted || turn != _turn) return;
      setState(() {
        _error = e;
        // Erased, blocked or taken back meanwhile: what was on the screen isn't ours to show any more.
        if (e is ApiError && (e.status == 403 || e.status == 404)) _data = null;
      });
      if (_data != null) context.say(errorText(e)); // Keep showing what we have.
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    if (data != null) return RefreshIndicator(onRefresh: _load, child: widget.builder(context, data, _load));
    if (_error != null) {
      return Empty(
        title: errorText(_error!),
        action: Column(spacing: 12, children: [
          OutlinedButton(
              onPressed: () {
                setState(() => _error = null);
                _load();
              },
              child: Text(t('جرّب تاني', 'Try again'))),
          ?widget.wayOut,
        ]),
      );
    }
    return const Center(child: CircularProgressIndicator());
  }
}

class Empty extends StatelessWidget {
  const Empty({required this.title, this.body, this.action, super.key});
  final String title;
  final String? body;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Center(
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, spacing: 12, children: [
            const Opacity(opacity: .9, child: SizedBox(width: 190, child: Court())),
            Text(title, style: context.text.titleMedium, textAlign: TextAlign.center),
            if (body != null) Text(body!, style: context.text.bodyMedium!.copyWith(color: context.look.quiet), textAlign: TextAlign.center),
            ?action,
          ]),
        ),
      );
}

/// A button that waits for its work, can't be pressed twice, and says what went wrong.
class ActionButton extends StatefulWidget {
  const ActionButton(this.label, this.onPressed, {this.main = true, this.danger = false, this.icon, super.key});
  final String label;
  final Future<void> Function()? onPressed;
  final bool main;

  /// It takes something away: red, and never the main look.
  final bool danger;
  final IconData? icon;

  @override
  State<ActionButton> createState() => _ActionButtonState();
}

/// True while a button waits for the server. Leaving then would hide the answer.
int _working = 0;
bool get working => _working > 0;

class _ActionButtonState extends State<ActionButton> {
  bool _busy = false;

  Future<void> _press() async {
    setState(() => _busy = true);
    _working++;
    try {
      await widget.onPressed!();
    } catch (e) {
      if (mounted) context.say(errorText(e));
    } finally {
      _working--;
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final press = _busy || widget.onPressed == null ? null : _press;
    final child = _busy
        ? const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
        : Text(widget.label, textAlign: TextAlign.center);
    final style = widget.danger ? danger(context.look) : null, icon = _busy ? null : widget.icon;
    return PopScope(
      canPop: !_busy,
      child: widget.main && !widget.danger
          ? MainButton(onPressed: press, icon: icon, child: child)
          : OutlinedButton.icon(onPressed: press, style: style, icon: icon == null ? null : Icon(icon), label: child),
    );
  }
}

Tone invitationTone(String state) => switch (state) {
      'accepted' => Tone.good,
      'awaiting_club' || 'awaiting_guardian' => Tone.wait,
      _ => Tone.bad,
    };
Tone playerTone(String status) => switch (status) {
      'published' => Tone.good,
      'in_review' => Tone.wait,
      'rejected' => Tone.bad,
      _ => Tone.quiet,
    };

/// A card with an optional heading.
class Box extends StatelessWidget {
  const Box({this.title, this.trailing, this.onTap, required this.children, super.key});
  final String? title;
  final Widget? trailing;
  final VoidCallback? onTap;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Card(
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
              if (title != null)
                Row(children: [Expanded(child: Text(title!, style: context.text.titleMedium)), ?trailing]),
              ...children,
            ]),
          ),
        ),
      );
}

/// What is known, line by line: name on the right, value on the left. Leaves out
/// what nobody filled in.
class Facts extends StatelessWidget {
  const Facts(this.facts, {super.key});
  final List<(String, String?)> facts;

  @override
  Widget build(BuildContext context) => Column(children: [
        for (final (i, (name, value)) in facts.where((f) => f.$2 != null && f.$2!.isNotEmpty).indexed) ...[
          if (i > 0) const Divider(),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 9),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [
              Flexible(flex: 2, fit: FlexFit.tight, child: Text(name, style: context.text.bodyMedium!.copyWith(color: context.look.quiet))),
              Flexible(flex: 3, fit: FlexFit.tight, child: Text(value!, textAlign: TextAlign.end, style: context.text.titleSmall!.copyWith(height: 1.6))),
            ]),
          ),
        ],
      ]);
}

class Screen extends StatelessWidget {
  const Screen({required this.children, this.bottom, this.long = false, super.key});
  final List<Widget> children;

  /// A list that may hold hundreds: builds only what is near the screen. Never
  /// for a form, which has to check every field.
  final bool long;

  /// Stays in reach while the page scrolls.
  final Widget? bottom;

  @override
  Widget build(BuildContext context) => Column(children: [
        Expanded(
          child: DecoratedBox(
            // The light that falls on every page from the top, where reading starts.
            decoration: BoxDecoration(
                gradient: RadialGradient(
                    center: const AlignmentDirectional(-.7, -1.15),
                    radius: 1,
                    colors: [context.look.halo, context.look.halo.withValues(alpha: 0)])),
            child: SizedBox.expand(
              child: long
                  ? ListView.separated(
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.fromLTRB(16, 18, 16, 32),
                      itemCount: children.length,
                      itemBuilder: (_, i) => children[i],
                      separatorBuilder: (_, _) => const SizedBox(height: 14))
                  : SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                padding: const EdgeInsets.fromLTRB(16, 18, 16, 32),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: children),
              ),
            ),
          ),
        ),
        if (bottom != null)
          Material(
            color: context.look.card,
            shape: Border(top: BorderSide(color: context.look.line)),
            child: SafeArea(
              top: false,
              child: Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 12), child: SizedBox(width: double.infinity, child: bottom)),
            ),
          ),
      ]);
}

/// Asks before something that can't be taken back.
Future<bool> sure(BuildContext context, {required String title, required String body, required String yes}) async =>
    await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title, style: context.text.titleLarge),
        content: Text(body, style: context.text.bodyLarge),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(t('رجوع', 'Back'))),
          OutlinedButton(onPressed: () => Navigator.pop(context, true), style: danger(context.look), child: Text(yes)),
        ],
      ),
    ) ??
    false;

/// Asks for a few words. Returns null when the person goes back.
Future<String?> askText(BuildContext context,
        {required String title, required String hint, required String yes, String start = '', String? note, bool needed = false, int max = 300}) =>
    showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _TextSheet(title: title, hint: hint, yes: yes, start: start, note: note, needed: needed, max: max),
    );

class _TextSheet extends StatefulWidget {
  const _TextSheet({required this.title, required this.hint, required this.yes, required this.start, this.note, required this.needed, required this.max});
  final String title, hint, yes, start;
  final String? note;
  final bool needed;
  final int max;

  @override
  State<_TextSheet> createState() => _TextSheetState();
}

class _TextSheetState extends State<_TextSheet> {
  late final _text = TextEditingController(text: widget.start);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(16, 0, 16, 16 + MediaQuery.viewInsetsOf(context).bottom),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
            Text(widget.title, style: context.text.titleLarge),
            if (widget.note != null) Text(widget.note!, style: context.text.bodySmall),
            TextField(
                controller: _text,
                autofocus: true,
                minLines: 2,
                maxLines: 5,
                maxLength: widget.max,
                decoration: InputDecoration(hintText: widget.hint)),
            ListenableBuilder(
              listenable: _text,
              builder: (context, _) => MainButton(
                  onPressed: widget.needed && _text.text.trim().isEmpty ? null : () => Navigator.pop(context, _text.text.trim()),
                  child: Text(widget.yes)),
            ),
          ]),
        ),
      );
}

/// Choices that fit on the screen, one of which can be picked.
class Pick extends StatelessWidget {
  const Pick({required this.label, required this.options, required this.value, required this.onChanged, this.optional = false, this.error, super.key});
  final String label;
  final Map<String, String> options;
  final String? value;
  final ValueChanged<String?> onChanged;
  final bool optional;
  final String? error;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 9, children: [
        Text(optional ? t('$label (اختياري)', '$label (optional)') : label, style: context.text.titleSmall),
        Wrap(spacing: 10, runSpacing: 10, children: [
          for (final MapEntry(:key, value: text) in options.entries)
            Choice(text, on: value == key, onChanged: (on) => onChanged(on ? key : (optional ? null : key))),
        ]),
        if (error != null) Problem(error!),
      ]);
}

Future<void> call(BuildContext context, String phone) async {
  if (!await launchUrl(Uri(scheme: 'tel', path: phone)) && context.mounted) context.say(t('اتصل على ${digits(phone)}', 'Call ${digits(phone)}'));
}

/// A page of the website, in the app's language. The privacy policy, the terms and the public page for
/// deleting an account are only there, so that an installed app never shows an old text.
Uri sitePage(String base, String path) => Uri.parse(base).replace(path: path, queryParameters: {'lang': t('ar', 'en')});

Future<void> openSitePage(BuildContext context, String path) async {
  if (apiUrl.isEmpty) return context.say(t('الصفحة دي على الموقع، والنسخة دي للتجربة من غير موقع.', 'This page is on the website, and this trial version has none.'));
  var opened = false;
  try {
    opened = await launchUrl(sitePage(apiUrl, path), mode: LaunchMode.externalApplication);
  } on PlatformException {
    // Said below.
  }
  if (!opened && context.mounted) context.say(t('ما قدرناش نفتح الصفحة.', "We couldn't open the page."));
}

/// On every screen that asks for somebody's details before they have an account.
class LegalLinks extends StatelessWidget {
  const LegalLinks({super.key});

  @override
  Widget build(BuildContext context) => Wrap(alignment: WrapAlignment.center, children: [
        TextButton(onPressed: () => openSitePage(context, '/privacy'), child: Text(t('سياسة الخصوصية', 'Privacy policy'))),
        TextButton(onPressed: () => openSitePage(context, '/terms'), child: Text(t('شروط الاستخدام', 'Terms of use'))),
      ]);
}

/// Phone numbers read from left to right inside Arabic text.
String ltr(String text) => '\u2066$text\u2069';
