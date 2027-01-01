import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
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
                title: t('مفيش دعوات لسه', 'No invitations yet'),
                body: context.session.me!.isPlayer
                    ? t('أي دعوة لتمرينة هتظهر هنا بعد ما النادي يأكدها، وولي أمرك هو اللي بيرد عليها.', 'Any invitation to a tryout appears here once the club confirms it, and your guardian answers it.')
                    : context.session.me!.coaching.isNotEmpty
                    ? t('لما تختار «أشوفه في تمرينة» للاعب، دعوته هتظهر هنا.', 'When you choose “Invite to a tryout” for a player, the invitation appears here.')
                    : t('أي دعوة لتمرينة هتظهر هنا بعد ما النادي يأكدها.', 'Any invitation to a tryout appears here once the club confirms it.'));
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
                  _line(
                    i,
                    [i.clubName],
                    Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 6, children: [
                      if (i.details != null) Text(t('${day(i.details!.startsAt)}، ${clock(i.details!.startsAt)}', '${day(i.details!.startsAt)}, ${clock(i.details!.startsAt)}')),
                      _state(i),
                    ]),
                  ),
                ],
              );
          return Screen(long: true, children: [
            for (final (title, list) in [(t('مستنيين ردك', 'Waiting for your answer'), mine), (t('ماشيين', 'In progress'), live), (t('خلصوا', 'Finished'), ended)])
              if (list.isNotEmpty) ...[Text(title, style: context.text.titleMedium), ...list.map(row)],
          ]);
        },
      );
}

Widget _state(Invitation i) => i.waitsForMe
    ? Tag(t('مستنية ردك', 'Waiting for your answer'), tone: Tone.wait)
    : Tag(invitationStates[i.state] ?? t('حدّث التطبيق', 'Update the app'), tone: i.over && !i.live && invitationTone(i.state) == Tone.wait ? Tone.quiet : invitationTone(i.state));

/// The coach and the club may not see the card any more. Nothing here says why.
Widget _line(Invitation i, List<String> facts, Widget tag) => switch (i.player) {
      final p? => PlayerLine(name: p.firstName, position: p.position, facts: facts, tag: tag),
      null => Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 8, children: [
          Text(t('الكارت ده ما بقاش متاح', 'This card is no longer available')),
          Text(i.clubName),
          tag,
        ]),
    };

