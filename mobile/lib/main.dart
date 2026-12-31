import 'dart:async';

import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'data/language.dart';
import 'data/api.dart';
import 'data/demo.dart';
import 'data/labels.dart';
import 'data/session.dart';
import 'data/uploads.dart';
import 'screens/home.dart';
import 'screens/sign_in.dart';
import 'screens/sign_up.dart';
import 'ui/common.dart';
import 'ui/mode.dart';
import 'ui/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  await initializeDateFormatting('ar_EG');
  await initializeDateFormatting('en_GB');
  await mode.load();
  await language.load();
  final Session session;
  if (apiUrl.isEmpty) {
    final backend = DemoBackend();
    session = Session(api: Api(backend, Uri.parse('https://demo.invalid')), uploads: DemoUploads(backend), demo: true, demoGuardian: backend.guardianAnswers);
  } else {
    final base = Uri.parse(apiUrl), uploads = BackgroundUploads(base);
    await uploads.open();
    session = Session(api: Api(http.Client(), base), uploads: uploads);
    unawaited(session.media.clear(olderThan: Duration(days: 1))); // A clip lost with the camera is still picked up.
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
          listenable: Listenable.merge([widget.session, mode, language]),
          // A new key drops every open screen when someone signs in or out,
          // and draws every word again in another language.
          builder: (context, _) => MaterialApp(
            key: ValueKey((widget.session.stage, widget.session.me?.id, widget.session.me?.playerAccount, language.value)),
            title: appName,
            debugShowCheckedModeBanner: false,
            theme: theme(Look.light),
            darkTheme: theme(Look.dark),
            themeMode: mode.value,
            builder: (context, child) => AnnotatedRegion(value: overlay(context.look), child: child!),
            locale: t(Locale('ar', 'EG'), Locale('en', 'GB')),
            supportedLocales: [Locale('ar', 'EG'), Locale('en', 'GB')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: switch (widget.session.stage) {
              Stage.starting => Scaffold(body: Center(child: CircularProgressIndicator())),
              Stage.offline => Scaffold(
                  body: Empty(
                      title: t('مفيش اتصال بالسيرفر', "Can't reach the server"),
                      body: t('اتأكد من النت. لو فيه فيديو بيترفع هيكمّل لوحده لما النت يرجع.', 'Check your internet. If a video is uploading, it will carry on by itself when the internet is back.'),
                      action: MainButton(onPressed: widget.session.start, child: Text(t('جرّب تاني', 'Try again'))))),
              Stage.tooOld => Scaffold(
                  body: Empty(title: t('النسخة دي قديمة', 'This version is too old'), body: t('نزّل آخر نسخة من التطبيق عشان تكمّل.', 'Get the newest version of the app to carry on.'))),
              Stage.signedOut => SignIn(),
              // Anything but open shows where the account stands, also a state this version doesn't know.
              Stage.signedIn => const {null, 'open'}.contains(widget.session.me!.playerAccount) ? const Home() : const Waiting(),
            },
          ),
        ),
      );
}
