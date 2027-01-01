/// The backend's API, as this app uses it.
///
/// Written by hand on purpose: a generated client refuses fields and values it
/// doesn't know, so every phone with an old version would break on the day the
/// backend adds one. test/contract_test.dart compares this file with
/// backend/openapi.yaml, so the two can't drift apart unnoticed.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:http/http.dart' as http_;

import 'language.dart';

typedef Json = Map<String, dynamic>;

/// An answer from the server that isn't a success. [code] is stable.
class ApiError implements Exception {
  const ApiError(this.status, this.code);
  final int status;
  final String code;

  @override
  String toString() => 'ApiError($status, $code)';
}

/// The server could not be reached.
class Offline implements Exception {
  const Offline();
}

class Api {
  Api(this.http, this.base);

  final http_.Client http;
  final Uri base;

  String? token;

  /// Called when the server no longer accepts [token].
  void Function()? onSignedOut;

  /// Called when a player's account turns out not to be open: the guardian or a reviewer changed it.
  void Function()? onAccountChanged;

  static const _timeout = Duration(seconds: 20);

  /// Requests that made something, but whose answer got lost. Sending the same
  /// again with the same key gives what the first one made, not a second card.
  final Map<String, String> _lost = {};

  Future<dynamic> _create(String path, Json body) async {
    final what = '$path ${jsonEncode(body)}', key = _lost[what] ??= newId();
    try {
      final made = await _send('POST', path, body, {'Idempotency-Key': key});
      _lost.remove(what);
      return made;
    } on ApiError catch (e) {
      if (e.status < 500) _lost.remove(what);
      rethrow;
    }
  }

