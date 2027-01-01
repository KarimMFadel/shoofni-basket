import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/demo.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/mode.dart';
import '../ui/theme.dart';
import 'reports.dart';

/// A player opens an account, which waits for the guardian. The code comes last:
/// it lasts a few minutes, and nothing is sent or kept before it.
class SignUpScreen extends StatefulWidget {
  const SignUpScreen({super.key});

  @override
  State<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends State<SignUpScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController(), _guardian = TextEditingController(), _code = TextEditingController();
  late final _phone = TextEditingController(text: context.session.demo ? digits('0${demoPlayer.substring(3)}') : context.session.typedPhone);
  DateTime? _birth;
  bool _tried = false, _typed = false;
  NewAccount? _ready; // Set once the code was sent.
  String? _devCode;

  @override
  void dispose() {
    for (final c in [_name, _guardian, _code, _phone]) {
      c.dispose();
    }
    super.dispose();
  }

  String? get _birthError {
    if (_birth == null) return t('اختار تاريخ الميلاد', 'Choose the date of birth');
    final age = ageOn(_birth!, DateTime.now()), least = context.session.meta.minSignUpAge;
    if (age > 17) return t('الحسابات دي للاعيبة تحت ${digits(18)} سنة.', 'These accounts are for players under 18.');
    return age < least
        ? t('تحت ${digits(least)} سنة، ولي الأمر هو اللي بيضيفك من حسابه. لو معندوش حساب، يكلّم المسؤول عن التجربة.',
            'Under $least, your guardian adds you from their own account. Without one, they can contact the person who runs this trial.')
        : null;
  }

  Future<void> _pickBirth() async {
    final now = DateTime.now();
    final day = await showDatePicker(
      context: context,
      initialDate: _birth, // Nothing chosen in advance, and no hint of which age is accepted.
      firstDate: DateTime(now.year - 80),
      lastDate: now,
      initialDatePickerMode: DatePickerMode.year,
      helpText: t('تاريخ ميلادك', 'Your date of birth'),
    );
    if (day != null) {
      setState(() {
        _typed = true;
        _birth = day;
      });
    }
  }

  Future<void> _send() async {
    final ok = _form.currentState!.validate();
    setState(() => _tried = true);
    if (!ok || _birthError != null) return showProblem(context);
    final account = (
      phone: phoneToWire(_phone.text)!, firstName: _name.text.trim(), birthDate: wireDate(_birth!), //
      guardianPhone: phoneToWire(_guardian.text)!,
    );
    final code = await context.api.requestSignUpCode(account.phone);
    if (!mounted) return;
    setState(() {
      _ready = account;
      _devCode = code;
      _code.clear();
    });
  }

  @override
  Widget build(BuildContext context) => KeepTyped(
        typed: () => _typed,
        child: Scaffold(
          appBar: AppBar(title: Text(t('حساب لاعب جديد', 'New player account'))),
          body: _ready == null ? _details(context) : _confirm(context, _ready!),
        ),
      );

  Widget _details(BuildContext context) => Form(
        key: _form,
        autovalidateMode: _tried ? AutovalidateMode.onUserInteraction : AutovalidateMode.disabled,
        onChanged: () => _typed = true,
        child: Screen(
          bottom: ActionButton(t('ابعت لي الكود', 'Send the code'), _send),
          children: [
            Box(title: t('إزاي بيتفتح الحساب', 'How the account opens'), children: [
              _openingSteps(you: Tone.wait, guardian: Tone.quiet, open: Tone.quiet),
              Text(t('من غير موافقة ولي أمرك الحساب مش هيفتح، وبياناتك هتتمسح.', "Without your guardian's yes the account won't open, and your details will be erased."),
                  style: context.text.bodySmall),
            ]),
            Box(title: t('عنك', 'About you'), children: [
              Labeled(t('اسمك الأول', 'Your first name'),
                  child: TextFormField(
                      controller: _name,
                      maxLength: 40,
                      decoration: InputDecoration(helperText: t('من غير اسم العيلة', 'Without the family name'), counterText: ''),
                      validator: (v) => v!.trim().isEmpty
                          ? t('اكتب اسمك الأول', 'Write your first name')
                          : isName(v) ? null : errorText(const ApiError(422, 'bad_name')))),
              PickField(
                  label: t('تاريخ ميلادك', 'Your date of birth'),
                  value: _birth == null ? null : shortDate(_birth!),
                  empty: t('اختار التاريخ', 'Choose the date'),
                  icon: Icons.calendar_today_outlined,
                  onTap: _pickBirth,
                  error: _tried || _birth != null ? _birthError : null),
              Labeled(t('رقم موبايلك', 'Your mobile number'),
                  child: PhoneField(_phone, helper: t('هتدخل بيه. مفيش مدرب ولا نادي بيشوفه.', 'You sign in with it. No coach or club sees it.'))),
            ]),
            Box(title: t('ولي أمرك', 'Your guardian'), children: [
              Labeled(t('رقم موبايل ولي أمرك', "Your guardian's mobile number"),
                  child: PhoneField(_guardian,
                      helper: t('أبوك أو أمك أو المسؤول عنك. هنبعت على الرقم ده رابط الموافقة.', 'Your father, mother or whoever is responsible for you. We send the approval link to this number.'),
                      not: () => _phone.text)),
            ]),
            const LegalLinks(),
          ],
        ),
      );

