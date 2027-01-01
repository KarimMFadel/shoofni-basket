import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/mode.dart';
import '../ui/theme.dart';
import 'account.dart';
import 'invitations.dart';
import 'needs.dart';
import 'player.dart';
import 'players.dart';
import 'reports.dart';

/// Tabs follow what the person may do. One person can be a coach and a parent.
class Home extends StatefulWidget {
  const Home({super.key});

  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> {
  bool _unread = false;

  @override
  void initState() {
    super.initState();
    _checkNotices();
  }

  Future<void> _checkNotices() async {
    try {
      final list = await context.api.notifications();
      if (mounted) setState(() => _unread = list.any((n) => !n.read_));
    } catch (_) {
      // The dot is a hint; the screens themselves report problems.
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = SessionScope.of(context), me = session.me!;
    final tabs = [
      if (me.coaching.isNotEmpty) (t('احتياجاتي', 'My needs'), Icons.format_list_bulleted, NeedsScreen()),
      if (me.isPlayer)
        (t('كارتي', 'My card'), Icons.badge_outlined, const MyCard())
      else if (me.mandates.isEmpty)
        (t('لاعيبتي', 'My players'), Icons.badge_outlined, PlayersScreen()),
      (t('الدعوات', 'Invitations'), Icons.event_available_outlined, const InvitationsScreen()),
      (t('حسابي', 'Account'), Icons.person_outline, const AccountScreen()),
    ];
    final tab = session.tab.clamp(0, tabs.length - 1);
    return Scaffold(
      appBar: AppBar(
        title: Text(tabs[tab].$1),
        actions: [
          const ModeButton(),
          BarButton(
            tooltip: t('الإشعارات', 'Notifications'),
            icon: Icons.notifications_none,
            dot: _unread,
            onPressed: () async {
              await context.open<void>(const NoticesScreen());
              await _checkNotices();
            },
          ),
          const SizedBox(width: 12),
        ],
      ),
      body: tabs[tab].$3,
      bottomNavigationBar: DecoratedBox(
        position: DecorationPosition.foreground,
        decoration: BoxDecoration(border: Border(top: BorderSide(color: context.look.line))),
        child: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (i) {
          setState(() => session.tab = i);
          _checkNotices();
        },
        destinations: [for (final (name, icon, _) in tabs) NavigationDestination(icon: Icon(icon), label: name)],
      )),
    );
  }
}

class NoticesScreen extends StatelessWidget {
  const NoticesScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(t('الإشعارات', 'Notifications'))),
        body: Loader<List<Notice>>(
          load: (api) async {
            final list = await api.notifications();
            if (list.any((n) => !n.read_)) await api.readNotifications();
            return list;
          },
          builder: (context, list, _) => list.isEmpty
              ? Empty(title: t('مفيش إشعارات لسه', 'No notifications yet'))
              : Screen(children: [
                  LineBox(children: [
                    for (final n in list)
                      LineRow(
                        icon: _icon(n.kind),
                        title: notices[n.kind] ?? t('فيه جديد في حسابك', 'There is news in your account'),
                        note: t('${day(n.createdAt)}، ${clock(n.createdAt)}', '${day(n.createdAt)}, ${clock(n.createdAt)}'),
                        end: n.read_ ? null : CircleAvatar(radius: 5, backgroundColor: context.look.accent),
                        onTap: _target(context, n),
                      ),
                  ]),
                ]),
        ),
      );

  IconData _icon(String kind) => switch (kind) {
        _ when kind.startsWith('video') => Icons.videocam_outlined,
        _ when kind.startsWith('account') || kind == 'player_account_erased' => Icons.person_outline,
        _ when kind.startsWith('player') => Icons.badge_outlined,
        _ when kind.startsWith('report') => Icons.flag_outlined,
        'answers_due' => Icons.schedule,
        _ => Icons.event_available_outlined,
      };

  Future<void> _openNeed(BuildContext context, String id) async {
    try {
      final need = (await context.api.needs()).where((n) => n.id == id && n.open).firstOrNull;
      if (!context.mounted) return;
      if (need == null) return context.say(t('الاحتياج ده اتقفل', 'This need is closed'));
      await context.open<void>(CandidatesScreen(need));
    } catch (e) {
      if (context.mounted) context.say(errorText(e));
    }
  }

  VoidCallback? _target(BuildContext context, Notice n) {
    if (n.kind == 'report_closed') return () => context.open<void>(const MyReportsScreen());
    if (n.needId != null) return () => _openNeed(context, n.needId!);
    if (n.invitationId != null) return () => context.open<void>(InvitationScreen(n.invitationId!));
    if (n.playerId != null) return () => context.open<void>(PlayerScreen(n.playerId!));
    return null;
  }
}