  Future<dynamic> _send(String method, String path, [Object? body, Map<String, String> headers = const {}]) async {
    final request = http_.Request(method, base.resolve('/v1$path'));
    request.headers.addAll({'Accept': 'application/json', ...headers});
    final sentToken = token;
    if (sentToken != null) request.headers['Authorization'] = 'Bearer $sentToken';
    if (body != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http_.Response response;
    try {
      response = await http_.Response.fromStream(await http.send(request).timeout(_timeout)).timeout(_timeout);
    } on IOException {
      throw const Offline(); // Also a refused certificate: a wrong clock, or a network that listens in.
    } on TimeoutException {
      throw const Offline();
    } on http_.ClientException {
      throw const Offline();
    }
    final text = utf8.decode(response.bodyBytes, allowMalformed: true);
    if (response.statusCode >= 200 && response.statusCode < 300) {
      try {
        return text.isEmpty ? null : jsonDecode(text);
      } on FormatException {
        throw const Offline(); // The sign-in page of a Wi-Fi network, not our server.
      }
    }
    var code = 'internal';
    try {
      code = (jsonDecode(text) as Json)['code'] as String? ?? code;
    } catch (_) {
      // Not our server's answer: a proxy or a captive portal.
    }
    if (response.statusCode == 401 && sentToken != null && sentToken == token) onSignedOut?.call();
    if (const {'guardian_approval_needed', 'account_closed'}.contains(code) && sentToken == token) onAccountChanged?.call();
    throw ApiError(response.statusCode, code);
  }

  Future<List<T>> _list<T>(String path, T Function(Json) read) async =>
      [for (final item in await _send('GET', path) as List? ?? const []) read(item as Json)];

  // Account
  Future<Meta> meta() async => Meta.read(await _send('GET', '/meta') as Json);

  /// Returns the code itself in development, and null otherwise.
  Future<String?> requestCode(String phone) => _code('/auth/code', {'phone': phone});

  Future<String?> _code(String path, Json body) async {
    final j = await _send('POST', path, body) as Json;
    _codeRequest = j['request_id'] as String?;
    return j['dev_code'] as String?;
  }

  /// Goes back with the code, so a code that a stranger asks for can't get in the way.
  String? _codeRequest;

  Future<(String, Me)> login(String phone, String code) async {
    final j = await _send('POST', '/auth/login', {'phone': phone, 'code': code, 'client': 'app', 'request_id': ?_codeRequest}) as Json;
    return (j['token'] as String, Me.read(j['me'] as Json));
  }

  // A player signs up, and the guardian approves on the website.
  Future<String?> requestSignUpCode(String phone) => _code('/signup/code', {'phone': phone, 'language': language.value});

  /// Nothing about the player is sent before the code is there to go with it.
  Future<(String, Me)> signUp(NewAccount a, String code) async {
    final j = await _send('POST', '/signup', {
      'phone': a.phone, 'code': code, 'request_id': _codeRequest, 'first_name': a.firstName, 'birth_date': a.birthDate,
      'guardian_phone': a.guardianPhone, 'language': language.value, 'client': 'app', //
    }) as Json;
    return (j['token'] as String, Me.read(j['me'] as Json));
  }

  Future<SignUp> mySignUp() async => SignUp.read(await _send('GET', '/signup') as Json);
  Future<SignUp> correctGuardianPhone(String phone) async =>
      SignUp.read(await _send('PUT', '/signup/guardian-phone', {'guardian_phone': phone}) as Json);
  Future<SignUp> askGuardianAgain() async => SignUp.read(await _send('POST', '/signup/resend') as Json);

  Future<void> logout({bool everywhere = false}) => _send('POST', '/auth/logout', {'everywhere': everywhere});
  Future<Me> me() async => Me.read(await _send('GET', '/me') as Json);
  Future<void> setLanguage(String language) => _send('PUT', '/me/language', {'language': language});
  Future<void> deleteMe() => _send('DELETE', '/me');
  Future<List<Notice>> notifications() => _list('/notifications', Notice.read);
  Future<void> readNotifications() => _send('POST', '/notifications/read');

  // Guardian
  Future<List<Player>> players() => _list('/players', Player.read);
  Future<Player> player(String id) async => Player.read(await _send('GET', '/players/$id') as Json);
  Future<Player> createPlayer(Json card) async => Player.read(await _create('/players', card) as Json);
  Future<Player> changePlayer(String id, Json card) async =>
      Player.read(await _send('PUT', '/players/$id', card) as Json);
  Future<void> deletePlayer(String id) => _send('DELETE', '/players/$id');
  Future<void> submitPlayer(String id) => _send('POST', '/players/$id/submit');
  Future<List<ConsentText>> consentTexts() => _list('/consent-texts', ConsentText.read);
  Future<void> grantConsent(String player, ConsentText text, {required String language}) =>
      _send('POST', '/players/$player/consents', {'kind': text.kind, 'version': text.version, 'language': language});
  Future<void> withdrawConsent(String player, String kind) => _send('DELETE', '/players/$player/consents/$kind');

  // Accounts of players who signed up themselves, for the guardian who approved them.
  Future<List<PlayerAccount>> playerAccounts() => _list('/player-accounts', PlayerAccount.read);
  Future<void> agreeAgain(String account, ConsentText text, {required String language}) =>
      _send('POST', '/player-accounts/$account/agree', {'version': text.version, 'language': language});
  Future<void> setBirthDate(String account, String date) => _send('PUT', '/player-accounts/$account/birth-date', {'birth_date': date});
  Future<void> deletePlayerAccount(String account) => _send('DELETE', '/player-accounts/$account');

  // Video. The upload itself is in uploads.dart.
  Future<String> startVideo(String player, Json video) async =>
      (await _create('/players/$player/videos', video) as Json)['video_id'] as String;
  Future<void> deleteVideo(String id) => _send('DELETE', '/videos/$id');
  Future<Uri> watchLink(String id, {bool sharper = false}) async =>
      Uri.parse((await _send('GET', '/videos/$id/link?quality=${sharper ? 720 : 480}') as Json)['url'] as String);

  // Coach
  Future<List<Need>> needs() => _list('/needs', Need.read);
  Future<Need> createNeed(Json need) async => Need.read(await _create('/needs', need) as Json);
  Future<void> closeNeed(String id) => _send('POST', '/needs/$id/close');
  Future<List<Candidate>> candidates(String need) => _list('/needs/$need/players', Candidate.read);
  Future<void> respond(String need, String player, String decision, String note) =>
      _send('PUT', '/needs/$need/players/$player/response', {'decision': decision, 'note': note});

  // Invitations
  Future<List<Invitation>> invitations() => _list('/invitations', Invitation.read);
  Future<Invitation> invitation(String id) => _invitation('GET', '/$id');
  Future<Invitation> invite(String need, String player, Json details) async =>
      Invitation.read(await _create('/invitations', {'need_id': need, 'player_id': player, ...details}) as Json);
  Future<Invitation> changeInvitation(String id, Json details) => _invitation('PUT', '/$id/details', details);
  Future<Invitation> clubDecision(Invitation i, {required bool approve, String reason = ''}) =>
      _invitation('POST', '/${i.id}/club-decision', {'revision': i.revision, 'approve': approve, 'reason': reason});
  Future<Invitation> guardianDecision(Invitation i, {required bool accept, bool sharePhone = false, String reason = ''}) =>
      _invitation('POST', '/${i.id}/guardian-decision',
          {'revision': i.revision, 'accept': accept, 'share_phone': sharePhone, 'reason': reason});
  Future<Invitation> cancelInvitation(String id, String reason) =>
      _invitation('POST', '/$id/cancel', {'reason': reason});

  // Reports and blocks
  Future<void> report(Json report) => _create('/reports', report);
  Future<List<MyReport>> reports() => _list('/reports', MyReport.read);

  /// [who] is `coach` or `club`. A side of an invitation, because nobody has the other's id.
  Future<void> block(String invitation, String who) => _send('POST', '/blocks', {'invitation_id': invitation, 'who': who});
  Future<List<Block>> blocks() => _list('/blocks', Block.read);
  Future<void> unblock(String id) => _send('DELETE', '/blocks/$id');

  Future<Invitation> _invitation(String method, String path, [Json? body]) async =>
      Invitation.read(await _send(method, '/invitations$path', body) as Json);
}

/// A random UUID.
String newId() {
  final random = Random.secure(), b = [for (var i = 0; i < 16; i++) random.nextInt(256)];
  b[6] = b[6] & 0x0f | 0x40;
  b[8] = b[8] & 0x3f | 0x80;
  final hex = [for (final x in b) x.toRadixString(16).padLeft(2, '0')].join();
  return [hex.substring(0, 8), hex.substring(8, 12), hex.substring(12, 16), hex.substring(16, 20), hex.substring(20)].join('-');
}

DateTime _time(Object? v) => DateTime.parse(v as String).toLocal();
DateTime? _maybe(Object? v) => v == null ? null : _time(v);
List<T> _each<T>(Object? list, T Function(Json) read) => [for (final i in list as List? ?? const []) read(i as Json)];

class Meta {
  Meta.read(Json j)
      : minAppVersion = j['min_app_version'] as String,
        maxClips = j['max_clips'] as int,
        maxSeconds = j['max_player_seconds'] as int,
        maxUploadBytes = j['max_upload_bytes'] as int,
        minSignUpAge = j['min_signup_age'] as int;
  final String minAppVersion;
  final int maxClips, maxSeconds, maxUploadBytes;

