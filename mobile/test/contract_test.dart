import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:scouting/data/api.dart';
import 'package:scouting/data/demo.dart';
import 'package:scouting/data/labels.dart' as labels;
import 'package:scouting/data/labels.dart' show wireDate;
import 'package:scouting/data/language.dart';
import 'package:scouting/data/session.dart';
import 'package:yaml/yaml.dart';

final spec = loadYaml(File('../backend/openapi.yaml').readAsStringSync()) as YamlMap;
YamlMap schema(String name) => ((spec['components'] as YamlMap)['schemas'] as YamlMap)[name] as YamlMap;

YamlMap resolve(YamlMap s) => s[r'$ref'] is String ? schema((s[r'$ref'] as String).split('/').last) : s;

Iterable<Object?> enumOf(String type, String field) {
  final s = resolve((schema(type)['properties'] as YamlMap)[field] as YamlMap);
  return (s['enum'] ?? (s['items'] as YamlMap)['enum']) as YamlList;
}

/// Checks [value] against the parts of JSON Schema the spec uses.
void check(Object? value, YamlMap raw, String where) {
  if (raw['anyOf'] is YamlList) { // A named type or null.
    if (value != null) check(value, (raw['anyOf'] as YamlList).first as YamlMap, where);
    return;
  }
  final s = resolve(raw), types = s['type'] is YamlList ? s['type'] as YamlList : [s['type']];
  if (value == null) return expect(types, contains('null'), reason: where);
  switch (value) {
    case Map():
      expect(types, contains('object'), reason: where);
      final fields = s['properties'] as YamlMap;
      for (final needed in s['required'] as YamlList? ?? const []) {
        expect(value.keys, contains(needed), reason: where);
      }
      for (final MapEntry(:key, value: v) in value.entries) {
        expect(fields.keys, contains(key), reason: where);
        check(v, fields[key] as YamlMap, '$where.$key');
      }
    case List():
      expect(types, contains('array'), reason: where);
      for (final v in value) {
        check(v, s['items'] as YamlMap, '$where[]');
      }
    default:
      expect(types, contains(switch (value) { int() => 'integer', bool() => 'boolean', _ => 'string' }), reason: where);
      if (s['enum'] != null) expect(s['enum'], contains(value), reason: where);
      if (s['pattern'] != null) expect(value, matches(RegExp(s['pattern'] as String)), reason: where);
      if (s['format'] == 'date-time') expect(DateTime.parse(value as String).isUtc, isTrue, reason: where);
  }
}

/// The operation in the spec for a real request, whatever the ids in it.
YamlMap operation(String method, Uri url) {
  final asked = url.path.split('/');
  final paths = (spec['paths'] as YamlMap).entries.where((e) {
    final p = (e.key as String).split('/');
    return p.length == asked.length &&
        [for (var i = 0; i < p.length; i++) p[i].startsWith('{') || p[i] == asked[i]].every((same) => same);
  });
  for (final p in paths) {
    final op = (p.value as YamlMap)[method.toLowerCase()];
    if (op != null) return op as YamlMap;
  }
  fail('$method ${url.path} is not in openapi.yaml');
}

YamlMap? body(Object? holder) =>
    (((holder as YamlMap?)?['content'] as YamlMap?)?.values.first as YamlMap?)?['schema'] as YamlMap?;