  Widget _confirm(BuildContext context, NewAccount account) => Screen(children: [
        Box(title: t('الكود', 'Code'), children: [
          Text(t('بعتنالك كود على ${ltr(digits(account.phone))}', 'We sent a code to ${ltr(digits(account.phone))}')),
          if (_devCode != null) Tag(t('نسخة تطوير، الكود: ${digits(_devCode)}', 'Development version, code: ${digits(_devCode)}'), tone: Tone.wait),
          CodeField(_code),
          Text(t('لما تكمّل، هنبعت لولي أمرك رسالة فيها اسمك الأول، وهنحفظ بياناتك لحد ما يرد. لو ما ردش بتتمسح بعد كام يوم. مفيش مدرب ولا نادي بيشوفها.', 'When you go on, we send your guardian a message with your first name, and keep your details until they answer. Without an answer they are erased after some days. No coach or club sees them.'),
              style: context.text.bodySmall),
          ListenableBuilder(
              listenable: _code,
              builder: (_, _) => ActionButton(t('ابعت الطلب لولي أمري', 'Ask my guardian'),
                  _code.text.length == 6 ? () => context.session.signUp(account, latinDigits(_code.text)) : null)),
          TextButton(onPressed: () => setState(() => _ready = null), child: Text(t('عدّل البيانات أو اطلب كود جديد', 'Change the details or ask for a new code'))),
        ]),
      ]);
}

Steps _openingSteps({required Tone you, required Tone guardian, required Tone open}) {
  String note(Tone tone) => switch (tone) { Tone.good => t('تم', 'Done'), Tone.wait => t('دلوقتي', 'Now'), _ => t('لسه', 'Not yet') };
  return Steps([
    (t('إنت تسجّل', 'You sign up'), note(you), you),
    (t('ولي أمرك يوافق', 'Your guardian agrees'), note(guardian), guardian),
    (t('الحساب يفتح', 'The account opens'), open == Tone.wait ? t('عند المراجع', 'In review') : note(open), open),
  ]);
}

/// A mobile number, checked as it will be sent.
class PhoneField extends StatelessWidget {
  const PhoneField(this.text, {this.helper, this.not, super.key});
  final TextEditingController text;
  final String? helper;

  /// A number this one must differ from.
  final String Function()? not;

  @override
  Widget build(BuildContext context) => TextFormField(
        controller: text,
        keyboardType: TextInputType.phone,
        textDirection: TextDirection.ltr,
        textAlign: t(TextAlign.right, TextAlign.left),
        decoration: InputDecoration(helperText: helper, helperMaxLines: 4, errorMaxLines: 3),
        validator: (v) {
          final phone = phoneToWire(v!);
          if (phone == null) return t('اكتب رقم الموبايل كامل، مثال ٠١٠١٢٣٤٥٦٧٨', 'Write the full mobile number, for example 01012345678');
          return not != null && phone == phoneToWire(not!()) ? errorText(const ApiError(422, 'same_phone')) : null;
        },
      );
}

class CodeField extends StatelessWidget {
  const CodeField(this.code, {super.key});
  final TextEditingController code;

  @override
  Widget build(BuildContext context) => Labeled(t('اكتب الكود', 'Write the code'),
      child: TextField(
        controller: code,
        autofocus: true,
        keyboardType: TextInputType.number,
        textDirection: TextDirection.ltr,
        textAlign: TextAlign.center,
        maxLength: 6,
        autofillHints: const [AutofillHints.oneTimeCode],
        inputFormatters: [FilteringTextInputFormatter.allow(RegExp('[0-9٠-٩۰-۹]'))],
        style: head(30).copyWith(letterSpacing: 8),
        decoration: const InputDecoration(counterText: ''),
      ));
}

