import 'dart:async';

import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'data/api.dart';
import 'data/demo.dart';
import 'data/labels.dart';
import 'data/session.dart';
import 'data/uploads.dart';
import 'screens/home.dart';
import 'screens/sign_in.dart';
import 'ui/common.dart';
import 'ui/mode.dart';
import 'ui/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  await initializeDateFormatting('ar_EG');
  await mode.load();
  final Session session;
  if (apiUrl.isEmpty) {
    final backend = DemoBackend();
    session = Session(api: Api(backend, Uri.parse('https://demo.invalid')), uploads: DemoUploads(backend), demo: true);
  } else {
    final base = Uri.parse(apiUrl), uploads = BackgroundUploads(base);
    await uploads.open();
    session = Session(api: Api(http.Client(), base), uploads: uploads);
    unawaited(session.media.clear(olderThan: const Duration(days: 1))); // A clip lost with the camera is still picked up.
  }
  runApp(ScoutingApp(session));
  session.start();
}

class ScoutingApp extends StatefulWidget {
  const ScoutingApp(this.session, {super.key});
  final Session session;

  @override
  State<ScoutingApp> createState() => _ScoutingAppState();
}

class _ScoutingAppState extends State<ScoutingApp> {
  late final _back = AppLifecycleListener(onResume: () {
    if (widget.session.stage == Stage.signedIn) widget.session.uploads.resume();
  });

  @override
  void initState() {
    super.initState();
    _back;
  }

  @override
  void dispose() {
    _back.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SessionScope(
        session: widget.session,
        child: ListenableBuilder(
          listenable: Listenable.merge([widget.session, mode]),
          // A new key drops every open screen when someone signs in or out.
          builder: (context, _) => MaterialApp(
            key: ValueKey((widget.session.stage, widget.session.me?.id)),
            title: appName,
            debugShowCheckedModeBanner: false,
            theme: theme(Look.light),
            darkTheme: theme(Look.dark),
            themeMode: mode.value,
            builder: (context, child) => AnnotatedRegion(value: overlay(context.look), child: child!),
            locale: const Locale('ar', 'EG'),
            supportedLocales: const [Locale('ar', 'EG')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: switch (widget.session.stage) {
              Stage.starting => const Scaffold(body: Center(child: CircularProgressIndicator())),
              Stage.offline => Scaffold(
                  body: Empty(
                      title: 'مفيش اتصال بالسيرفر',
                      body: 'اتأكد من النت. لو فيه فيديو بيترفع هيكمّل لوحده لما النت يرجع.',
                      action: MainButton(onPressed: widget.session.start, child: const Text('جرّب تاني')))),
              Stage.tooOld => const Scaffold(
                  body: Empty(title: 'النسخة دي قديمة', body: 'نزّل آخر نسخة من التطبيق عشان تكمّل.')),
              Stage.signedOut => const SignIn(),
              Stage.signedIn => const Home(),
            },
          ),
        ),
      );
}