  /// Younger players are added by their guardian.
  final int minSignUpAge;
}

typedef NewAccount = ({String phone, String firstName, String birthDate, String guardianPhone});

/// Where a player's own account stands. The rest is mostly there only while waiting.
class SignUp {
  SignUp.read(Json j)
      : state = j['state'] as String,
        guardianPhone = j['guardian_phone'] as String? ?? '',
        shareLink = j['share_link'] as String?,
        birthDate = j['birth_date'] == null ? null : DateTime.parse(j['birth_date'] as String),
        expiresAt = _maybe(j['expires_at']),
        messageSentAt = _maybe(j['message_sent_at']),
        nextMessageAt = _maybe(j['next_message_at']),
        messageOnItsWay = j['message_on_its_way'] as bool? ?? false,
        canCorrect = j['can_correct'] as bool;
  final String state, guardianPhone;
  final String? shareLink;

  /// What the guardian agreed to, while the account is open and has no card yet.
  final DateTime? birthDate;
  final DateTime? expiresAt, messageSentAt, nextMessageAt;
  final bool messageOnItsWay, canCorrect;
}

class PlayerAccount {
  PlayerAccount.read(Json j)
      : id = j['id'] as String,
        firstName = j['first_name'] as String,
        birthDate = j['birth_date'] == null ? null : DateTime.parse(j['birth_date'] as String),
        state = j['state'] as String,
        agreedUntil = _time(j['agreed_until']),
        agreed = (j['agreed'] as Json)[j['agreed_in'] == 'en' ? 'body_en' : 'body'] as String,
        playerId = j['player_id'] as String?;
  final String id, firstName, state;
  final String agreed; // The words the guardian said yes to, as they read them.
  final DateTime? birthDate; // On the card, once there is one.
  final DateTime agreedUntil;
  final String? playerId;
}

class Me {
  Me.read(Json j)
      : id = j['id'] as String,
        name = j['name'] as String,
        phone = j['phone'] as String,
        language = j['language'] as String?,
        isReviewer = j['is_reviewer'] as bool,
        verified = j['verified'] as bool,
        playerAccount = j['player_account'] as String?,
        mandates = _each(j['mandates'], Mandate.read);
  final String id, name, phone;
  final String? language; // Null until the person has chosen.
  final bool isReviewer, verified;
  final List<Mandate> mandates;

  /// Only for a player who signed up: waiting, held, open or closed. Null for everyone else.
  final String? playerAccount;
  bool get isPlayer => playerAccount != null;

