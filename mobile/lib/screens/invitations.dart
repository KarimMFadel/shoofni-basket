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
                      Tag(invitationStates[i.state] ?? 'حدّث التطبيق', tone: invitationTone(i.state)),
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

  /// The details once more, right before the yes. The page may not have been scrolled.
  void _yes(Invitation i, InvitationDetails d) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (_) => _Confirm(i, d,
          yes: (share) => _step((api) => i.as == 'guardian'
              ? api.guardianDecision(i, accept: true, sharePhone: share)
              : api.clubDecision(i, approve: true))));

  @override
  Widget build(BuildContext context) {
    final i = widget.invitation, guardian = i.as == 'guardian';
    // The club stands behind the details. Without its yes, a guardian must not see them.
    final confirmed = i.confirmedBy != null || i.state == 'awaiting_guardian' || i.state == 'accepted';
    final d = guardian && !confirmed ? null : i.details;
    return Screen(
      bottom: !i.waitsForMe || d == null
          ? null
          : IntrinsicHeight(
              child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
                Expanded(flex: 5, child: MainButton(onPressed: () => _yes(i, d), child: Text(guardian ? 'موافق إن ${i.playerName} يروح' : 'أكد الدعوة عن النادي', textAlign: TextAlign.center))),
                Expanded(
                    flex: 3,
                    child: ActionButton(guardian ? 'مش موافق' : 'مش هنأكدها',
                        () => _no(guardian ? 'تعتذر عن الدعوة؟' : 'ترفض الدعوة؟',
                            (api, why) => guardian ? api.guardianDecision(i, accept: false, reason: why) : api.clubDecision(i, approve: false, reason: why)),
                        main: false)),
              ]),
            ),
      children: [
        Box(children: [
          PlayerLine(
              name: i.playerName,
              position: i.playerPosition,
              facts: [years(i.playerAge), height(i.playerHeightCm)],
              tag: Tag(invitationStates[i.state] ?? 'حدّث التطبيق', tone: invitationTone(i.state))),
          const Divider(),
          _steps(i),
          if (i.endReason == 'no_longer_allowed') ...[
            // Only to the guardian. To the others the bare reason would hint at a block.
            if (guardian) Text('السبب: ${endReasonText(i.endReason)}'),
          ] else if (i.endReason.isNotEmpty)
            Text('السبب زي ما اتكتب، والنادي ما راجعهوش: ${endReasonText(i.endReason)}'),
        ]),
        if (d == null)
          switch (i.state) {
            'awaiting_club' => const Note('الميعاد القديم اتلغى، فما تروحش لحد ما نبعتلك التأكيد.',
                title: 'فيه تفاصيل جديدة والنادي لسه بيأكدها.'),
            _ => const Note('ما تروحش غير لما تكلّم النادي.', title: 'مفيش تمرينة متأكدة من النادي.', tone: Tone.bad),
          }
        else
          Box(children: [
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(guardian ? '${i.clubName} عايز يشوف ${i.playerName}' : i.clubName, style: head(23, context.look.quiet)),
              Text('${day(d.startsAt)}، ${clock(d.startsAt)}', style: head(29, context.look.ink)),
            ]),
            _details(i, d),
          ]),
        // Right under the details: a wrong place or a request for money comes by phone.
        if (guardian)
          Note('لو حد كلّمك من رقم تاني وغيّر المكان أو طلب فلوس، ما تروحش وكلّم النادي.',
              title: 'اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق.',
              action: Link('كلّم النادي ${ltr(ar(i.clubPhone))}', () => call(context, i.clubPhone), icon: Icons.call_outlined)),
        if (i.as == 'officer' && i.waitsForMe)
          const Note('راجع الميعاد والمكان، واتأكد إن فيه حد هيستلم اللاعب ويفضل معاه لحد ما يرجع لأهله.',
              title: 'تأكيدك معناه إن النادي عارف بالتمرينة.', icon: Icons.verified_user_outlined),
        if (i.needsReleaseCheck && !guardian)
          const Note('اسأل إذا كان محتاج إذن ناديه.', title: 'اللاعب مقيّد أو مش متأكد من قيده.'),
        if (!guardian)
          Box(title: 'رقم النادي الرسمي', children: [
            const Text('ده الرقم اللي ولي الأمر بيتأكد منه.'),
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
              () => _no('تلغي الدعوة؟', (api, why) => api.cancelInvitation(i.id, why), yes: 'الغي الدعوة'), main: false, danger: true),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final (label, icon, screen) in [
            ('بلّغ عن مشكلة', Icons.flag_outlined, ReportScreen.invitation(i)),
            if (guardian) ('احظر المدرب أو النادي', Icons.block, BlockScreen(i)),
          ])
            Link(label, () async {
              await context.open<void>(screen);
              await widget.reload();
            }, icon: icon),
        ]),
      ],
    );
  }
}

Facts _details(Invitation i, InvitationDetails d) => Facts([
      ('المكان', d.venue),
      ('هيستلم ${i.playerName}', d.handover),
      ('تكلفة التمرينة', d.costNote),
      ('المدرب', i.coachName),
      ('أكدها عن النادي', i.confirmedBy),
    ]);

