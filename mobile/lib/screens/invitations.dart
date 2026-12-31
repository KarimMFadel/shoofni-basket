import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/theme.dart';
import 'players.dart';
import 'reports.dart';

/// Every invitation I am part of. Those waiting for me come first.
class InvitationsScreen extends StatelessWidget {
  const InvitationsScreen({super.key});

  @override
  Widget build(BuildContext context) => Loader<List<Invitation>>(
        load: (api) => api.invitations(),
        builder: (context, all, reload) {
          if (all.isEmpty) {
            return Empty(
                title: 'مفيش دعوات لسه',
                body: context.session.me!.coaching.isNotEmpty
                    ? 'لما تختار «أشوفه في تمرينة» للاعب، دعوته هتظهر هنا.'
                    : 'أي دعوة لتمرينة هتظهر هنا بعد ما النادي يأكدها.');
          }
          final mine = [for (final i in all) if (i.waitsForMe) i];
          final live = [for (final i in all) if (!i.waitsForMe && i.live) i];
          final ended = [for (final i in all) if (!i.live) i];
          Widget row(Invitation i) => Box(
                onTap: () async {
                  await context.open<void>(InvitationScreen(i.id));
                  await reload();
                },
                children: [
                  PlayerLine(
                    name: i.playerName,
                    position: i.playerPosition,
                    facts: [i.clubName],
                    tag: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 6, children: [
                      if (i.details != null) Text('${day(i.details!.startsAt)}، ${clock(i.details!.startsAt)}'),
                      Tag(invitationStates[i.state] ?? i.state, tone: invitationTone(i.state)),
                    ]),
                  ),
                ],
              );
          return Screen(children: [
            for (final (title, list) in [('مستنيين ردك', mine), ('ماشيين', live), ('خلصوا', ended)])
              if (list.isNotEmpty) ...[Text(title, style: context.text.titleMedium), ...list.map(row)],
          ]);
        },
      );
}

class InvitationScreen extends StatelessWidget {
  const InvitationScreen(this.id, {super.key});
  final String id;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('دعوة لتمرينة')),
        body: Loader<Invitation>(
            load: (api) => api.invitation(id), builder: (context, i, reload) => _InvitationView(i, reload)),
      );
}

class _InvitationView extends StatefulWidget {
  const _InvitationView(this.invitation, this.reload);
  final Invitation invitation;
  final Future<void> Function() reload;

  @override
  State<_InvitationView> createState() => _InvitationViewState();
}

class _InvitationViewState extends State<_InvitationView> {
  bool _sharePhone = false;

  /// Runs a step. If the invitation changed meanwhile, shows the new details
  /// first, so nobody answers a time or place they didn't see.
  Future<void> _step(Future<Invitation> Function(Api api) step) async {
    try {
      await step(context.api);
    } finally {
      if (mounted) await widget.reload();
    }
  }

  Future<void> _no(String title, Future<Invitation> Function(Api api, String reason) step, {String yes = 'ابعت الاعتذار'}) async {
    final reason = await askText(context, title: title, hint: 'السبب (اختياري)، والطرف التاني هيشوفه', yes: yes);
    if (reason != null && mounted) await _step((api) => step(api, reason));
  }

