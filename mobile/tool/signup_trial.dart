/// Walks a made-up player through sign-up with the app's real client and the real backend.
/// Needs `make run` in ../backend. Run: flutter test tool/signup_trial.dart
library;

import 'dart:convert';
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:scouting/data/api.dart';
import 'package:scouting/data/labels.dart';

Matcher refuses(String code) => throwsA(isA<ApiError>().having((e) => e.code, 'code', code));

void main() {
  test('sign up, wait, be approved, make a card, and end it', () async {
    final base = Uri.parse('http://localhost:8080');
    final player = Api(http.Client(), base), guardian = Api(http.Client(), base);
    final n = 1000 + Random().nextInt(9000), phone = '+20190001$n', guardianPhone = '+20190002$n';

    final code = await player.requestSignUpCode(phone);
    final (key, me) = await player.signUp((phone: phone, firstName: 'نور', birthDate: '2012-01-01', guardianPhone: '+20190003$n'), code!);
    player.token = key;
    expect(me.playerAccount, 'waiting');
    final wait = await player.correctGuardianPhone(guardianPhone);
    expect((wait.state, wait.canCorrect, wait.messageOnItsWay || wait.messageSentAt != null, wait.expiresAt != null), ('waiting', false, true, true));
    var left = wait;
    for (var i = 0; i < 40 && left.messageSentAt == null; i++) {
      await Future<void>.delayed(const Duration(seconds: 1));
      left = await player.mySignUp();
    }
    expect((left.messageSentAt != null, left.messageOnItsWay), (true, false));
    await expectLater(player.askGuardianAgain(), refuses('too_soon'));
    await expectLater(player.correctGuardianPhone('+20190004$n'), refuses('already_corrected'));
    await expectLater(player.players(), refuses('guardian_approval_needed'));

    await player.report({'about': 'general', 'reason': 'other', 'note': 'تجربة'});
    expect((await player.reports()).single.about, 'general');
    await expectLater(player.report({'about': 'general', 'reason': 'other', 'note': ' '}), refuses('note_needed'));

    // What the website does with the shared link.
    final token = wait.shareLink!.split('#')[1];
    Future<Json> site(String step, Json body) async {
      final r = await http.post(base.resolve('/v1/guardian-requests/$step'), headers: {'Content-Type': 'application/json'}, body: jsonEncode({'token': token, ...body}));
      return jsonDecode(utf8.decode(r.bodyBytes)) as Json;
    }

    final asked = await site('open', {}), sent = await site('code', {});
    final yes = await site('approve', {
      'code': sent['dev_code'], 'request_id': sent['request_id'], 'name': 'ولي أمر تجريبي', 'relation': 'father',
      'version': (asked['text'] as Json)['version'], 'language': 'ar', 'client': 'app', //
    });
    guardian.token = yes['token'] as String;
    expect((await player.me()).playerAccount, 'open');

    final account = (await guardian.playerAccounts()).single;
    await guardian.setBirthDate(account.id, '2011-05-05');
    final birth = (await player.mySignUp()).birthDate!;
    expect(wireDate(birth), '2011-05-05');
    final card = {
      'first_name': 'نور', 'birth_date': wireDate(birth), 'category': 'boys', 'position': 'center', 'height_cm': null, 'experience': 'مدرسة',
      'registration': 'free', 'governorate': 'القاهرة', 'travel': '', 'training_days': <String>[], 'strengths': <String>[], 'improving': '',
      'stats': '', 'information_source': 'player', //
    };
    final mine = await player.createPlayer(card);
    expect(mine.ownAccount, isTrue);
    await player.changePlayer(mine.id, {...card, 'experience': 'أكاديمية'});
    await expectLater(player.submitPlayer(mine.id), refuses('consent_needed'));
    await expectLater(player.changePlayer(mine.id, {...card, 'birth_date': '2010-01-01'}), refuses('guardian_only'));
    await expectLater(player.withdrawConsent(mine.id, 'show_profile'), refuses('guardian_only'));
    for (final ok in [player.invitations, player.blocks, player.reports]) {
      expect(await ok(), isEmpty);
    }
    for (final side in [player, guardian]) {
      expect((await side.notifications()).map((n) => n.kind), everyElement(isIn(notices.keys)));
    }

    final texts = await guardian.consentTexts();
    await guardian.agreeAgain(account.id, texts.firstWhere((x) => x.kind == 'open_account'), language: 'ar');
    await guardian.grantConsent(mine.id, texts.firstWhere((x) => x.kind == 'show_profile'), language: 'ar');
    await player.submitPlayer(mine.id);
    expect((await player.player(mine.id)).status, 'in_review');
    await guardian.deletePlayerAccount(account.id);
    await expectLater(player.me(), refuses('signed_out'));
    await guardian.deleteMe();
  });
}