class _Confirm extends StatefulWidget {
  const _Confirm(this.invitation, this.details, {required this.yes});
  final Future<void> Function(bool sharePhone) yes;
  final Invitation invitation;
  final InvitationDetails details;

  @override
  State<_Confirm> createState() => _ConfirmState();
}

class _ConfirmState extends State<_Confirm> {
  bool _sharePhone = false;

  @override
  Widget build(BuildContext context) {
    final i = widget.invitation, d = widget.details, guardian = i.as == 'guardian';
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
        Text(guardian ? 'راجع قبل ما توافق' : 'راجع قبل ما تأكد', style: context.text.titleLarge),
        Text('${day(d.startsAt)}، ${clock(d.startsAt)}', style: head(29, context.look.ink)),
        _details(i, d),
        if (guardian) ...[
          Link('كلّم النادي ${ltr(ar(i.clubPhone))}', () => call(context, i.clubPhone), icon: Icons.call_outlined),
          Tick('إداري النادي يشوف رقمي عشان ينسّق معايا (اختياري)',
              on: _sharePhone, onChanged: (v) => setState(() => _sharePhone = v)),
        ],
        ActionButton(guardian ? 'أيوه، ${i.playerName} هيروح' : 'أيوه، النادي بيأكدها', () async {
          final navigator = Navigator.of(context);
          try {
            await widget.yes(_sharePhone);
          } finally {
            navigator.pop(); // Also when it was refused: the page behind shows what changed.
          }
        }),
      ]),
    );
  }
}

Steps _steps(Invitation i) {
  const club = 'النادي', guardian = 'ولي الأمر';
  const later = (guardian, 'لسه', Tone.quiet), yes = (club, 'أكد', Tone.good), off = 'اتلغت', new_ = 'حدّث التطبيق';
  return Steps([
    ('المدرب', 'دعا', Tone.good),
    ...switch (i.state) {
      'awaiting_club' => const [(club, 'مستنيين الرد', Tone.wait), later],
      'awaiting_guardian' => const [yes, (guardian, 'مستنيين الرد', Tone.wait)],
      'accepted' => const [yes, (guardian, 'وافق', Tone.good)],
      'club_declined' => const [(club, 'ما أكدش', Tone.bad), later],
      'guardian_declined' => const [yes, (guardian, 'اعتذر', Tone.bad)],
      'cancelled' => const [(club, off, Tone.quiet), (guardian, off, Tone.quiet)],
      _ => const [(club, new_, Tone.quiet), (guardian, new_, Tone.quiet)],
    },
  ]);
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

  bool _tried = false;

  Future<void> _send() async {
    setState(() => _tried = true);
    if (!_form.currentState!.validate() || _at == null) return showProblem(context);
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

  Widget _field(TextEditingController text, String label, String hint) => Labeled(label,
      child: TextFormField(
          controller: text,
          maxLength: 200,
          minLines: 1,
          maxLines: 3,
          decoration: InputDecoration(hintText: hint, counterText: ''),
          validator: (v) => v!.trim().isEmpty ? 'اكتب $label' : null));

  @override
  Widget build(BuildContext context) => KeepTyped(typed: () => _venue.text != (_old?.venue ?? '') || _handover.text != (_old?.handover ?? '') || _at != _old?.startsAt, child: Scaffold(
        appBar: AppBar(title: Text(widget.change == null ? 'دعوة ${widget.playerName}' : 'تغيير الدعوة')),
        body: Form(
          key: _form,
          child: Screen(
            bottom: ActionButton(widget.change == null ? 'ابعت الدعوة للنادي' : 'ابعت التغيير للنادي', _send),
            children: [
              if (widget.change != null)
                const Note('النادي وولي الأمر لازم يوافقوا من تاني.', title: 'أي تغيير بيلغي التأكيد القديم.'),
              Box(children: [
                PickField(
                    label: 'الميعاد',
                    value: _at == null ? null : '${day(_at!)}، ${clock(_at!)}',
                    empty: 'اختار اليوم والساعة',
                    icon: Icons.event_outlined,
                    onTap: _when,
                    error: _tried && _at == null ? 'اختار اليوم والساعة' : null),
                _field(_venue, 'المكان بالتفصيل', 'مثال: الصالة المغطاة، بوابة ٢'),
                _field(_handover, 'مين يستلم اللاعب ويسلّمه', 'مثال: إداري السلة عند البوابة'),
                _field(_cost, 'أي تكلفة على الأسرة', 'مثال: مفيش'),
                Text('لو فيه أي مبلغ، اكتبه هنا. الأهل لازم يعرفوه قبل ما يوافقوا.', style: context.text.bodySmall),
              ]),
              Box(title: 'إيه اللي هيحصل بعد كده', children: [
                const Steps([('المدرب', 'بيدعو', Tone.wait), ('النادي', 'يأكد', Tone.quiet), ('ولي الأمر', 'يقرر', Tone.quiet)]),
                Text('الدعوة بتروح لإداري النادي الأول. لما يأكدها، ولي الأمر يشوفها ويقرر.', style: context.text.bodySmall),
              ]),
            ],
          ),
        ),
      ));
}