  @override
  Widget build(BuildContext context) {
    final i = widget.invitation, d = i.details;
    final guardian = i.as == 'guardian';
    return Screen(
      bottom: !i.waitsForMe
          ? null
          : Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 8, children: [
              if (guardian)
                CheckboxListTile(
                    value: _sharePhone,
                    onChanged: (v) => setState(() => _sharePhone = v!),
                    title: const Text('إداري النادي يشوف رقمي عشان ينسّق معايا'),
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    controlAffinity: ListTileControlAffinity.leading),
              ActionButton(
                  guardian ? 'موافق إن ${i.playerName} يروح' : 'أكد الدعوة عن النادي',
                  () => _step((api) => guardian
                      ? api.guardianDecision(i, accept: true, sharePhone: _sharePhone)
                      : api.clubDecision(i, approve: true))),
              ActionButton(guardian ? 'مش موافق' : 'النادي مش هيأكدها',
                  () => _no(guardian ? 'تعتذر عن الدعوة؟' : 'ترفض الدعوة؟',
                      (api, why) => guardian ? api.guardianDecision(i, accept: false, reason: why) : api.clubDecision(i, approve: false, reason: why)),
                  main: false),
            ]),
      children: [
        Box(children: [
          PlayerLine(
              name: i.playerName,
              position: i.playerPosition,
              facts: [years(i.playerAge), height(i.playerHeightCm)],
              tag: Tag(invitationStates[i.state] ?? i.state, tone: invitationTone(i.state))),
          _Steps(i),
          if (i.endReason.isNotEmpty) Text('السبب: ${endReasonText(i.endReason)}'),
        ]),
        if (d == null)
          Box(title: 'التفاصيل', children: [
            Text(i.state == 'awaiting_club'
                ? 'فيه تفاصيل جديدة والنادي لسه بيأكدها. الميعاد القديم اتلغى، فما تروحش لحد ما نبعتلك التأكيد.'
                : 'النادي ما أكدش الدعوة دي، فمفيش تمرينة.'),
          ])
        else
          Box(title: '${day(d.startsAt)}، ${clock(d.startsAt)}', children: [
            Fact('المكان', d.venue),
            Fact('الاستلام', d.handover),
            Fact('التكلفة', d.costNote),
            Fact('المدرب', i.coachName),
            Fact('أكدها', i.confirmedBy),
          ]),
        if (i.needsReleaseCheck && !guardian)
          const Tag('اللاعب مقيّد أو مش متأكد من قيده. اسأل إذا كان محتاج إذن ناديه.', tone: Tone.wait),
        Box(title: i.clubName, children: [
          Text(guardian
              ? 'اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق. لو حد كلّمك من رقم تاني وغيّر المكان أو طلب فلوس، ما تروحش وكلّم النادي.'
              : 'الرقم الرسمي اللي ولي الأمر بيتأكد منه.'),
          OutlinedButton.icon(
              onPressed: () => call(context, i.clubPhone),
              icon: const Icon(Icons.call_outlined),
              label: Text('كلّم النادي ${ltr(ar(i.clubPhone))}')),
        ]),
        if (i.guardianPhone != null)
          Box(title: 'ولي الأمر', children: [
            const Text('وافق إنك تشوف رقمه عشان التنسيق.'),
            OutlinedButton.icon(
                onPressed: () => call(context, i.guardianPhone!),
                icon: const Icon(Icons.call_outlined),
                label: Text('كلّم ولي الأمر ${ltr(ar(i.guardianPhone))}')),
          ]),
        if (guardian) Text('الدعوة مش وعد بالضم، ومفيش حاجة هتحصل من غير موافقتك.', style: context.text.bodySmall),
        if (i.live && i.as == 'coach')
          ActionButton('غيّر الميعاد أو المكان', () async {
            final changed = await context.open<Invitation>(InviteForm(change: i, playerName: i.playerName));
            if (changed != null) await widget.reload();
          }, main: false),
        if (i.live && !i.waitsForMe)
          ActionButton('الغي الدعوة',
              () => _no('تلغي الدعوة؟', (api, why) => api.cancelInvitation(i.id, why), yes: 'الغي الدعوة'), main: false, color: context.look.bad),
        Column(children: [
          for (final (label, screen) in [
            ('بلّغ عن مشكلة', ReportScreen.invitation(i)),
            if (guardian) ('احظر المدرب أو النادي', BlockScreen(i)),
          ])
            TextButton(
                onPressed: () async {
                  await context.open<void>(screen);
                  await widget.reload();
                },
                style: TextButton.styleFrom(foregroundColor: context.look.bad),
                child: Text(label)),
        ]),
      ],
    );
  }
}

/// Coach, club, guardian: always in this order.
class _Steps extends StatelessWidget {
  const _Steps(this.i);
  final Invitation i;