class InvitationScreen extends StatelessWidget {
  const InvitationScreen(this.id, {super.key});
  final String id;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(t('دعوة لتمرينة', 'Invitation to a tryout'))),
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

  Future<void> _no(String title, Future<Invitation> Function(Api api, String reason) step, {String? yes}) async {
    final reason = await askText(context, title: title, hint: t('السبب (اختياري)، والطرف التاني هيشوفه', 'Reason (optional). The other side will see it'), yes: yes ?? t('ابعت الاعتذار', 'Send your answer'));
    if (reason != null && mounted) await _step((api) => step(api, reason));
  }

  /// The details once more, right before the yes. The page may not have been scrolled.
  void _yes(Invitation i, InvitationDetails d) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      enableDrag: false, // Beside it or back closes it, but not while the answer is on its way.
      useSafeArea: true,
      builder: (_) => _Confirm(i, d,
          yes: (share) => _step((api) => i.as == 'guardian'
              ? api.guardianDecision(i, accept: true, sharePhone: share)
              : api.clubDecision(i, approve: true))));

  @override
  Widget build(BuildContext context) {
    final i = widget.invitation, guardian = i.as == 'guardian', family = i.family;
    final d = i.details;
    return Screen(
      bottom: !i.waitsForMe || d == null
          ? null
          : IntrinsicHeight(
              child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
                Expanded(flex: 5, child: MainButton(onPressed: () => _yes(i, d), child: Text(guardian ? t('موافق على تمرينة ${i.playerName}', 'Yes, ${i.playerName} can go') : t('أكد الدعوة عن النادي', 'Confirm for the club'), textAlign: TextAlign.center))),
                Expanded(
                    flex: 3,
                    child: ActionButton(guardian ? t('مش موافق', 'No') : t('مش هنأكدها', "Won't confirm"),
                        () => _no(guardian ? t('تعتذر عن الدعوة؟', 'Say no to the invitation?') : t('ترفض الدعوة؟', 'Not confirm the invitation?'),
                            (api, why) => guardian ? api.guardianDecision(i, accept: false, reason: why) : api.clubDecision(i, approve: false, reason: why)),
                        main: false)),
              ]),
            ),
      children: [
        Box(children: [
          _line(i, [if (i.player case final p?) ...[years(p.age), if (p.heightCm != null) height(p.heightCm)]], _state(i)),
          Divider(),
          _steps(i),
          if (i.endReason == 'no_longer_allowed') ...[
            // Only to the guardian. To the others the bare reason would hint at a block.
            if (family) Text(t('السبب: ${endReasonText(i.endReason)}', 'Reason: ${endReasonText(i.endReason)}')),
          ] else if (guardian && i.endedBy == 'guardian' && i.endReason.isNotEmpty)
            Text(t('السبب اللي كتبته: ${i.endReason}', 'The reason you gave: ${i.endReason}'))
          else if (family && i.state == 'cancelled' && (i.endedBy == 'coach' || i.endedBy == 'officer'))
            Text(i.endedBy == 'coach' ? t('المدرب لغى الدعوة.', 'The coach cancelled the invitation.') : t('إداري النادي لغى الدعوة.', 'The club officer cancelled the invitation.'))
          else if (i.endReason.isNotEmpty)
            Text(t('السبب زي ما اتكتب، والنادي ما راجعهوش: ${endReasonText(i.endReason)}', 'Reason as written, not checked by the club: ${endReasonText(i.endReason)}')),
        ]),
        if (i.over) Note(t('مفيش حاجة تتغيّر في الدعوة دي.', 'Nothing can be changed in this invitation.'), title: t('ميعاد التمرينة عدّى.', 'The time of the tryout has passed.'), icon: Icons.schedule),
        if (d == null)
          switch (i.state) {
            'awaiting_club' => Note(t('الميعاد القديم اتلغى، فما تروحش لحد ما نبعتلك التأكيد.', "The old time is cancelled, so don't go until we send you the confirmation."),
                title: t('فيه تفاصيل جديدة والنادي لسه بيأكدها.', 'There are new details, and the club has not confirmed them yet.')),
            _ when i.as == 'player' => Note(t('ما تروحش، واسأل ولي أمرك.', "Don't go, and ask your guardian."), title: t('مفيش تمرينة متأكدة من النادي.', 'The club has not confirmed any tryout.'), tone: Tone.bad),
            _ => Note(t('ما تروحش غير لما تكلّم النادي.', "Don't go until you have called the club."), title: t('مفيش تمرينة متأكدة من النادي.', 'The club has not confirmed any tryout.'), tone: Tone.bad),
          }
        else
          Box(children: [
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(family ? t('${i.clubName} عايز يشوف ${i.playerName}', '${i.clubName} wants to see ${i.playerName}') : i.clubName, style: head(23, context.look.quiet)),
              Text(t('${day(d.startsAt)}، ${clock(d.startsAt)}', '${day(d.startsAt)}, ${clock(d.startsAt)}'), style: head(29, context.look.ink)),
            ]),
            _details(i, d),
          ]),
        // Right under the details: a wrong place or a request for money comes by phone.
        if (guardian && i.live) _warning(context, i),
        if (i.as == 'player' && i.live)
          Note(t('لو حد كلّمك إنت، أو غيّر المكان، أو طلب فلوس أو صور، ما تردش وما تروحش، وقول لولي أمرك فورًا.',
                  "If someone contacts you, changes the place, or asks for money or photos, don't answer and don't go. Tell your guardian at once."),
              title: t('ولي أمرك هو اللي بيرد على الدعوة، وبيروح معاك.', 'Your guardian answers the invitation, and goes with you.')),
        if (i.as == 'officer' && i.waitsForMe)
          Note(t('راجع الميعاد والمكان، واتأكد إن فيه حد هيستلم اللاعب ويفضل معاه لحد ما يرجع لأهله.', 'Check the time and place, and that someone will meet the player and stay with them until they are back with their family.'),
              title: t('تأكيدك معناه إن النادي عارف بالتمرينة.', 'Confirming means the club knows about this tryout.'), icon: Icons.verified_user_outlined),
        if (i.needsReleaseCheck && !family)
          Note(t('اسأل إذا كان محتاج إذن ناديه.', "Ask whether the player's current club has to give permission."), title: t('اللاعب مقيّد أو مش متأكد من قيده.', 'The player is registered, or not sure about it.')),
        if (!family)
          Box(title: t('رقم النادي الرسمي', "The club's official number"), children: [
            Text(t('ده الرقم اللي ولي الأمر بيتأكد منه.', 'This is the number the guardian checks with.')),
            OutlinedButton.icon(
                onPressed: () => call(context, i.clubPhone),
                icon: Icon(Icons.call_outlined),
                label: Text(t('كلّم النادي ${ltr(digits(i.clubPhone))}', 'Call the club ${ltr(digits(i.clubPhone))}'))),
          ]),
        if (i.guardianPhone != null)
          Box(title: t('ولي الأمر', 'Guardian'), children: [
            Text(t('وافق إنك تشوف رقمه عشان التنسيق.', 'Agreed that you can see their number to arrange the tryout.')),
            OutlinedButton.icon(
                onPressed: () => call(context, i.guardianPhone!),
                icon: Icon(Icons.call_outlined),
                label: Text(t('كلّم ولي الأمر ${ltr(digits(i.guardianPhone))}', 'Call the guardian ${ltr(digits(i.guardianPhone))}'))),
          ]),
        if (guardian) Text(t('الدعوة مش وعد بالضم، ومفيش حاجة هتحصل من غير موافقتك.', 'An invitation is not a promise of a place, and nothing happens without your yes.'), style: context.text.bodySmall),
        if (i.live && i.as == 'coach')
          ActionButton(t('غيّر الميعاد أو المكان', 'Change the time or place'), () async {
            final changed = await context.open<Invitation>(InviteForm(change: i, playerName: i.playerName));
            if (changed != null) await widget.reload();
          }, main: false),
        if (i.live && !i.waitsForMe && i.as != 'player')
          ActionButton(t('الغي الدعوة', 'Cancel the invitation'),
              () => _no(t('تلغي الدعوة؟', 'Cancel the invitation?'), (api, why) => api.cancelInvitation(i.id, why), yes: t('الغي الدعوة', 'Cancel the invitation')), main: false, danger: true),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final (label, icon, screen) in [
            (t('بلّغ عن مشكلة', 'Report a problem'), Icons.flag_outlined, ReportScreen.invitation(i)),
            if (guardian) (t('احظر المدرب أو النادي', 'Block the coach or the club'), Icons.block, BlockScreen(i)),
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

/// Seen on the page, and again beside the yes: the fixed button can be pressed
/// before the page was scrolled down to it.
Widget _warning(BuildContext context, Invitation i) =>
    Note(t('لو حد كلّمك من رقم تاني وغيّر المكان أو طلب فلوس، ما تروحش وكلّم النادي.', "If someone calls from another number, changes the place or asks for money, don't go. Call the club."),
              title: t('اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق.', 'Check with the club itself, on its official number, before you say yes.'),
              action: Link(t('كلّم النادي ${ltr(digits(i.clubPhone))}', 'Call the club ${ltr(digits(i.clubPhone))}'), () => call(context, i.clubPhone), icon: Icons.call_outlined));

Facts _details(Invitation i, InvitationDetails d) => Facts([
      (t('المكان', 'Place'), d.venue),
      (t('استلام ${i.playerName} وتسليمه للأهل', 'Meets ${i.playerName} and hands them back'), d.handover),
      (t('تكلفة التمرينة', 'Cost'), costText(d.costNote)),
      (t('المدرب', 'Coach'), i.coachName),
      (t('أكدها عن النادي', 'Confirmed for the club by'), i.confirmedBy),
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
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 24),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
        Text(guardian ? t('راجع قبل ما توافق', 'Check before you say yes') : t('راجع قبل ما تأكد', 'Check before you confirm'), style: context.text.titleLarge),
        Text(t('${day(d.startsAt)}، ${clock(d.startsAt)}', '${day(d.startsAt)}, ${clock(d.startsAt)}'), style: head(29, context.look.ink)),
        _details(i, d),
        if (guardian) ...[
          _warning(context, i),
          Tick(t('إداري النادي يشوف رقمي، أو المدرب لو النادي مالوش إداري هنا، عشان ينسّق معايا (اختياري)', 'Let the club officer see my number to arrange it, or the coach if the club has no officer here (optional)'),
              on: _sharePhone, onChanged: (v) => setState(() => _sharePhone = v)),
        ],
        ActionButton(guardian ? t('أيوه، موافق على التمرينة', 'Yes, ${i.playerName} is going') : t('أيوه، النادي بيأكدها', 'Yes, the club confirms'), () async {
          final navigator = Navigator.of(context);
          try {
            await widget.yes(_sharePhone);
          } finally {
            navigator.pop(); // Also when it was refused: the page behind shows what changed.
          }
        }),
        TextButton(onPressed: () => Navigator.maybePop(context), child: Text(t('رجوع', 'Back'))),
      ]),
    );
  }
}

