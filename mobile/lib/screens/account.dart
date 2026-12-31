import 'package:material_ui/material_ui.dart';

import '../data/labels.dart';
import '../data/session.dart';
import '../ui/common.dart';
import '../ui/mode.dart';
import '../ui/theme.dart';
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
        Box(title: me.name, children: [Fact('الموبايل', ltr(ar(me.phone)))]),
        for (final m in me.mandates)
          Box(title: m.clubName, trailing: Tag(m.active ? 'ساري' : 'مستني مراجعة الهوية', tone: m.active ? Tone.good : Tone.wait), children: [
            Fact('الصفة', '${mandateKinds[m.kind] ?? m.kind}، ${m.title}'),
            Fact('لحد', shortDate(m.validUntil)),
          ]),
        if (me.isReviewer)
          const Box(title: 'المراجعة', children: [Text('مراجعة البطاقات والفيديوهات هتبقى من الموقع.')]),
        OutlinedButton(onPressed: () => context.open<void>(const MyReportsScreen()), child: const Text('بلاغاتي والحظر')),
        Box(children: [Pick(label: 'شكل التطبيق', options: modes, value: mode.value.name, onChanged: (v) => mode.choose(v!))]),
        const SizedBox(height: 8),
        ActionButton('خروج', session.signOut, main: false),
        if (!session.demo) ...[
          ActionButton('خروج من كل الأجهزة', () => session.signOut(everywhere: true), main: false),
          ActionButton('امسح حسابي', () async {
            final yes = await sure(context,
                title: 'تمسح حسابك؟',
                body: 'هنمسح حسابك وبطاقات اللاعيبة وفيديوهاتهم، ودعواتهم هتتلغي. مفيش رجوع بعد كده.',
                yes: 'امسح كل حاجة');
            if (yes) await session.deleteAccount();
          }, main: false, color: context.look.bad),
        ],
        Text('نسخة ${ar(appVersion)}', style: context.text.bodySmall, textAlign: TextAlign.center),
      ]),
    );
  }
}
