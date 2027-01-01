/// A small backend that lives in memory, so the app can be shown on any phone
/// without a server. It keeps the rules that change what people see. The real
/// rules are in the Go backend; nothing here is a source of truth.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart' show IconData, Icons;

import 'api.dart';
import 'labels.dart';
import 'language.dart';
import 'uploads.dart';

/// The number of the player who signs up in the demo. Whatever is typed, this is where to find them again.
const demoPlayer = '+201900000100';

List<(String, IconData, String, String)> get demoPeople => [
  (demoPlayer, Icons.sports_basketball_outlined, t('لاعب', 'Player'),
      t('يسجّل بنفسه، وولي أمره يوافق، ويعمل كارته', 'Signs up, waits for the guardian, and makes a card')),
  ('+201900000005', Icons.person_outline, t('ولي أمر', 'Guardian'),
      t('يضيف لاعب، يرفع الفيديو، ويرد على الدعوات', 'Adds a player, uploads the video, and answers invitations')),
  ('+201900000002', Icons.search, t('مدرب', 'Coach'),
      t('يكتب احتياجه، يشوف اللاعيبة، ويدعي لتمرينة', 'Posts a need, sees the players, and invites to a tryout')),
  ('+201900000004', Icons.home_work_outlined, t('إداري النادي', 'Club officer'),
      t('يأكد الدعوة عن النادي أو يرفضها', 'Confirms the invitation for the club, or does not')),
];

/// The made-up people and places in English. A real server sends what people typed.
const demoWords = {
  'نادي المثال': 'Example Club', 'مدرب تجريبي ١': 'Demo coach 1', 'مدرب الناشئين': 'Youth coach', 'إداري تجريبي': 'Demo officer',
  'إداري السلة': 'Basketball officer', 'ولي أمر تجريبي ١': 'Demo guardian 1', 'ولي أمر تجريبي ٢': 'Demo guardian 2',
  'إسكندرية بس': 'Alexandria only', 'لحد إسكندرية': 'As far as Alexandria',
  'آدم': 'Adam', 'مازن': 'Mazen', 'ياسين': 'Yassin', 'عمر': 'Omar', 'حمزة': 'Hamza', 'زياد': 'Ziad', 'سيف': 'Seif', 'يوسف': 'Youssef',
  'مالك': 'Malek', 'فارس': 'Fares',
  'مدرسة': 'School', 'نادي صغير ٣ مواسم': 'A small club, 3 seasons', 'أكاديمية موسمين': 'An academy, two seasons', 'نادي ٥ مواسم': 'A club, 5 seasons',
  'أول سنة سلة': 'First year of basketball', 'مدرسة وأكاديمية': 'School and an academy', 'أكاديمية ٤ مواسم': 'An academy, 4 seasons',
  'نادي موسم واحد': 'A club, one season', 'مركز شباب': 'A youth centre', 'أكاديمية ٣ مواسم': 'An academy, 3 seasons',
  'طوله': 'Height', 'الريباوند': 'Rebounds', 'السرعة': 'Speed', 'تحكمه في الكورة': 'Ball control', 'رؤية الملعب': 'Court vision',
  'سرعة التسديد': 'Quicker shooting', 'التحرك من غير كورة': 'Moving off the ball', 'الدفاع': 'Defence', 'إيده الشمال': 'Left hand',
  'التسديد من برّه': 'Outside shooting', 'بيلقط الكورة كويس': 'Catches well', 'قوي تحت السلة': 'Strong under the basket',
  'التسديد من بعيد': 'Long-range shooting', 'التمرير': 'Passing', 'القوة': 'Strength', 'اللعب في ماتشات': 'Playing in games',
  'المهارات': 'Skills', 'اللياقة': 'Fitness', 'التسديد': 'Shooting',
  'الصالة المغطاة، بوابة ٢': 'Indoor hall, gate 2', 'إداري السلة عند البوابة': 'The basketball officer at the gate', 'مفيش': 'None',
};

/// [answer] in the language on the screen, all but the governorate, which the app names itself.
Object? _inLanguage(Object? answer) => switch (answer) {
      final Map<String, Object?> m => {for (final MapEntry(:key, :value) in m.entries) key: key == 'governorate' ? value : _inLanguage(value)},
      final List<Object?> l => [for (final x in l) _inLanguage(x)],
      final String s => demoWords[s] ?? s.replaceFirstMapped(RegExp(r'^رقم ([٠-٩]+) أزرق$'), (m) => 'Number ${latinDigits(m[1]!)} blue'),
      _ => answer,
    };

