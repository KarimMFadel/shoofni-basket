import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import 'player.dart';

/// For the guardian: the account of a player who signed up, and what the guardian may do about it.
class PlayerAccountScreen extends StatelessWidget {
  const PlayerAccountScreen(this.account, {super.key});
  final PlayerAccount account;

  Future<void> _birth(BuildContext context) async {
    final now = DateTime.now(), least = context.session.meta.minSignUpAge, navigator = Navigator.of(context), api = context.api;
    final day = await showDatePicker(
      context: context,
      initialDate: account.birthDate,
      firstDate: DateTime(now.year - 18, now.month, now.day + 1),
      lastDate: DateTime(now.year - least, now.month, now.day),
      helpText: t('تاريخ ميلاد اللاعب', "The player's date of birth"),
    );
    if (day == null || day == account.birthDate) return;
    await api.setBirthDate(account.id, wireDate(day));
    if (!context.mounted) return;
    context.say(t('تاريخ الميلاد اتحفظ', 'The date of birth is saved'));
    navigator.pop();
  }

  Future<void> _erase(BuildContext context) async {
    final yes = await sure(context,
        title: t('تسحب موافقتك على حساب ${account.firstName}؟', "Withdraw your agreement to ${account.firstName}'s account?"),
        body: t('الحساب هيتقفل فورًا، وهيتمسح معاه الكارت والفيديوهات والدعوات. مفيش رجوع بعد كده.',
            "The account closes at once, and the card, videos and invitations are erased with it. This can't be undone."),
        yes: t('اسحب الموافقة وامسح', 'Withdraw and erase'));
    if (!yes || !context.mounted) return;
    final navigator = Navigator.of(context);
    await context.api.deletePlayerAccount(account.id);
    navigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    final a = account, left = a.agreedUntil.difference(DateTime.now());
    return Scaffold(
      appBar: AppBar(title: Text(t('حساب ${a.firstName}', "${a.firstName}'s account"))),
      body: Screen(children: [
        if (a.state == 'held')
          Note(t('المراجع هيكلّمك على رقمك قبل ما الحساب يفتح.', 'The reviewer will call you on your number before the account opens.'), title: t('الموافقة عند المراجع', 'The reviewer has your approval')),
        if (left.isNegative)
          Note(t('الحساب مقفول لحد ما توافق تاني.', 'The account is closed until you agree again.'), title: t('موافقتك وقتها خلص', 'Your agreement has run out'))
        else if (a.state == 'closed')
          Note(t('المراجع وقفه. لو مش عارف السبب، كلّم المسؤول عن التجربة.', "The reviewer stopped it. If you don't know why, contact the person who runs this trial."), title: t('الحساب موقوف', 'The account is stopped')),
        Box(children: [
          Facts([
            (t('الحساب', 'Account'), accountStates[a.state] ?? t('حدّث التطبيق', 'Update the app')),
            (t('موافقتك لحد', 'You agreed until'), shortDate(a.agreedUntil)),
          ]),
          if (a.birthDate != null) ...[
            Facts([(t('تاريخ الميلاد', 'Date of birth'), shortDate(a.birthDate!))]),
            ActionButton(t('صحح تاريخ الميلاد', 'Correct the date of birth'), () => _birth(context), main: false, icon: Icons.edit_calendar_outlined),
            Text(t('راجعه دلوقتي. بعد ما الكارت يتعمل بيتغيّر من الكارت، ومنك إنت بس.', 'Check it now. Once there is a card it is changed on the card, and only by you.'), style: context.text.bodySmall),
          ],
        ]),
        Box(title: t('مين يقدر يعمل إيه', 'Who can do what'), children: [
          Text(t('${a.firstName} يقدر يملا الكارت ويضيف فيديوهات ويشوف الدعوات.', '${a.firstName} can fill in the card, add videos and see invitations.')),
          Text(t('إنت بس اللي توافق على عرض الكارت للمدربين، وترد على الدعوات، وتحظر.', 'Only you agree to showing the card to coaches, answer invitations, and block.')),
        ]),
        Box(title: t('اللي وافقت عليه', 'What you agreed to'), children: [Text(a.agreed)]),
        if (left < const Duration(days: 30))
          ActionButton(t('اقرا ووافق تاني', 'Read and agree again'), () async {
            final agreed = await context.open<bool>(ConsentScreen(
                name: a.firstName, kind: 'open_account', title: t('فتح حساب اللاعب', "Opening the player's account"),
                agree: (api, text) => api.agreeAgain(a.id, text, language: language.value)));
            if (agreed == true && context.mounted) Navigator.pop(context);
          }),
        ActionButton(t('اسحب موافقتك وامسح الحساب', 'Withdraw your agreement and erase the account'), () => _erase(context), main: false, danger: true),
      ]),
    );
  }
}