  @override
  Widget build(BuildContext context) {
    final (club, guardian) = switch (i.state) {
      'awaiting_club' => (Tone.wait, Tone.quiet),
      'awaiting_guardian' => (Tone.good, Tone.wait),
      'accepted' => (Tone.good, Tone.good),
      'club_declined' => (Tone.bad, Tone.quiet),
      'guardian_declined' => (Tone.good, Tone.bad),
      _ => (Tone.quiet, Tone.quiet),
    };
    Widget step(String name, Tone tone) => Expanded(
          child: Column(spacing: 4, children: [
            Icon(
                switch (tone) {
                  Tone.good => Icons.check_circle,
                  Tone.wait => Icons.schedule,
                  Tone.bad => Icons.cancel,
                  Tone.quiet => Icons.circle_outlined,
                },
                color: switch (tone) { Tone.good => context.look.good, Tone.wait => context.look.wait, Tone.bad => context.look.bad, Tone.quiet => context.look.border }),
            Text(name, style: context.text.bodySmall!.copyWith(color: context.look.ink)),
          ]),
        );
    return Row(children: [step('المدرب دعا', Tone.good), step('النادي', club), step('ولي الأمر', guardian)]);
  }
}

/// A new invitation, or new details for one that was sent.
class InviteForm extends StatefulWidget {
  const InviteForm({this.needId, this.playerId, this.change, required this.playerName, super.key});
  final String? needId, playerId;
  final Invitation? change;
  final String playerName;

  @override
  State<InviteForm> createState() => _InviteFormState();
}

class _InviteFormState extends State<InviteForm> {
  final _form = GlobalKey<FormState>();
  late final _old = widget.change?.details;
  late final _venue = TextEditingController(text: _old?.venue),
      _handover = TextEditingController(text: _old?.handover),
      _cost = TextEditingController(text: _old?.costNote ?? 'مفيش');
  late DateTime? _at = _old?.startsAt;

  @override
  void dispose() {
    _venue.dispose();
    _handover.dispose();
    _cost.dispose();
    super.dispose();
  }

  Future<void> _when() async {
    final now = DateTime.now(), start = _at ?? DateTime(now.year, now.month, now.day + 2, 18);
    final date = await showDatePicker(
        context: context,
        initialDate: start.isBefore(now) ? now : start,
        firstDate: now,
        lastDate: now.add(const Duration(days: 120)),
        helpText: 'يوم التمرينة');
    if (date == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(start), helpText: 'الساعة');
    if (time != null) setState(() => _at = DateTime(date.year, date.month, date.day, time.hour, time.minute));
  }

  Future<void> _send() async {
    if (!_form.currentState!.validate()) return;
    final navigator = Navigator.of(context), api = context.api;
    final details = {
      'starts_at': _at!.toUtc().toIso8601String(),
      'venue': _venue.text.trim(),
      'handover': _handover.text.trim(),
      'cost_note': _cost.text.trim(),
    };
    navigator.pop(widget.change == null
        ? await api.invite(widget.needId!, widget.playerId!, details)
        : await api.changeInvitation(widget.change!.id, details));
  }

  Widget _field(TextEditingController text, String label, String hint) => TextFormField(
      controller: text,
      maxLength: 200,
      minLines: 1,
      maxLines: 3,
      decoration: InputDecoration(labelText: label, hintText: hint, counterText: ''),
      validator: (v) => v!.trim().isEmpty ? 'اكتب $label' : null);

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(widget.change == null ? 'دعوة ${widget.playerName}' : 'تغيير الدعوة')),
        body: Form(
          key: _form,
          child: Screen(
            bottom: ActionButton(widget.change == null ? 'ابعت الدعوة للنادي' : 'ابعت التغيير للنادي', _at == null ? null : _send),
            children: [
              if (widget.change != null)
                const Tag('أي تغيير بيلغي التأكيد القديم، والنادي وولي الأمر لازم يوافقوا من تاني', tone: Tone.wait)
              else
                const Text('الدعوة بتروح لإداري النادي الأول. لما يأكدها، ولي الأمر يشوفها ويقرر.'),
              Box(title: 'الميعاد', children: [
                OutlinedButton(
                    onPressed: _when, child: Text(_at == null ? 'اختار اليوم والساعة' : '${day(_at!)}، ${clock(_at!)}')),
              ]),
              Box(title: 'التفاصيل', children: [
                _field(_venue, 'المكان بالتفصيل', 'مثال: الصالة المغطاة، بوابة ٢'),
                _field(_handover, 'مين يستلم اللاعب ويسلّمه', 'مثال: إداري السلة عند البوابة'),
                _field(_cost, 'أي تكلفة على الأسرة', 'مثال: مفيش'),
              ]),
            ],
          ),
        ),
      );
}