class DemoBackend extends http.BaseClient {
  DemoBackend({this.pause = const Duration(milliseconds: 250), this.reviewAfter = const Duration(seconds: 12)}) {
    _seed();
  }

  final Duration pause;

  /// The reviewer works on the website, so here a card is approved by itself.
  final Duration reviewAfter;

  static const _club = {'id': 'club', 'name': 'نادي المثال', 'official_phone': '+20390000000'};
  final Map<String, Json> _people = {}, _players = {}, _videos = {}, _needs = {}, _invitations = {}, _reports = {}, _blocks = {};
  final Map<String, Json> _responses = {};
  final List<Json> _notices = [];
  int _ids = 0;

  String _id(String kind) => '$kind${++_ids}';
  static String _now([Duration after = Duration.zero]) => DateTime.now().add(after).toUtc().toIso8601String();

  void _seed() {
    void person(String phone, String name, [String? kind, String title = '']) => _people[phone] = {
          'id': phone, 'name': name, 'phone': phone, 'is_reviewer': false, 'verified': kind != null,
          'mandates': [
            if (kind != null)
              {
                'id': 'm$phone', 'club_id': 'club', 'club_name': 'نادي المثال', 'kind': kind, 'title': title,
                'valid_until': _now(const Duration(days: 180)), 'active': true, //
              },
          ],
        };
    person('+201900000002', 'مدرب تجريبي ١', 'coach', 'مدرب الناشئين');
    person('+201900000004', 'إداري تجريبي', 'officer', 'إداري السلة');
    person('+201900000005', 'ولي أمر تجريبي ١');
    person('other', 'ولي أمر تجريبي ٢');

    const mine = '+201900000005';
    // The ten profiles of the trial kit. The clip described there is drawn, not filmed.
    void player(String owner, String name, String position, int age, int? height, String registration,
        String governorate, String experience, List<String> strengths, String improving, {bool video = true, String hand = 'right'}) {
      final id = _id('p');
      final birth = DateTime(DateTime.now().year - age, DateTime.now().month, 1).subtract(const Duration(days: 90));
      _players[id] = {
        'id': id, '_owner': owner, 'first_name': name, 'category': 'boys', 'position': position, 'height_cm': height,
        'birth_date': wireDate(birth), 'dominant_hand': hand, 'experience': experience, 'registration': registration,
        'governorate': governorate, 'travel': governorate == 'إسكندرية' ? 'إسكندرية بس' : 'لحد إسكندرية',
        'training_days': ['sat', 'mon', 'wed'], 'strengths': strengths, 'improving': improving, 'stats': '',
        'information_source': 'player', 'status': 'published', 'review_note': '', 'synthetic': true,
        'consents': [_consent('show_profile')], //
      };
      if (video) _addVideo(id, 'approved', 12000, jersey: 'رقم ${arabicDigits(7 + _ids % 20)} أزرق');
    }

    player('other', 'آدم', 'center', 15, 194, 'free', 'كفر الشيخ', 'مدرسة', ['طوله', 'الريباوند'], 'السرعة', video: false);
    player(mine, 'مازن', 'point_guard', 16, 174, 'registered', 'إسكندرية', 'نادي صغير ٣ مواسم', ['تحكمه في الكورة', 'رؤية الملعب'], 'سرعة التسديد');
    player(mine, 'ياسين', 'small_forward', 14, 183, 'free', 'إسكندرية', 'أكاديمية موسمين', ['التحرك من غير كورة', 'الدفاع'], 'إيده الشمال');
    player('other', 'عمر', 'shooting_guard', 17, 182, 'registered', 'إسكندرية', 'نادي ٥ مواسم', ['التسديد من برّه'], 'الدفاع');
    player('other', 'حمزة', 'center', 14, 190, 'free', 'كفر الشيخ', 'أول سنة سلة', ['بيلقط الكورة كويس'], 'السرعة', hand: 'left');
    player('other', 'زياد', 'power_forward', 16, 189, 'unsure', 'كفر الشيخ', 'مدرسة وأكاديمية', ['قوي تحت السلة'], 'التسديد من بعيد');
    player('other', 'سيف', 'point_guard', 15, 168, 'free', 'إسكندرية', 'أكاديمية ٤ مواسم', ['السرعة', 'التمرير'], 'القوة');
    player('other', 'يوسف', 'center', 17, 198, 'registered', 'كفر الشيخ', 'نادي موسم واحد', ['طوله'], 'اللعب في ماتشات');
    player('other', 'مالك', 'small_forward', 15, null, 'free', 'كفر الشيخ', 'مركز شباب', ['المهارات'], 'اللياقة');
    player('other', 'فارس', 'shooting_guard', 16, 179, 'free', 'إسكندرية', 'أكاديمية ٣ مواسم', ['التسديد'], 'الدفاع');

    final need = _id('n');
    _needs[need] = {
      'id': need, 'club_id': 'club', 'category': 'boys', 'position': 'small_forward', 'min_age': 14, 'max_age': 16,
      'min_height_cm': 175, 'note': '', 'reply_by': _now(const Duration(hours: 23, minutes: 30)), 'open': true, 'created_at': _now(), //
    };
    final yassin = _players.values.firstWhere((p) => p['first_name'] == 'ياسين')['id'] as String;
    _invite({
      'need_id': need, 'player_id': yassin,
      'starts_at': _nextThursday().toUtc().toIso8601String(), 'venue': 'الصالة المغطاة، بوابة ٢',
      'handover': 'إداري السلة عند البوابة', 'cost_note': 'مفيش', //
    });
    _clubDecides(_invitations.values.first, true, '');
    _notify('+201900000002', 'answers_due', need: need);
  }