/// All a player sees while the account isn't open.
class Waiting extends StatefulWidget {
  const Waiting({super.key});

  @override
  State<Waiting> createState() => _WaitingState();
}

class _WaitingState extends State<Waiting> {
  late final _session = context.session;
  late final Timer _again;
  Future<void> Function()? _reload; // While our message is on its way.
  late final _back = AppLifecycleListener(onResume: _look);

  /// Not while another page is open on top: a new state closes it, and a report half written would be lost.
  bool _onTop() => mounted && ModalRoute.of(context)!.isCurrent;
  Future<void> _look() async {
    if (!_onTop()) return;
    _reload?.call();
    await _session.look(may: _onTop);
  }

  @override
  void initState() {
    super.initState();
    _back;
    // An answer changes the account, and then the whole app shows the next page.
    _again = Timer.periodic(const Duration(seconds: 20), (_) {
      if (WidgetsBinding.instance.lifecycleState != AppLifecycleState.hidden && WidgetsBinding.instance.lifecycleState != AppLifecycleState.paused) _look();
    });
  }

  @override
  void dispose() {
    _again.cancel();
    _back.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = SessionScope.of(context), me = session.me!;
    return Scaffold(
      appBar: AppBar(title: Text(t('حسابك', 'Your account')), actions: [
        LanguageButton(person: me.id, save: session.api.setLanguage),
        const ModeButton(),
        const SizedBox(width: 12),
      ]),
      body: switch (me.playerAccount) {
        'waiting' => Loader<SignUp>(
            load: (api) async {
              final SignUp now;
              try {
                now = await api.mySignUp();
              } on ApiError catch (e) {
                // Too old, and erased within the hour.
                throw e.status == 404 ? const ApiError(404, 'request_over') : e;
              }
              if (now.state != 'waiting') unawaited(_look()); // Answered this very moment.
              return now;
            },
            wayOut: Column(spacing: 12, children: [_signOut(context), _cancel(context), const Danger(), ...reportButtons(context)]),
            builder: (context, signUp, reload) {
              _reload = signUp.messageOnItsWay ? reload : null;
              return _Request(signUp, reload);
            }),
        'held' => _plain(
            context,
            Note(t('المراجع بيبص على الموافقة قبل ما الحساب يفتح. مش محتاج تعمل حاجة، وهنقولك هنا أول ما يخلّص.',
                    'The reviewer looks at the approval before the account opens. You have nothing to do, and we will tell you here when it is done.'),
                title: t('وصلنا رد ولي أمرك', "We have your guardian's answer"), icon: Icons.hourglass_empty),
            steps: _openingSteps(you: Tone.good, guardian: Tone.good, open: Tone.wait), erase: true),
        'closed' => _plain(
            context,
            Note(t('ممكن تكون موافقة ولي أمرك وقتها خلص، أو الحساب اتوقف. اتكلم مع ولي أمرك، هو اللي يقدر يفتحه من حسابه.',
                    "Your guardian's agreement may have run out, or the account was stopped. Talk to your guardian, who can open it from their own account."),
                title: t('حسابك مقفول دلوقتي', 'Your account is closed for now'), icon: Icons.lock_outline), erase: true),
        _ => _plain(context, Note(t('نزّل آخر نسخة من التطبيق عشان تكمّل.', 'Get the newest version of the app to carry on.'), title: t('النسخة دي قديمة', 'This version is too old'))),
      },
    );
  }

  Widget _plain(BuildContext context, Widget note, {Widget? steps, bool erase = false}) => RefreshIndicator(
        onRefresh: _look,
        child: Screen(children: [note, if (steps != null) Box(children: [steps]), _signOut(context), if (erase) _cancel(context), const Danger(), ...reportButtons(context)]),
      );
}

Widget _signOut(BuildContext context) => ActionButton(t('خروج', 'Sign out'), context.session.signOut, main: false);