  List<Mandate> get coaching => [for (final m in mandates) if (m.kind == 'coach') m];
}

class Mandate {
  Mandate.read(Json j)
      : clubId = j['club_id'] as String,
        clubName = j['club_name'] as String,
        kind = j['kind'] as String,
        title = j['title'] as String,
        validUntil = _time(j['valid_until']),
        active = j['active'] as bool;
  final String clubId, clubName, kind, title;
  final DateTime validUntil;
  final bool active;
}

class Notice {
  Notice.read(Json j)
      : id = j['id'] as String,
        kind = j['kind'] as String,
        playerId = j['player_id'] as String?,
        invitationId = j['invitation_id'] as String?,
        needId = j['need_id'] as String?,
        read_ = j['read'] as bool,
        createdAt = _time(j['created_at']);
  final String id, kind;
  final String? playerId, invitationId, needId;
  final bool read_;
  final DateTime createdAt;
}

class MyReport {
  MyReport.read(Json j)
      : about = j['about'] as String,
        reason = j['reason'] as String,
        open = j['status'] == 'open',
        createdAt = _time(j['created_at']);
  final String about, reason;
  final bool open;
  final DateTime createdAt;
}

class Block {
  Block.read(Json j)
      : id = j['id'] as String,
        who = j['who'] as String,
        name = j['name'] as String;
  final String id, who, name;
}

/// What a coach and a guardian both see of a player.
class PlayerCard {
  PlayerCard.read(this.raw)
      : id = raw['id'] as String,
        firstName = raw['first_name'] as String,
        category = raw['category'] as String,
        position = raw['position'] as String,
        secondPosition = raw['second_position'] as String?,
        heightCm = raw['height_cm'] as int?,
        heightMeasuredOn = raw['height_measured_on'] as String?,
        dominantHand = raw['dominant_hand'] as String?,
        experience = raw['experience'] as String,
        registration = raw['registration'] as String,
        governorate = raw['governorate'] as String,
        travel = raw['travel'] as String? ?? '',
        trainingDays = [...(raw['training_days'] as List? ?? const []).cast<String>()],
        strengths = [...(raw['strengths'] as List? ?? const []).cast<String>()],
        improving = raw['improving'] as String? ?? '',
        stats = raw['stats'] as String? ?? '',
        source = raw['information_source'] as String,
        synthetic = raw['synthetic'] as bool,
        videos = _each(raw['videos'], Video.read);
  final Json raw;
  final String id, firstName, category, position, experience, registration, governorate;
  final String travel, improving, stats, source;
  final String? secondPosition, heightMeasuredOn, dominantHand;
  final int? heightCm;
  final List<String> trainingDays, strengths;
  final bool synthetic;
  final List<Video> videos;
}

class Player extends PlayerCard {
  Player.read(super.j)
      : birthDate = DateTime.parse(j['birth_date'] as String),
        status = j['status'] as String,
        reviewNote = j['review_note'] as String,
        ownAccount = j['own_account'] as bool? ?? false,
        consents = _each(j['consents'], Consent.read),
        super.read();
  final DateTime birthDate;
  final String status, reviewNote;
  final List<Consent> consents;

  /// The player signed up, and this card goes with that account.
  final bool ownAccount;

  /// The yes that counts right now, if there is one.
  Consent? consent(String kind) => consents
      .where((c) => c.kind == kind && c.withdrawnAt == null && c.expiresAt.isAfter(DateTime.now()))
      .firstOrNull;
}

class Consent {
  Consent.read(Json j)
      : kind = j['kind'] as String,
        grantedAt = _time(j['granted_at']),
        expiresAt = _time(j['expires_at']),
        withdrawnAt = j['withdrawn_at'] == null ? null : _time(j['withdrawn_at']);
  final String kind;
  final DateTime grantedAt, expiresAt;
  final DateTime? withdrawnAt;
}

class ConsentText {
  ConsentText.read(Json j)
      : kind = j['kind'] as String,
        version = j['version'] as int,
        body = t(j['body'] as String, j['body_en'] as String),
        validDays = j['valid_days'] as int;
  final String kind;
  final String body; // In the language on the screen when it was read.
  final int version, validDays;
}

class Video {
  Video.read(Json j)
      : id = j['id'] as String,
        status = j['status'] as String,
        failure = j['failure'] as String? ?? '',
        length = Duration(milliseconds: j['duration_ms'] as int),
        setting = j['setting'] as String,
        recordedOn = j['recorded_on'] as String?,
        jersey = j['jersey'] as String,
        moments = _each(j['moments'], Moment.read);
  final String id, status, failure, setting, jersey;
  final Duration length;
  final String? recordedOn;
  final List<Moment> moments;