  static DateTime _nextThursday() {
    final now = DateTime.now();
    final day = now.add(Duration(days: (DateTime.thursday - now.weekday + 6) % 7 + 1));
    return DateTime(day.year, day.month, day.day, 18);
  }

  Json _consent(String kind, {String language = 'ar'}) =>
      {'kind': kind, 'version': 1, 'language': language, 'granted_at': _now(), 'expires_at': _now(const Duration(days: 180)), 'withdrawn_at': null};

  String _addVideo(String player, String status, int ms, {String jersey = '', Object? moments, String setting = 'match', Object? recordedOn}) {
    final id = _id('v');
    _videos[id] = {
      'id': id, '_player': player, 'status': status, 'duration_ms': ms, 'setting': setting, 'recorded_on': recordedOn,
      'jersey': jersey,
      'moments': moments ??
          [
            {'kind': 'with_ball', 'at_ms': 1000},
            {'kind': 'shooting', 'at_ms': 5200},
          ], //
    };
    return id;
  }

  /// All bytes "arrived": prepare the clip, then review it.
  void videoArrived(String id) {
    _videos[id]?['status'] = 'processing';
    Timer(reviewAfter ~/ 3, () => _videos[id]?['status'] = 'in_review');
    Timer(reviewAfter, () => _videos[id]?['status'] = 'approved');
  }

  void _notify(String person, String kind, {String? player, String? invitation, String? need}) => _notices.insert(0, {
        'id': _id('t'), '_to': person, 'kind': kind, 'player_id': player, 'invitation_id': invitation, 'need_id': ?need, 'read': false,
        'created_at': _now(), //
      });

