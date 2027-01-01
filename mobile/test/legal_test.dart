import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/data/language.dart';
import 'package:scouting/ui/common.dart';

import 'package:flutter/services.dart';
import 'package:plugin_platform_interface/plugin_platform_interface.dart';
import 'package:url_launcher_platform_interface/link.dart';
import 'package:url_launcher_platform_interface/url_launcher_platform_interface.dart';

import 'helpers.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  tearDown(() => language.value = 'ar');

  test("the website's pages open in the app's language", () {
    expect(sitePage('https://site.invalid', '/privacy').toString(), 'https://site.invalid/privacy?lang=ar');
    language.value = 'en';
    expect(sitePage('http://10.0.2.2:8080/', '/terms').toString(), 'http://10.0.2.2:8080/terms?lang=en');
  });

  inBoth('the policy and the terms are in reach before and after signing in', (t) async {
    await openApp(t);
    await t.choose('سياسة الخصوصية');
    expect(find.text(w('الصفحة دي على الموقع، والنسخة دي للتجربة من غير موقع.')), findsOneWidget); // The trial app has no server.
    await t.pump(const Duration(seconds: 5));
    await t.pumpAndSettle();
    await t.choose('ولي أمر');
    await t.choose('حسابي');
    for (final page in ['سياسة الخصوصية', 'شروط الاستخدام']) {
      await t.scrollUntilVisible(find.text(w(page)), 150, scrollable: find.byType(Scrollable).hitTestable().first);
      expect(find.text(w(page)), findsOneWidget);
    }
    await shot(t, '60-account');
  });

  inBoth('a page opens outside the app, and it says so when nothing can open it', (t) async {
    final browser = _Browser();
    UrlLauncherPlatform.instance = browser;
    await openApp(t);
    final context = t.element(find.byType(LegalLinks));
    for (final answer in [() => true, () => false, () => throw PlatformException(code: 'none')]) {
      browser.answer = answer;
      await openSitePage(context, '/privacy', site: 'https://site.invalid');
      await t.pump();
      expect(find.text(w('ما قدرناش نفتح الصفحة.')), browser.opened.length == 1 ? findsNothing : findsOneWidget);
    }
    expect(browser.opened.toSet(), {'https://site.invalid/privacy?lang=${language.value}'});
    expect(browser.mode, PreferredLaunchMode.externalApplication);
  });
}

class _Browser extends UrlLauncherPlatform with MockPlatformInterfaceMixin {
  final opened = <String>[];
  bool Function() answer = () => true;
  PreferredLaunchMode? mode;
  @override
  LinkDelegate? get linkDelegate => null;
  @override
  Future<bool> launchUrl(String url, LaunchOptions options) async {
    opened.add(url);
    mode = options.mode;
    return answer();
  }
}