void main() {
  test('every request and every made-up answer matches openapi.yaml', () async {
    final seen = <String>{};
    final backend = DemoBackend(pause: Duration.zero, reviewAfter: Duration.zero);
    final client = MockClient((request) async {
      final op = operation(request.method, request.url), where = op['operationId'] as String;
      seen.add(where);
      if (request.body.isNotEmpty) check(jsonDecode(request.body), body(op['requestBody'])!, '$where request');
      final answer = await http.Response.fromStream(await backend.send(request));
      final good = (op['responses'] as YamlMap).entries.firstWhere((e) => '${e.key}'.startsWith('2'));
      final expected = body(good.value);
      if (answer.statusCode == 200 && expected != null) check(jsonDecode(utf8.decode(answer.bodyBytes)), expected, '$where answer');
      return answer;
    });
    final api = Api(client, Uri.parse('https://demo.invalid'));
    Future<Me> enter(String phone) async {
      final (token, me) = await api.login(phone, (await api.requestCode(phone))!);
      api.token = token;
      return me;
    }

    final meta = await api.meta();
    expect(meta.maxClips, 3);

    // The guardian adds a player, and changes the card.
    await enter('+201900000005');
    await api.me();
    final card = {
      'first_name': 'كريم', 'birth_date': '${DateTime.now().year - 15}-01-01', 'category': 'boys', 'position': 'center',
      'second_position': 'power_forward', 'height_cm': 195, 'height_measured_on': '2026-12-01', 'dominant_hand': 'left',
      'experience': 'مدرسة', 'registration': 'free', 'governorate': 'إسكندرية', 'travel': '', 'training_days': ['sat'],
      'strengths': ['الطول'], 'improving': '', 'stats': '', 'information_source': 'player', //
    };
    final player = await api.createPlayer(card);
    await api.changePlayer(player.id, {...card, 'height_cm': null});
    expect(() => api.submitPlayer(player.id), throwsA(isA<ApiError>().having((e) => e.code, 'code', 'consent_needed')));
    for (final text in (await api.consentTexts()).where((x) => labels.consentTitles.containsKey(x.kind))) {
      await api.grantConsent(player.id, text, language: language.value);
    }
    final video = await api.startVideo(player.id, {
      'size_bytes': 100, 'duration_ms': 5000, 'setting': 'match', 'recorded_on': '2026-12-01', 'jersey': '٧',
      'moments': [const Moment('shooting', Duration(seconds: 1)).write()], //
    });
    backend.videoArrived(video);
    await api.submitPlayer(player.id);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    await api.watchLink(video);
    expect((await api.player(player.id)).status, 'published');
    expect(await api.players(), hasLength(3));

    // The coach finds the player and invites them.
    final coach = await enter('+201900000002');
    final need = await api.createNeed({
      'club_id': coach.coaching.first.clubId, 'category': 'boys', 'position': 'center', 'min_age': 14, 'max_age': 16,
      'min_height_cm': 190, 'note': '', //
    });
    await api.needs();
    final found = (await api.candidates(need.id)).firstWhere((c) => c.id == player.id);
    expect(found.mayAskPreviousClub, isTrue);
    await api.respond(need.id, player.id, 'question', 'دفاعه؟');
    expect((await api.candidates(need.id)).firstWhere((c) => c.id == player.id).decision, 'question');
    final details = {
      'starts_at': DateTime.now().add(const Duration(days: 2)).toUtc().toIso8601String(), 'venue': 'الصالة',
      'handover': 'الإداري', 'cost_note': 'مفيش', //
    };
    var i = await api.invite(need.id, player.id, details);

    await enter('+201900000004');
    i = await api.clubDecision(i, approve: true);
    await enter('+201900000005');
    i = await api.guardianDecision(i, accept: true, sharePhone: true);
    expect(i.state, 'accepted');

    // The guardian blocks: the coach sees neither the player nor why. Then all is undone.
    await api.report({'invitation_id': i.id, 'about': 'coach', 'reason': 'money', 'note': 'طلب فلوس', 'block': 'club'});
    expect((await api.reports()).single.reason, 'money');
    await api.report({'about': 'general', 'reason': 'other', 'note': 'مشكلة'});
    await api.unblock((await api.blocks()).single.id);
    await enter('+201900000002');
    expect((await api.invitation(i.id)).endReason, 'no_longer_allowed');
    await api.report({'player_id': player.id, 'about': 'player_card', 'reason': 'other', 'note': 'الطول مش مظبوط'});
    i = await api.invite(need.id, player.id, details);
    await enter('+201900000005');
    expect(() => api.block(i.id, 'coach'), throwsA(isA<ApiError>())); // Not theirs to see yet.
    await enter('+201900000004');
    i = await api.clubDecision(i, approve: true);
    await enter('+201900000005');
    await api.block(i.id, 'coach');
    await enter('+201900000002');
    expect((await api.candidates(need.id)).where((c) => c.id == player.id), isEmpty);
    await enter('+201900000005');
    await api.unblock((await api.blocks()).single.id);
    await enter('+201900000002');
    i = await api.invite(need.id, player.id, details);
    await enter('+201900000004');
    i = await api.clubDecision(i, approve: true);
    await enter('+201900000005');
    i = await api.guardianDecision(i, accept: true, sharePhone: true);

    // A new place voids both answers, and the guardian doesn't see it before the club does.
    final before = i;
    await enter('+201900000002');
    await api.changeInvitation(i.id, {...details, 'venue': 'صالة تانية'});
    await enter('+201900000005');
    i = await api.invitation(i.id);
    expect(i.state, 'awaiting_club');
    expect(i.details, isNull);
    expect(() => api.guardianDecision(before, accept: true),
        throwsA(isA<ApiError>().having((e) => e.code, 'code', 'invitation_changed')));

    await api.invitations();
    await api.cancelInvitation(i.id, 'مش هنقدر');
    await api.notifications();
    await api.readNotifications();
    await api.deleteVideo(video);
    await api.withdrawConsent(player.id, 'show_profile');
    await api.deletePlayer(player.id);
    await enter('+201900000002');
    await api.closeNeed(need.id);
    await enter('+201900000005');
    await api.setLanguage('en');
    await api.deleteMe();
    await api.logout(everywhere: true);

    // A player signs up, corrects the number, and the guardian approves.
    api.token = null;
    const phone = '+201900000100';
    final code = await api.requestSignUpCode(phone);
    final (token, me) = await api.signUp((phone: phone, firstName: 'نور', birthDate: '${DateTime.now().year - 15}-01-01', guardianPhone: '+201900000006'), code!);
    api.token = token;
    expect(me.playerAccount, 'waiting');
    final wait = await api.mySignUp();
    expect((wait.state, wait.guardianPhone), ('waiting', '+20*******006'));
    expect((await api.correctGuardianPhone('+201900000005')).canCorrect, isFalse);
    expect(() => api.askGuardianAgain(), throwsA(isA<ApiError>()));
    var changed = 0;
    api.onAccountChanged = () => changed++;
    await expectLater(api.players(), throwsA(isA<ApiError>()));
    expect(changed, 1);
    backend.guardianAnswers(true);
    expect((await api.me()).playerAccount, 'open');
    await enter('+201900000005');
    final account = (await api.playerAccounts()).single;
    await api.setBirthDate(account.id, '${DateTime.now().year - 14}-01-01');
    await api.agreeAgain(account.id, (await api.consentTexts()).firstWhere((x) => x.kind == 'open_account'), language: 'ar');
    api.token = token;
    expect(() => api.createPlayer(card), throwsA(isA<ApiError>().having((e) => e.code, 'code', 'guardian_only')));
    final mine = await api.createPlayer({...card, 'birth_date': wireDate((await api.mySignUp()).birthDate!)});
    expect(mine.ownAccount, isTrue);
    await enter('+201900000005');
    await api.deletePlayerAccount(account.id);
    expect(await api.playerAccounts(), isEmpty);
    api.token = token;
    await expectLater(api.me(), throwsA(isA<ApiError>().having((e) => e.status, 'status', 401)));

    final operations = {
      for (final path in (spec['paths'] as YamlMap).entries)
        for (final op in (path.value as YamlMap).values)
          if (!RegExp('^/v1/(review|guardian-requests|.*passkeys?)').hasMatch(path.key as String)) // The website's, for now.
            (op as YamlMap)['operationId'] as String,
    };
    // The two upload steps are called from the background, in uploads.dart.
    expect(seen, operations.difference({'get-upload', 'complete-video'}));
    operation('GET', Uri.parse('/v1/videos/x/upload'));
    operation('POST', Uri.parse('/v1/videos/x/complete'));
  });

  test('there are Arabic words for everything the server can send', () {
    for (final (map, type, field) in [
      (labels.positions, 'Player', 'position'),
      (labels.categories, 'Player', 'category'),
      (labels.registrations, 'Player', 'registration'),
      (labels.hands, 'Player', 'dominant_hand'),
      (labels.sources, 'Player', 'information_source'),
      (labels.days, 'Player', 'training_days'),
      (labels.playerStatuses, 'Player', 'status'),
      (labels.videoStatuses, 'Video', 'status'),
      (labels.settings, 'VideoInput', 'setting'),
      (labels.moments, 'Moment', 'kind'),
      (labels.decisions, 'Response', 'decision'),
      (labels.invitationStates, 'Invitation', 'state'),
      (labels.mandateKinds, 'Mandate', 'kind'),
      (labels.reportAbout, 'ReportInput', 'about'),
      (labels.reportReasons, 'ReportInput', 'reason'),
      (labels.blockWho, 'Block', 'who'),
      (labels.consentTitles, 'GrantRequestBody', 'kind'),
    ]) {
      expect(map.keys.toSet(), enumOf(type, field).toSet(), reason: '$type.$field');
    }
    // Kinds of notifications and errors are only in the Go code.
    String read(String skip) => Directory('../backend/internal')
        .listSync(recursive: true)
        .whereType<File>()
        .where((f) => f.path.endsWith('.go') && !RegExp('(_test.go|/db/.*$skip)\$').hasMatch(f.path))
        .map((f) => f.readAsStringSync())
        .join('\n');
    final go = read('');
    final sent = {
      for (final m in RegExp(r'"((?:player|video|report|invitation|account|approval)_[a-z_]+)"').allMatches(go)) m[1]!,
      if (File('../backend/internal/db/queries/scouting.sql').readAsStringSync().contains("'answers_due'")) 'answers_due',
    }..removeAll({'player_id', 'video_id', 'invitation_id', 'account_id', 'account_closed', 'player_account', 'player_phone', 'player_user_id', 'player_card', 'player_name', 'report_opened'}); // Not notifications.
    expect(labels.notices.keys.toSet(), sent);
    final errors = {for (final m in RegExp(r'(?:conflict|invalid|fail)\((?:[\w.]+, )?"([a-z_]+)"').allMatches(read('|/(review|passkeys).go'))) m[1]!}
      ..removeAll({'internal', 'forbidden', 'wrong_side', 'not_uploading', 'parts_missing', 'bad_date', 'bad_age_range', 'second_step_needed', 'wrong_target', 'already_closed', 'own_report',
        'link_over', 'cannot_be_guardian', 'own_case'});
    for (final code in errors) {
      expect(labels.errorText(ApiError(409, code)), isNot(labels.errorText(const ApiError(500, 'internal'))), reason: code);
    }
  });

  test('versions and phones', () {
    final pubspec = loadYaml(File('pubspec.yaml').readAsStringSync()) as YamlMap;
    expect((pubspec['version'] as String).split('+').first, appVersion);
    expect(File('android/app/src/main/res/values/strings.xml').readAsStringSync(),
        contains('<string name="app_name">${labels.appName}</string>'));
    expect(olderThan('0.9.0', '0.10.0'), isTrue);
    expect(olderThan('1.0', '1.0.0'), isFalse);
    expect(labels.phoneToWire('٠١٠ ١٢٣٤ ٥٦٧٨'), '+201012345678');
    expect(labels.phoneToWire('00201012345678'), '+201012345678');
    for (final no in ['123', '+4915112345678', '0212345678']) {
      expect(labels.phoneToWire(no), isNull);
    }
    for (final yes in ['نور', 'Anne-Marie', "O'Neal", 'عبد الله']) {
      expect(labels.isName(yes), isTrue, reason: yes);
    }
    for (final no in ['', '-', 'نور 7', 'a.com', 'http://x']) {
      expect(labels.isName(no), isFalse, reason: no);
    }
    expect(labels.ageOn(DateTime(2010, 6, 15), DateTime(2026, 6, 14)), 15);
  });
}