  // --- HTTP

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    await Future<void>.delayed(pause);
    final text = request is http.Request ? request.body : '';
    var status = 200;
    Object? answer;
    try {
      answer = _route(request.method, request.url.path.replaceFirst('/v1', ''), text.isEmpty ? {} : jsonDecode(text) as Json,
          request.headers['Authorization']?.replaceFirst('Bearer ', ''));
    } on ApiError catch (e) {
      status = e.status;
      answer = {'code': e.code};
    }
    return http.StreamedResponse(Stream.value(utf8.encode(jsonEncode(language.english ? _inLanguage(answer) : answer))), status);
  }

  static Json _public(Json j) => {
        for (final MapEntry(:key, :value) in j.entries)
          if (!key.startsWith('_')) key: value,
      };

  static const _notFound = ApiError(404, 'not_found');

  Object? _route(String method, String path, Json body, String? me) {
    final p = path.split('/').skip(1).toList();
    switch ((method, p)) {
      case ('GET', ['meta']):
        return {'min_app_version': '0.1.0', 'max_clips': 3, 'max_player_seconds': 120, 'max_upload_bytes': 200 << 20, 'min_signup_age': 13};
      case ('POST', ['auth', 'code']):
        return {'request_id': '00000000-0000-4000-8000-000000000000', 'expires_in_seconds': 300, 'dev_code': '123456'};
      case ('POST', ['signup', 'code']):
        return {'request_id': '00000000-0000-4000-8000-000000000000', 'expires_in_seconds': 900, 'dev_code': '123456'};
      case ('POST', ['signup']):
        if (body['code'] != '123456') throw const ApiError(401, 'wrong_code');
        if (_people.containsKey(body['phone']) || _people.containsKey(demoPlayer)) throw const ApiError(409, 'phone_taken');
        final who = _people[demoPlayer] = {
          'id': demoPlayer, 'name': body['first_name'], 'phone': body['phone'], 'is_reviewer': false, 'verified': false, 'mandates': <Json>[],
          'player_account': 'waiting', //
        };
        _signUp = {'birth_date': body['birth_date'], 'phone': body['guardian_phone'], 'asked': DateTime.now(), 'can_correct': true};
        return {'token': demoPlayer, 'me': who};
      case ('POST', ['auth', 'login']):
        final who = _people[body['phone']];
        if (who == null) throw const ApiError(401, 'wrong_code');
        return {'token': who['phone'], 'me': who};
    }
    final person = _people[me];
    if (me == null || person == null) throw const ApiError(401, 'signed_out');
    Json owned(String id) {
      final player = _players[id];
      return player != null && (player['_owner'] == me || player['_player'] == me) ? player : throw _notFound;
    }

    final state = person['player_account'];
    if (state != null && state != 'open' && !const {'auth', 'me', 'signup', 'reports'}.contains(p.first)) {
      throw ApiError(403, state == 'closed' ? 'account_closed' : 'guardian_approval_needed');
    }
    final guardianOnly = p.first == 'blocks' && method != 'GET' || p.contains('consents') || p.contains('guardian-decision') || p.contains('cancel');
    if (state != null && guardianOnly) throw const ApiError(403, 'guardian_only');
    final signUp = _signUp;

    switch ((method, p)) {
      case ('POST', ['auth', 'logout']):
        return null;
      case ('GET', ['me']):
        return person;
      case ('PUT', ['me', 'language']):
        return null;
      case ('GET', ['signup']):
        if (state == null || signUp == null) throw _notFound;
        return _showSignUp(signUp, state as String);
      case ('PUT', ['signup', 'guardian-phone']):
        if (signUp!['phone'] == body['guardian_phone']) throw const ApiError(422, 'same_guardian_phone');
        if (signUp['can_correct'] == false) throw const ApiError(409, 'already_corrected');
        signUp.addAll({'phone': body['guardian_phone'], 'can_correct': false, 'asked': DateTime.now()});
        return _showSignUp(signUp, 'waiting');
      case ('POST', ['signup', 'resend']):
        throw const ApiError(429, 'too_soon');
      case ('GET', ['player-accounts']):
        return [if (_account != null && me == _demoGuardian) _account];
      case ('POST', ['player-accounts', _, 'agree']):
        _agreedUntil = DateTime.now().add(const Duration(days: 365));
        return null;
      case ('PUT', ['player-accounts', _, 'birth-date']):
        signUp!['birth_date'] = body['birth_date'];
        return null;
      case ('DELETE', ['player-accounts', _]):
        _erasePlayerAccount();
        return null;
      case ('DELETE', ['me']) when state != null:
        if (state == 'open') _notify(_demoGuardian, 'player_account_erased');
        _erasePlayerAccount();
        return null;
      case ('DELETE', ['me']):
        if (me == _demoGuardian) _erasePlayerAccount();
        _players.values.where((x) => x['_owner'] == me).toList().forEach(_erase);
        return null;
      case ('GET', ['notifications']):
        return [for (final n in _notices) if (n['_to'] == me) _public(n)];
      case ('POST', ['notifications', 'read']):
        for (final n in _notices) {
          if (n['_to'] == me) n['read'] = true;
        }
        return null;
      case ('GET', ['consent-texts']):
        return _texts;

      case ('GET', ['players']):
        return [for (final x in _players.values) if (x['_owner'] == me || x['_player'] == me) _showPlayer(x)];
      case ('POST', ['players']):
        if (state != null && body['birth_date'] != signUp!['birth_date']) throw const ApiError(403, 'guardian_only');
        final id = _id('p');
        if (state != null) _notify(_demoGuardian, 'player_card_added', player: id);
        _players[id] = {...body, 'id': id, '_owner': state == null ? me : _demoGuardian, if (state != null) '_player': me, 'status': 'draft', 'review_note': '', 'synthetic': true, 'consents': <Json>[]};
        return _showPlayer(_players[id]!);
      case ('GET', ['players', final id]):
        return _showPlayer(owned(id));
      case ('PUT', ['players', final id]):
        final x = owned(id);
        if (state != null && body['birth_date'] != x['birth_date']) throw const ApiError(403, 'guardian_only');
        if (state != null && x['status'] == 'published') _notify(_demoGuardian, 'player_changed_card', player: id);
        if (x['status'] == 'published') _review(x);
        return _showPlayer(x..addAll(body));
      case ('DELETE', ['players', final id]):
        owned(id)['_player'] == null ? _erase(owned(id)) : _erasePlayerAccount();
        return null;
      case ('POST', ['players', final id, 'submit']):
        final x = owned(id);
        if (!_agreed(x, 'show_profile')) throw const ApiError(409, 'consent_needed');
        _review(x);
        return null;
      case ('POST', ['players', final id, 'consents']):
        final consents = owned(id)['consents'] as List;
        consents
          ..removeWhere((c) => (c as Json)['kind'] == body['kind'])
          ..add(_consent(body['kind'] as String, language: body['language'] as String? ?? 'ar'));
        return consents.last;
      case ('DELETE', ['players', final id, 'consents', final kind]):
        _withdraw(owned(id), kind);
        return null;

      case ('POST', ['players', final id, 'videos']):
        final x = owned(id);
        if (x['_player'] == null && !_agreed(x, 'show_profile')) throw const ApiError(409, 'consent_needed');
        final video = _addVideo(id, 'uploading', body['duration_ms'] as int,
            jersey: body['jersey'] as String? ?? '', moments: body['moments'] ?? const [],
            setting: body['setting'] as String, recordedOn: body['recorded_on']);
        return {'video_id': video, 'part_size': 5 << 20, 'expires_at': _now(), 'missing': <Json>[]};
      case ('DELETE', ['videos', final id]):
        owned(_videos[id]?['_player'] as String? ?? '');
        _videos.remove(id);
        return null;
      case ('GET', ['videos', _, 'link']):
        return {'url': 'asset:assets/demo_clip.mp4', 'expires_at': _now()};

      case ('GET', ['needs']):
        return _needs.values.toList().reversed.toList();
      case ('POST', ['needs']):
        final id = _id('n');
        return _needs[id] = {
          ...body, 'id': id, 'open': true, 'created_at': _now(), 'reply_by': _now(const Duration(hours: 72)), //
        };
      case ('POST', ['needs', final id, 'close']):
        (_needs[id] ?? (throw _notFound))['open'] = false;
        return null;
      case ('GET', ['needs', final id, 'players']):
        final need = _needs[id] ?? (throw _notFound);
        return [for (final x in _players.values) if (_fits(need, x) && !_blocked(x)) _showCandidate(need, x)];
      case ('PUT', ['needs', final need, 'players', final player, 'response']):
        return _responses['$need/$player'] = {...body, 'updated_at': _now()};

      case ('GET', ['invitations']):
        return [for (final i in _invitations.values.toList().reversed) if (_side(i, me) != null) _showInvitation(i, me)];
      case ('POST', ['invitations']):
        final taken = _invitations.values
            .any((i) => i['_need'] == body['need_id'] && i['_player'] == body['player_id'] && _live(i));
        if (taken) throw const ApiError(409, 'already_invited');
        return _showInvitation(_invite(body), me);
      case ('GET', ['invitations', final id]):
        return _showInvitation(_invitations[id] ?? (throw _notFound), me);
      case (_, ['invitations', final id, final step]):
        final i = _invitations[id] ?? (throw _notFound);
        if (body['revision'] != null && body['revision'] != i['revision']) throw const ApiError(409, 'invitation_changed');
        switch (step) {
          case 'details':
            i.addAll({'details': body, 'revision': (i['revision'] as int) + 1, 'state': 'awaiting_club', '_by': null, '_share': false});
            _tell(i, 'invitation_changed', me);
          case 'club-decision':
            _clubDecides(i, body['approve'] as bool, body['reason'] as String? ?? '');
          case 'guardian-decision':
            final yes = body['accept'] as bool;
            i.addAll({'state': yes ? 'accepted' : 'guardian_declined', '_share': body['share_phone'] == true, 'end_reason': body['reason'] ?? ''});
            _tell(i, yes ? 'invitation_accepted' : 'invitation_guardian_declined', me);
          case 'cancel':
            i.addAll({'state': 'cancelled', 'end_reason': body['reason'] ?? '', '_ended': _side(i, me)});
            _tell(i, 'invitation_cancelled', me);
        }
        return _showInvitation(i, me);

      case ('GET', ['reports']):
        return [for (final r in _reports.values.toList().reversed) if (r['_by'] == me) _public(r)];
      case ('POST', ['reports']):
        if (body['about'] == 'general' && (body['note'] as String? ?? '').trim().isEmpty) throw const ApiError(422, 'note_needed');
        final i = _invitations[body['invitation_id']];
        final id = _id('r');
        final report = _reports[id] = {
          'id': id, '_by': me, 'about': body['about'], 'reason': body['reason'], 'note': body['note'] ?? '',
          'status': 'open', 'created_at': _now(), //
        };
        if (body['block'] != null) _block(i!, me, body['block'] as String);
        Timer(reviewAfter, () {
          report['status'] = 'closed';
          _notify(me, 'report_closed');
        });
        return _public(report);
      case ('GET', ['blocks']):
        return [for (final b in _blocks.values) if (b['_by'] == me) _public(b)];
      case ('POST', ['blocks']):
        return _public(_block(_invitations[body['invitation_id']] ?? (throw _notFound), me, body['who'] as String));
      case ('DELETE', ['blocks', final id]):
        _blocks.remove(id);
        return null;
    }
    throw _notFound;
  }

  // --- The player who signs up

  static const _demoGuardian = '+201900000005';
  Json? _signUp;
  DateTime _agreedUntil = DateTime.now().add(const Duration(days: 365));

  /// The guardian answers on the website, so here somebody presses for them.
  void guardianAnswers(bool yes) {
    if (!yes) return _erasePlayerAccount();
    _people[demoPlayer]?['player_account'] = 'open';
    _notify(demoPlayer, 'account_opened');
  }

  static const _texts = [
    {
      'kind': 'show_profile', 'version': 1, 'valid_days': 180,
      'body': 'مسودة للتجربة: موافق إن بطاقة اللاعب والفيديو يظهروا للمدربين الموثقين اللي احتياجهم مناسب له. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والفيديو يتمسح.',
      'body_en': 'Draft for the trial: I agree that the player card and video are shown to verified coaches whose need fits the player. I can withdraw this consent at any time. The card then disappears and the video is deleted.',
    },
    {
      'kind': 'ask_previous_club', 'version': 1, 'valid_days': 180,
      'body': 'مسودة للتجربة: موافق إن المدرب يسأل عن اللاعب في ناديه السابق.',
      'body_en': 'Draft for the trial: I agree that the coach may ask about the player at their previous club.',
    },
    {
      'kind': 'open_account', 'version': 1, 'valid_days': 365,
      'body': 'مسودة للتجربة: أنا ولي أمر اللاعب، وموافق إنه يفتح حساب ويجهّز بطاقته وفيديوهاته. مفيش مدرب هيشوف حاجة غير لما أوافق موافقة تانية. أقدر أسحب الموافقة في أي وقت، ووقتها الحساب يتقفل والبطاقة والفيديوهات يتمسحوا.',
      'body_en': "Draft for the trial: I am the player's guardian, and I agree that they open an account and prepare their card and videos. No coach sees anything until I agree a second time. I can withdraw this agreement at any time; the account is then closed, and the card and videos are erased.",
    },
  ];

  void _erasePlayerAccount() {
    _players.values.where((x) => x['_player'] == demoPlayer).toList().forEach(_erase);
    _people.remove(demoPlayer);
    _signUp = null;
  }

  Json _showSignUp(Json s, String state) {
    if (state != 'waiting') return {'state': state, 'can_correct': false, if (_account case {'birth_date': final String birth}) 'birth_date': birth};
    final phone = s['phone'] as String, asked = s['asked'] as DateTime;
    String after(Duration d) => asked.add(d).toUtc().toIso8601String();
    return {
      'state': state, 'can_correct': s['can_correct'], 'share_link': 'https://demo.invalid/approve#${'x' * 43}',
      'guardian_phone': phone.replaceRange(3, phone.length - 3, '*' * (phone.length - 6)),
      'expires_at': after(const Duration(days: 7)), 'message_sent_at': after(Duration.zero), 'next_message_at': after(const Duration(days: 1)), //
    };
  }

  Json? get _account {
    final who = _people[demoPlayer], state = who?['player_account'];
    if (who == null || state == 'waiting') return null;
    final card = _players.values.where((x) => x['_player'] == demoPlayer).firstOrNull;
    return {
      'id': 'account', 'first_name': who['name'], 'birth_date': card == null ? _signUp!['birth_date'] : null, 'state': state, 'relation': 'father',
      'agreed_until': _agreedUntil.toUtc().toIso8601String(), 'player_id': card?['id'],
      'agreed': _texts.last, 'agreed_in': t('ar', 'en'), //
    };
  }

  // --- Rules

  /// There is one club with one coach here, so both kinds shut out the same person.
  bool _blocked(Json player) => _blocks.values.any((b) => b['_by'] == player['_owner']);

  Json _block(Json invitation, String me, String who) {
    if (_side(invitation, me) != 'guardian') throw const ApiError(403, 'wrong_side');
    final id = _blocks.values.where((b) => b['_by'] == me && b['who'] == who).firstOrNull?['id'] as String? ?? _id('b');
    _blocks[id] = {
      'id': id, '_by': me, 'who': who, 'name': who == 'club' ? _club['name'] : 'مدرب تجريبي ١', 'created_at': _now(), //
    };
    for (final i in _invitations.values.where((i) => _live(i) && _players[i['_player']]?['_owner'] == me)) {
      i.addAll({'state': 'cancelled', 'end_reason': 'no_longer_allowed'});
      _tell(i, 'invitation_cancelled', null);
    }
    return _blocks[id]!;
  }

  static bool _agreed(Json player, String kind) => (player['consents'] as List).any((c) => (c as Json)['kind'] == kind);

  void _review(Json player) {
    player['status'] = 'in_review';
    Timer(reviewAfter, () {
      if (player['status'] == 'in_review') player['status'] = 'published';
    });
  }

  void _withdraw(Json player, String kind) {
    (player['consents'] as List).removeWhere((c) => (c as Json)['kind'] == kind);
    if (kind != 'show_profile') return;
    player['status'] = 'draft';
    _videos.removeWhere((_, v) => v['_player'] == player['id']);
    for (final i in _invitations.values.where((i) => i['_player'] == player['id'] && _live(i))) {
      i.addAll({'state': 'cancelled', 'end_reason': 'no_longer_allowed'});
      _tell(i, 'invitation_cancelled', null);
    }
  }

  void _erase(Json player) {
    _withdraw(player, 'show_profile');
    _players.remove(player['id']);
    _invitations.removeWhere((_, i) => i['_player'] == player['id']);
  }

  static int _age(Json player) => ageOn(DateTime.parse(player['birth_date'] as String), DateTime.now());

  bool _fits(Json need, Json player) {
    final least = need['min_height_cm'] as int?, tall = player['height_cm'] as int?;
    return need['open'] == true &&
        player['status'] == 'published' &&
        player['category'] == need['category'] &&
        (player['position'] == need['position'] || player['second_position'] == need['position']) &&
        _age(player) >= (need['min_age'] as int) &&
        _age(player) <= (need['max_age'] as int) &&
        (least == null || tall == null || tall >= least);
  }

  static bool _live(Json i) => const {'awaiting_club', 'awaiting_guardian', 'accepted'}.contains(i['state']);

  Json _invite(Json body) {
    final need = body.remove('need_id'), player = body.remove('player_id'), id = _id('i');
    _responses['$need/$player'] = {'note': '', ...?_responses['$need/$player'], 'decision': 'trial', 'updated_at': _now()};
    final i = _invitations[id] = {
      'id': id, '_need': need, '_player': player, 'state': 'awaiting_club', 'revision': 1, 'details': body, 'end_reason': '', //
    };
    _notify('+201900000004', 'invitation_to_confirm', player: player as String, invitation: id);
    return i;
  }

  void _clubDecides(Json i, bool approve, String reason) {
    i.addAll({
      'state': approve ? 'awaiting_guardian' : 'club_declined',
      '_by': approve ? {'name': 'إداري تجريبي', 'title': 'إداري السلة'} : null,
      'end_reason': reason,
      if (approve) '_shown': true,
    });
    _tell(i, approve ? 'invitation_confirmed_by_club' : 'invitation_club_declined', '+201900000004');
  }

  void _tell(Json i, String kind, String? except) {
    final guardian = _players[i['_player']]?['_owner'] as String?;
    final family = {?guardian, ?_players[i['_player']]?['_player'] as String?};
    for (final person in {'+201900000002', '+201900000004', if (i['_shown'] == true) ...family}) {
      if (person != except) _notify(person, kind, player: i['_player'] as String, invitation: i['id'] as String);
    }
  }

  String? _side(Json i, String me) => switch (me) {
        '+201900000002' => 'coach',
        '+201900000004' => 'officer',
        _ when i['_shown'] != true => null,
        _ when _players[i['_player']]?['_owner'] == me => 'guardian',
        _ => _players[i['_player']]?['_player'] == me ? 'player' : null,
      };

  // --- What each side sees

  List<Json> _videosOf(Json player, {bool approved = false}) => [
        for (final v in _videos.values)
          if (v['_player'] == player['id'] && (!approved || v['status'] == 'approved')) _public(v),
      ];

  Json _showPlayer(Json x) => {..._public(x), 'revision': 1, 'own_account': x['_player'] != null, 'videos': _videosOf(x)};

  Json _showCandidate(Json need, Json x) => {
        ..._public(x)..removeWhere((k, _) => const {'birth_date', 'consents', 'status', 'review_note'}.contains(k)),
        'age': _age(x),
        'may_ask_previous_club': _agreed(x, 'ask_previous_club'),
        'videos': _videosOf(x, approved: true),
        'response': _responses['${need['id']}/${x['id']}'],
      };

  Json _showInvitation(Json i, String me) {
    final side = _side(i, me) ?? (throw _notFound);
    final player = _players[i['_player']]!;
    final guardian = side == 'guardian' || side == 'player', gone = i['end_reason'] == 'no_longer_allowed';
    final ended = const {'cancelled': 'coach', 'guardian_declined': 'guardian', 'club_declined': 'officer'}[i['state']];
    return {
      ..._public(i),
      'as': side,
      'details': guardian && i['_by'] == null ? null : i['details'],
      if (guardian && !gone && (ended != 'guardian' || side == 'player')) 'end_reason': '',
      'ended_by': ?(gone ? 'system' : i['_ended'] ?? ended),
      'over': DateTime.parse((i['details'] as Json)['starts_at'] as String).isBefore(DateTime.now()),
      'club': side == 'player' ? {..._club, 'official_phone': ''} : _club,
      'coach_name': 'مدرب تجريبي ١',
      'confirmed_by': i['_by'],
      'player': gone && !guardian ? null : {
        for (final k in ['id', 'category', 'first_name', 'position', 'height_cm', 'registration', 'governorate']) k: player[k],
        'age': _age(player), //
      },
      'guardian_phone': side == 'officer' && i['state'] == 'accepted' && i['_share'] == true ? player['_owner'] : null,
      'needs_release_check': player['registration'] != 'free',
      'updated_at': _now(),
    };
  }
}

/// Moves a progress bar without sending anything.
class DemoUploads extends Uploads {
  DemoUploads(this.backend, {this.tick = const Duration(milliseconds: 150)});
  final DemoBackend backend;
  final Duration tick;

  @override
  Future<void> start(String video, File file) async {
    set(video, const UploadState(0));
    Timer.periodic(tick, (timer) {
      final now = of(video);
      if (now == null) return timer.cancel();
      if (now.progress < .98) return set(video, UploadState(now.progress + .02));
      timer.cancel();
      backend.videoArrived(video);
      finish(video);
    });
  }

  @override
  Future<void> resume() async {}
  @override
  Future<void> cancel(String video) async => set(video, null);
  @override
  Future<void> cancelAll() async {
    for (final video in [...ids]) {
      set(video, null);
    }
  }
}