  bool get playable => status == 'in_review' || status == 'approved';

  /// Failed and refused clips don't use up the player's time.
  bool get counts => status != 'failed' && status != 'rejected';
}

class Moment {
  const Moment(this.kind, this.at);
  Moment.read(Json j) : this(j['kind'] as String, Duration(milliseconds: j['at_ms'] as int));
  final String kind;
  final Duration at;
  Json write() => {'kind': kind, 'at_ms': at.inMilliseconds};
}

class Need {
  Need.read(Json j)
      : id = j['id'] as String,
        clubId = j['club_id'] as String,
        category = j['category'] as String,
        position = j['position'] as String,
        minAge = j['min_age'] as int,
        maxAge = j['max_age'] as int,
        minHeightCm = j['min_height_cm'] as int?,
        note = j['note'] as String? ?? '',
        replyBy = _time(j['reply_by']),
        open = j['open'] as bool;
  final String id, clubId, category, position, note;
  final int minAge, maxAge;
  final int? minHeightCm;
  final DateTime replyBy;
  final bool open;
}

class Candidate extends PlayerCard {
  Candidate.read(super.j)
      : age = j['age'] as int,
        mayAskPreviousClub = j['may_ask_previous_club'] as bool,
        decision = (j['response'] as Json?)?['decision'] as String?,
        note = (j['response'] as Json?)?['note'] as String? ?? '',
        super.read();
  final int age;
  final bool mayAskPreviousClub;
  final String? decision;
  final String note;
}

class InvitationDetails {
  InvitationDetails.read(Json j)
      : startsAt = _time(j['starts_at']),
        venue = j['venue'] as String,
        handover = j['handover'] as String,
        costNote = j['cost_note'] as String;
  final DateTime startsAt;
  final String venue, handover, costNote;
}

class InvitedPlayer {
  InvitedPlayer.read(Json j)
      : id = j['id'] as String,
        firstName = j['first_name'] as String,
        age = j['age'] as int,
        position = j['position'] as String,
        heightCm = j['height_cm'] as int?;
  final String id, firstName, position;
  final int age;
  final int? heightCm;
}

class Invitation {
  Invitation.read(Json j)
      : id = j['id'] as String,
        state = j['state'] as String,
        revision = j['revision'] as int,
        as = j['as'] as String,
        // The club stands behind the details. Without its yes, a guardian must not see them.
        details = j['details'] == null ||
                const {'guardian', 'player'}.contains(j['as']) && j['confirmed_by'] == null && !const {'awaiting_guardian', 'accepted'}.contains(j['state'])
            ? null
            : InvitationDetails.read(j['details'] as Json),
        endReason = j['end_reason'] as String,
        endedBy = j['ended_by'] as String?,
        over = j['over'] as bool? ?? false,
        clubName = (j['club'] as Json)['name'] as String,
        clubPhone = (j['club'] as Json)['official_phone'] as String,
        coachName = j['coach_name'] as String,
        confirmedBy = switch (j['confirmed_by']) {
          {'name': final String name, 'title': final String title} => title.isEmpty ? name : t('$name، $title', '$name, $title'),
          _ => null,
        },
        player = j['player'] == null ? null : InvitedPlayer.read(j['player'] as Json),
        guardianPhone = j['guardian_phone'] as String?,
        needsReleaseCheck = j['needs_release_check'] as bool;
  final String id, state, as, endReason, clubName, clubPhone, coachName;
  final int revision;

  /// Null for the coach and the club when the card isn't theirs to see any more. The reason isn't theirs either.
  final InvitedPlayer? player;
  final InvitationDetails? details;
  final String? confirmedBy, guardianPhone;

  /// Who ended it. Only the guardian is told: to the others it could hint at a block.
  final String? endedBy;
  final bool needsReleaseCheck;

  /// The time of the tryout has passed. Nothing can be answered or changed.
  final bool over;

  String get playerName => player?.firstName ?? t('لاعب', 'A player');

  bool get live => !over && const {'awaiting_club', 'awaiting_guardian', 'accepted'}.contains(state);

  /// The guardian or the player. The player reads what the guardian reads, and decides nothing.
  bool get family => as == 'guardian' || as == 'player';

  /// Whether the next step belongs to the signed-in person.
  bool get waitsForMe =>
      !over && (state == 'awaiting_club' && as == 'officer' || state == 'awaiting_guardian' && as == 'guardian');
}
