import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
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
  int _tab = 0;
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
    final me = SessionScope.of(context).me!;
    final tabs = [
      if (me.coaching.isNotEmpty) ('احتياجاتي', Icons.search, const NeedsScreen()),
      if (me.mandates.isEmpty) ('لاعيبتي', Icons.badge_outlined, const PlayersScreen()),
      ('الدعوات', Icons.event_available_outlined, const InvitationsScreen()),
      ('حسابي', Icons.person_outline, const AccountScreen()),
    ];
    final tab = _tab.clamp(0, tabs.length - 1);
    return Scaffold(
      appBar: AppBar(
        title: Text(tabs[tab].$1),
        actions: [
          IconButton(
            tooltip: 'الإشعارات',
            icon: Badge(isLabelVisible: _unread, backgroundColor: context.look.accent, child: Icon(Icons.notifications_none)),
            onPressed: () async {
              await context.open<void>(const NoticesScreen());
              await _checkNotices();
            },
          ),
        ],
      ),
      body: tabs[tab].$3,
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (i) {
          setState(() => _tab = i);
          _checkNotices();
        },
        destinations: [for (final (name, icon, _) in tabs) NavigationDestination(icon: Icon(icon), label: name)],
      ),
    );
  }
}

class NoticesScreen extends StatelessWidget {
  const NoticesScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('الإشعارات')),
        body: Loader<List<Notice>>(
          load: (api) async {
            final list = await api.notifications();
            if (list.any((n) => !n.read_)) await api.readNotifications();
            return list;
          },
          builder: (context, list, _) => list.isEmpty
              ? const Empty(title: 'مفيش إشعارات لسه')
              : Screen(children: [
                  for (final n in list)
                    Box(onTap: _target(context, n), children: [
                      Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: CircleAvatar(radius: 4, backgroundColor: n.read_ ? context.look.line : context.look.accent),
                        ),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(notices[n.kind] ?? 'فيه جديد في حسابك', style: context.text.bodyLarge),
                            Text('${day(n.createdAt)}، ${clock(n.createdAt)}', style: context.text.bodySmall),
                          ]),
                        ),
                      ]),
                    ]),
                ]),
        ),
      );

  VoidCallback? _target(BuildContext context, Notice n) {
    if (n.kind == 'report_closed') return () => context.open<void>(const MyReportsScreen());
    if (n.invitationId != null) return () => context.open<void>(InvitationScreen(n.invitationId!));
    if (n.playerId != null) return () => context.open<void>(PlayerScreen(n.playerId!));
    return null;
  }
}
