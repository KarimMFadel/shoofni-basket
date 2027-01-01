import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/labels.dart';
import '../data/session.dart';
import '../ui/common.dart';
import '../ui/mode.dart';
import '../ui/theme.dart';
import 'players.dart';
import 'reports.dart';

class AccountScreen extends StatelessWidget {
  const AccountScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final session = SessionScope.of(context), me = session.me!;
    return RefreshIndicator(
      onRefresh: () async {
        try {
          await session.refreshMe();
        } catch (e) {
          if (context.mounted) context.say(errorText(e));
        }
      },
      child: Screen(children: [
        Box(title: me.name, children: [Facts([(t('الموبايل', 'Mobile'), ltr(digits(me.phone)))])]),
        for (final m in me.mandates)
          Box(title: m.clubName, trailing: Tag(m.active ? t('ساري', 'Active') : t('مستني مراجعة الهوية', 'Waiting for the identity check'), tone: m.active ? Tone.good : Tone.wait), children: [
            Facts([(t('الصفة', 'Role'), t('${mandateKinds[m.kind] ?? m.kind}، ${m.title}', '${mandateKinds[m.kind] ?? m.kind}, ${m.title}')), (t('لحد', 'Until'), shortDate(m.validUntil))]),
          ]),
        if (me.isReviewer)
          Box(title: t('المراجعة', 'Review'), children: [Text(t('مراجعة الكروت والفيديوهات هتبقى من الموقع.', 'Cards and videos will be reviewed on the website.'))]),
        LineBox(children: [
          if (me.mandates.isNotEmpty && !me.isPlayer) // A coach can be a parent too.
            LineRow(
                icon: Icons.badge_outlined,
                title: t('ولادي اللاعيبة', 'My children who play'),
                end: Icon(Icons.chevron_right, color: context.look.quiet),
                onTap: () => context.open<void>(Scaffold(appBar: AppBar(title: Text(t('لاعيبتي', 'My players'))), body: const PlayersScreen()))),
          LineRow(
              icon: Icons.flag_outlined,
              title: me.isPlayer ? t('بلاغاتي', 'My reports') : t('بلاغاتي والحظر', 'My reports and blocks'),
              end: Icon(Icons.chevron_right, color: context.look.quiet),
              onTap: () => context.open<void>(const MyReportsScreen())),
          LineRow(
              icon: Icons.lock_outline,
              title: t('سياسة الخصوصية', 'Privacy policy'),
              end: Icon(Icons.open_in_new, color: context.look.quiet),
              onTap: () => openSitePage(context, '/privacy')),
          LineRow(
              icon: Icons.description_outlined,
              title: t('شروط الاستخدام', 'Terms of use'),
              end: Icon(Icons.open_in_new, color: context.look.quiet),
              onTap: () => openSitePage(context, '/terms')),
        ]),
        Box(children: [Pick(label: t('شكل التطبيق', 'Look'), options: modes, value: mode.value.name, onChanged: (v) => mode.choose(v!)),
          Pick(
              label: 'اللغة / Language',
              options: LanguageChoice.all,
              value: language.value,
              onChanged: (v) {
                language.choose(v!, person: me.id, save: session.api.setLanguage);
                if (session.demo) session.refreshMe(); // Its made-up names are in both languages.
              }),
        ]),
        const SizedBox(height: 8),
        ActionButton(t('خروج', 'Sign out'), session.signOut, main: false),
        if (!session.demo) ActionButton(t('خروج من كل الأجهزة', 'Sign out on every device'), () => session.signOut(everywhere: true), main: false),
        ActionButton(t('امسح حسابي', 'Delete my account'), () async {
          final yes = await sure(context,
              title: t('تمسح حسابك؟', 'Delete your account?'),
              body: me.isPlayer
                  ? t('هنمسح حسابك وكارتك وفيديوهاتك، ودعواتك هتتلغي، وهنبلّغ ولي أمرك. مفيش رجوع بعد كده.',
                      "We will delete your account, your card and your videos, cancel your invitations, and tell your guardian. This can't be undone.") + reportStays
                  : t('هنمسح حسابك وكروت اللاعيبة وفيديوهاتهم، وحسابات اللاعيبة اللي وافقت عليها، ودعواتهم هتتلغي. مفيش رجوع بعد كده.',
                      "We will delete your account, your players' cards and their videos, the player accounts you approved, and cancel their invitations. This can't be undone.") + reportStays,
              yes: t('امسح كل حاجة', 'Delete everything'));
          if (yes) await session.deleteAccount();
        }, main: false, danger: true),
        Text(t('نسخة ${digits(appVersion)}', 'Version ${digits(appVersion)}'), style: context.text.bodySmall, textAlign: TextAlign.center),
      ]),
    );
  }
}