Widget _cancel(BuildContext context) => ActionButton(context.session.me?.playerAccount == 'closed' ? t('امسح حسابي', 'Delete my account') : t('الغي الطلب', 'Cancel the request'), () async {
      final session = context.session;
      if (session.me?.playerAccount == 'closed') {
        final yes = await sure(context,
            title: t('تمسح حسابك؟', 'Delete your account?'),
            body: t('حسابك والكارت والفيديوهات هيتمسحوا نهائي، ومفيش رجوع.', "Your account, card and videos will be deleted for good. This can't be undone.") + reportStays,
            yes: t('امسح حسابي', 'Delete my account'));
        if (yes) await session.deleteAccount();
        return;
      }
      final yes = await sure(context,
          title: t('تلغي الطلب؟', 'Cancel the request?'),
          body: session.me!.playerAccount == 'held'
              ? t('هنمسح اسمك وتاريخ ميلادك ورقمك، وهنبلّغ ولي أمرك. تقدر تبدأ من جديد في أي وقت.', 'We will erase your name, date of birth and number, and tell your guardian. You can start again at any time.') + reportStays
              : t('هنمسح اسمك وتاريخ ميلادك والرقمين، والرابط هيقف. تقدر تبدأ من جديد في أي وقت.', 'We will erase your name, date of birth and both numbers, and the link will stop working. You can start again at any time.') + reportStays,
          yes: t('الغي الطلب', 'Cancel the request'));
      if (yes) await session.deleteAccount();
    }, main: false, danger: true);

class _Request extends StatelessWidget {
  const _Request(this.signUp, this.reload);
  final SignUp signUp;
  final Future<void> Function() reload;

  String get _words => t('ممكن توافق على حساب لاعب السلة بتاعي على $appName؟ اقرا التفاصيل ووافق أو ارفض من هنا: ${signUp.shareLink}',
      'Can you approve my basketball player account on $appName? Read the details and approve or decline here: ${signUp.shareLink}');

  Future<void> _whatsApp(BuildContext context) async {
    var opened = false;
    try {
      // Straight to the app. The web address of WhatsApp would send the link to a server if the app isn't there.
      opened = await launchUrl(Uri.parse('whatsapp://send?text=${Uri.encodeComponent(_words)}'), mode: LaunchMode.externalApplication);
    } on Exception {
      // The same as not opened.
    }
    if (!opened && context.mounted) context.say(t('واتساب مش موجود على الموبايل ده. انسخ الرابط وابعته بأي طريقة.', "WhatsApp isn't on this phone. Copy the link and send it another way."));
  }

  Future<void> _copy(BuildContext context) async {
    await Clipboard.setData(ClipboardData(text: _words));
    if (context.mounted) context.say(t('الرابط اتنسخ. ابعته لولي أمرك بس.', 'The link is copied. Send it only to your guardian.'));
  }

  @override
  Widget build(BuildContext context) {
    final s = signUp, session = context.session, next = s.nextMessageAt, phone = '\u202D${digits(s.guardianPhone)}\u202C'; // Forced: the stars turn Arabic digits around.
    String at(DateTime time) => t('${day(time)}، ${clock(time)}', '${day(time)}, ${clock(time)}');
    return Screen(children: [
      Box(title: t('مستنيين موافقة ولي أمرك', "Waiting for your guardian's approval"), children: [
        _openingSteps(you: Tone.good, guardian: Tone.wait, open: Tone.quiet),
        Facts([
          (t('رقم ولي أمرك', "Your guardian's number"), phone),
          (t('بعتنا له رسالة', 'We sent a message'), switch (s.messageSentAt) {
              _ when s.messageOnItsWay => t('في الطريق', 'On its way'),
              null => t('لأ، ابعت الرابط إنت', 'No, send the link yourself'),
              final sent => at(sent),
            }),
          (t('الطلب مفتوح لحد', 'The request is open until'), s.expiresAt == null ? null : at(s.expiresAt!)),
        ]),
      ]),
      if (s.shareLink != null)
        Box(title: t('ابعت الرابط بنفسك', 'Send the link yourself'), children: [
          Text(t('ولي أمرك هيطمن أكتر لو الرابط جاله منك. هو بس اللي يقدر يوافق، بكود بيوصل على موبايله.',
              'Your guardian will trust the link more if it comes from you. Only they can approve, with a code sent to their phone.')),
          Note(t('اللي يفتحه بيشوف اسمك الأول وسنك، ويقدر يرفض الطلب.', 'Whoever opens it sees your first name and age, and can decline the request.'),
              title: t('ابعته لولي أمرك بس، مش لجروب', 'Send it only to your guardian, not to a group')),
          MainButton(onPressed: () => _whatsApp(context), icon: Icons.send_outlined, child: Text(t('ابعت على واتساب', 'Send on WhatsApp'))),
          OutlinedButton.icon(onPressed: () => _copy(context), icon: const Icon(Icons.copy_outlined), label: Text(t('انسخ الرابط', 'Copy the link'))),
        ]),
      if (session.demoGuardian case final answer?)
        Note(t('ولي الأمر بيرد من الموقع. هنا تقدر تجرّب الرد بنفسك.', 'The guardian answers on the website. Here you can try the answer yourself.'),
            title: t('نسخة عرض', 'Demo version'),
            icon: Icons.info_outline,
            action: Wrap(spacing: 16, children: [
              for (final (label, yes) in [(t('كأنه وافق', 'As if they agreed'), true), (t('كأنه رفض', 'As if they declined'), false)])
                Link(label, () async {
                  answer(yes);
                  await session.look();
                }),
            ])),
      Box(title: t('ولي أمرك ما وصلوش حاجة؟', 'Did nothing reach your guardian?'), children: [
        if (next == null)
          Text(t('مش هنقدر نبعت رسايل للطلب ده. ابعت الرابط بنفسك.', "We can't send messages for this request. Send the link yourself."))
        else if (next.isAfter(DateTime.now()))
          Text(t('تقدر تطلب رسالة تانية بعد ${at(next)}.', 'You can ask for another message after ${at(next)}.'))
        else
          ActionButton(t('ابعتوا له رسالة تاني', 'Message them again'), () async {
            try {
              await context.api.askGuardianAgain();
            } finally {
              await reload();
            }
          }, main: false),
        if (s.canCorrect)
          ActionButton(t('الرقم غلط؟ صححه', 'Wrong number? Correct it'), () async {
            await context.open<void>(const _CorrectPhone());
            await reload(); // Also after a lost answer: the number, and the link with it, may have changed.
          }, main: false),
      ]),
      _signOut(context),
      _cancel(context),
      const Danger(),
      ...reportButtons(context),
    ]);
  }
}

