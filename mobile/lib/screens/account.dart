import 'package:material_ui/material_ui.dart';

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
        Box(title: me.name, children: [Facts([('الموبايل', ltr(ar(me.phone)))])]),
        for (final m in me.mandates)
          Box(title: m.clubName, trailing: Tag(m.active ? 'ساري' : 'مستني مراجعة الهوية', tone: m.active ? Tone.good : Tone.wait), children: [
            Facts([('الصفة', '${mandateKinds[m.kind] ?? m.kind}، ${m.title}'), ('لحد', shortDate(m.validUntil))]),
          ]),
        if (me.isReviewer)
          const Box(title: 'المراجعة', children: [Text('مراجعة الكروت والفيديوهات هتبقى من الموقع.')]),
        LineBox(children: [
          if (me.mandates.isNotEmpty) // A coach can be a parent too.
            LineRow(
                icon: Icons.badge_outlined,
                title: 'ولادي اللاعيبة',
                end: Icon(Icons.chevron_right, color: context.look.quiet),
                onTap: () => context.open<void>(Scaffold(appBar: AppBar(title: const Text('لاعيبتي')), body: const PlayersScreen()))),
          LineRow(
              icon: Icons.flag_outlined,
              title: 'بلاغاتي والحظر',
              end: Icon(Icons.chevron_right, color: context.look.quiet),
              onTap: () => context.open<void>(const MyReportsScreen())),
        ]),
        Box(children: [Pick(label: 'شكل التطبيق', options: modes, value: mode.value.name, onChanged: (v) => mode.choose(v!))]),
        const SizedBox(height: 8),
        ActionButton('خروج', session.signOut, main: false),
        if (!session.demo) ActionButton('خروج من كل الأجهزة', () => session.signOut(everywhere: true), main: false),
        ActionButton('امسح حسابي', () async {
          final yes = await sure(context,
              title: 'تمسح حسابك؟',
              body: 'هنمسح حسابك وكروت اللاعيبة وفيديوهاتهم، ودعواتهم هتتلغي. مفيش رجوع بعد كده. '
                    'لو بعت بلاغ قبل كده، بيفضل عند المراجع.',
              yes: 'امسح كل حاجة');
          if (yes) await session.deleteAccount();
        }, main: false, danger: true),
        Text('نسخة ${ar(appVersion)}', style: context.text.bodySmall, textAlign: TextAlign.center),
      ]),
    );
  }
}