Steps _steps(Invitation i) {
  final club = t('النادي', 'Club'), guardian = t('ولي الأمر', 'Guardian');
  final later = (guardian, t('لسه', 'Not yet'), Tone.quiet), yes = (club, t('أكد', 'Confirmed'), Tone.good), off = t('اتلغت', 'Cancelled'), new_ = t('حدّث التطبيق', 'Update the app');
  return Steps([
    (t('المدرب', 'Coach'), t('دعا', 'Invited'), Tone.good),
    ...switch (i.state) {
      'awaiting_club' => [(club, t('مستنيين الرد', 'Waiting'), Tone.wait), later],
      'awaiting_guardian' => [yes, (guardian, t('مستنيين الرد', 'Waiting'), Tone.wait)],
      'accepted' => [yes, (guardian, t('وافق', 'Said yes'), Tone.good)],
      'club_declined' => [(club, t('ما أكدش', 'Not confirmed'), Tone.bad), later],
      'guardian_declined' => [yes, (guardian, t('اعتذر', 'Said no'), Tone.bad)],
      'cancelled' => [(club, off, Tone.quiet), (guardian, off, Tone.quiet)],
      _ => [(club, new_, Tone.quiet), (guardian, new_, Tone.quiet)],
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
      _cost = TextEditingController(text: _costBefore);
  late final _costBefore = costText(_old?.costNote ?? 'مفيش');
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
        helpText: t('يوم التمرينة', 'Day of the tryout'));
    if (date == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(start), helpText: t('الساعة', 'Time'));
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
          validator: (v) => v!.trim().isEmpty ? t('اكتب $label', 'Fill this in') : null));

  @override
  Widget build(BuildContext context) => KeepTyped(typed: () => _venue.text != (_old?.venue ?? '') || _handover.text != (_old?.handover ?? '') || _cost.text != _costBefore || _at != _old?.startsAt, child: Scaffold(
        appBar: AppBar(title: Text(widget.change == null ? t('دعوة ${widget.playerName}', 'Invite ${widget.playerName}') : t('تغيير الدعوة', 'Change the invitation'))),
        body: Form(
          key: _form,
          child: Screen(
            bottom: ActionButton(widget.change == null ? t('ابعت الدعوة للنادي', 'Send to the club') : t('ابعت التغيير للنادي', 'Send the change to the club'), _send),
            children: [
              if (widget.change != null)
                Note(t('النادي وولي الأمر لازم يوافقوا من تاني.', 'The club and the guardian must agree again.'), title: t('أي تغيير بيلغي التأكيد القديم.', 'Any change cancels the earlier confirmation.')),
              Box(children: [
                PickField(
                    label: t('الميعاد', 'Day and time'),
                    value: _at == null ? null : t('${day(_at!)}، ${clock(_at!)}', '${day(_at!)}, ${clock(_at!)}'),
                    empty: t('اختار اليوم والساعة', 'Choose the day and time'),
                    icon: Icons.event_outlined,
                    onTap: _when,
                    error: _tried && _at == null ? t('اختار اليوم والساعة', 'Choose the day and time') : null),
                _field(_venue, t('المكان بالتفصيل', 'Exact place'), t('مثال: الصالة المغطاة، بوابة ٢', 'Example: indoor hall, gate 2')),
                _field(_handover, t('مين يستلم اللاعب ويسلّمه', 'Who meets the player and hands them back'), t('مثال: إداري السلة عند البوابة', 'Example: the basketball officer at the gate')),
                _field(_cost, t('أي تكلفة على الأسرة', 'Any cost to the family'), t('مثال: مفيش', 'Example: none')),
                Text(t('لو فيه أي مبلغ، اكتبه هنا. الأهل لازم يعرفوه قبل ما يوافقوا.', 'Write any amount here. Families must know it before they say yes.'), style: context.text.bodySmall),
              ]),
              Box(title: t('إيه اللي هيحصل بعد كده', 'What happens next'), children: [
                Steps([(t('المدرب', 'Coach'), t('بيدعو', 'Invites'), Tone.wait), (t('النادي', 'Club'), t('يأكد', 'Confirms'), Tone.quiet), (t('ولي الأمر', 'Guardian'), t('يقرر', 'Decides'), Tone.quiet)]),
                Text(t('الدعوة بتروح لإداري النادي الأول. لما يأكدها، ولي الأمر يشوفها ويقرر.', 'The invitation goes to the club officer first. Once it is confirmed, the guardian sees it and decides.'), style: context.text.bodySmall),
              ]),
            ],
          ),
        ),
      ));
}