class _CorrectPhone extends StatefulWidget {
  const _CorrectPhone();

  @override
  State<_CorrectPhone> createState() => _CorrectPhoneState();
}

class _CorrectPhoneState extends State<_CorrectPhone> {
  final _form = GlobalKey<FormState>(), _phone = TextEditingController();
  String? _sent; // Its answer never came.

  @override
  void dispose() {
    _phone.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(t('تصحيح الرقم', 'Correct the number'))),
        body: Form(
          key: _form,
          child: Screen(
            bottom: ActionButton(t('احفظ وابعت الطلب', 'Save and send the request'), () async {
              if (!_form.currentState!.validate()) return;
              final navigator = Navigator.of(context);
              final phone = phoneToWire(_phone.text)!;
              try {
                await context.api.correctGuardianPhone(phone);
              } on Offline {
                _sent ??= phone;
                rethrow;
              } on ApiError catch (e) {
                // The first try arrived, and only its answer was lost. But another number was not taken.
                if (!const ['already_corrected', 'same_guardian_phone'].contains(e.code) || phone != _sent) rethrow;
              }
              navigator.pop();
            }),
            children: [
              Note(t('الرابط القديم هيقف، وهيبقى فيه رابط جديد.', 'The old link will stop working, and there will be a new one.'), title: t('التصحيح مرة واحدة بس', 'You can correct it only once')),
              Box(children: [
                Labeled(t('رقم موبايل ولي أمرك', "Your guardian's mobile number"), child: PhoneField(_phone, not: () => context.session.me!.phone)),
              ]),
            ],
          ),
        ),
      );
}

/// Why a player is on the sign-in page again. The server only says "signed out",
/// so this names what it can be, and blames nobody.
Widget endedNote(String stood) => switch (stood) {
      'waiting' => Note(
          t('ممكن يكون ولي أمرك ما وافقش، أو المدة خلصت، أو الطلب اتلغى. جرّب تدخل برقمك. لو ما وصلكش كود، اتكلم مع ولي أمرك وابدأ من جديد.',
              "Maybe your guardian didn't agree, the time ran out, or the request was cancelled. Try signing in with your number. If no code comes, talk to your guardian and start again."),
          title: t('الطلب ده اتقفل', 'That request is closed'),
          icon: Icons.info_outline),
      'held' => Note(
          t('المراجعة خلصت من غير ما الحساب يفتح. اتكلم مع ولي أمرك.', 'The review ended without opening the account. Talk to your guardian.'),
          title: t('الحساب ما اتفتحش', "The account wasn't opened"),
          icon: Icons.info_outline),
      _ => Note(t('سجّل دخولك برقمك. لو جرّبت كذا مرة والكود ما وصلش، ممكن يكون الحساب اتوقف أو اتمسح، فاتكلم مع ولي أمرك.', 'Sign in with your number. If no code arrives after a few tries, the account may have been stopped or erased, so talk to your guardian.'),
          title: t('إنت بره حسابك', 'You are signed out'), icon: Icons.info_outline),
    };
