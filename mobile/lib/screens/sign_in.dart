import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/demo.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/mode.dart';
import '../ui/theme.dart';
import 'sign_up.dart';

class SignIn extends StatefulWidget {
  const SignIn({super.key});

  @override
  State<SignIn> createState() => _SignInState();
}

class _SignInState extends State<SignIn> {
  final _phone = TextEditingController(), _code = TextEditingController();
  String? _problem;

  @override
  void initState() {
    super.initState();
    _phone.text = context.session.typedPhone;
  }

  @override
  void dispose() {
    _phone.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final phone = phoneToWire(_phone.text);
    if (phone == null) return setState(() => _problem = t('اكتب رقم الموبايل كامل، مثال ٠١٠١٢٣٤٥٦٧٨', 'Write the full mobile number, for example 01012345678'));
    final session = context.session, code = await context.api.requestCode(phone);
    if (!mounted) return;
    setState(() {
      _problem = null;
      session
        ..codeSentTo = phone
        ..devCode = code;
      _code.clear();
    });
  }

  Future<void> _enter() => context.session.signIn(context.session.codeSentTo!, latinDigits(_code.text));

  Future<void> _as(String phone) async {
    final code = await context.api.requestCode(phone);
    if (!mounted) return;
    try {
      await context.session.signIn(phone, code!);
    } on ApiError {
      if (mounted) _signUp(); // The player of the demo hasn't signed up yet.
    }
  }

  void _signUp() => context.open<void>(const SignUpScreen());

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(shape: const Border(), actions: const [LanguageButton(), ModeButton(), SizedBox(width: 12)]),
        body: Screen(children: [
          const Brand(),
          const SizedBox(height: 2),
          if (SessionScope.of(context).endedFrom case final stood?) endedNote(stood),
          Box(title: t('أهلًا بيك', 'Welcome'), children: context.session.demo ? _demo(context) : _real(context)),
          if (!context.session.demo && context.session.codeSentTo == null) ...[
            Box(title: t('لاعب ومعندكش حساب؟', 'A player without an account?'), children: [
              Text(t('سجّل بنفسك، وولي أمرك يوافق من موبايله.',
                  'Sign up yourself, and your guardian agrees from their phone.')),
              OutlinedButton.icon(onPressed: _signUp, icon: const Icon(Icons.person_add_alt), label: Text(t('اعمل حساب لاعب', 'Open a player account'))),
            ]),
            Text(t('حسابات المدربين والإداريين بالدعوة بس دلوقتي.', 'Accounts for coaches and club officers are by invitation only for now.'),
                textAlign: TextAlign.center, style: context.text.bodySmall),
          ],
          const LegalLinks(),
        ]),
      );

  List<Widget> _demo(BuildContext context) => [
        Note(t('كل البيانات وهمية ومفيش سيرفر.', 'All the data is made up and there is no server.'), title: t('نسخة عرض', 'Demo version'), icon: Icons.info_outline),
        Text(t('ادخل كـ', 'Sign in as'), style: context.text.titleSmall),
        for (final (phone, icon, name, what) in demoPeople) _Role(icon: icon, name: name, what: what, onTap: () => _as(phone)),
      ];

  List<Widget> _real(BuildContext context) => context.session.codeSentTo == null
      ? [
          Text(t('اكتب رقمك، وهنبعت لك كود من ٦ أرقام.', "Enter your number and we'll send a 6-digit code."), style: context.text.bodySmall),
          Labeled(t('رقم الموبايل', 'Mobile number'),
              child: TextField(
                controller: _phone,
                onChanged: (v) => context.session.typedPhone = v,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                textAlign: t(TextAlign.right, TextAlign.left),
                autofillHints: const [AutofillHints.telephoneNumber],
                decoration: InputDecoration(
                    errorText: _problem, helperText: t('المدربين مش بيشوفوا رقمك، والنادي بيشوفه لو وافقت بس.', 'Coaches never see your number. The club sees it only if you agree.')),
              )),
          ActionButton(t('ابعت لي الكود', 'Send the code'), _send),
        ]
      : [
          Text(t('بعتنالك كود على ${ltr(digits(context.session.codeSentTo))}', 'We sent a code to ${ltr(digits(context.session.codeSentTo))}')),
          if (context.session.devCode != null) Tag(t('نسخة تطوير، الكود: ${digits(context.session.devCode)}', 'Development version, code: ${digits(context.session.devCode)}'), tone: Tone.wait),
          CodeField(_code),
          ListenableBuilder(
              listenable: _code,
              builder: (_, _) => ActionButton(t('دخول', 'Sign in'), _code.text.length == 6 ? _enter : null)),
          TextButton(onPressed: () => setState(() => context.session.codeSentTo = null), child: Text(t('غيّر الرقم أو اطلب كود جديد', 'Change the number or ask for a new code'))),
          const Divider(),
          // Always there, so it tells nobody whether a number has an account.
          Text(t('الكود ما وصلش؟ استنى دقيقة وجرّب تاني. الكود بيوصل بس للي عندهم حساب. لو إنت لاعب ومعندكش حساب، اعمل واحد.',
              'No code? Wait a minute and try again. Codes only go to people who have an account. If you are a player without one, open one.'), style: context.text.bodySmall),
          TextButton(onPressed: _signUp, child: Text(t('اعمل حساب لاعب', 'Open a player account'))),
        ];
}

class _Role extends StatelessWidget {
  const _Role({required this.icon, required this.name, required this.what, required this.onTap});
  final IconData icon;
  final String name, what;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => OutlinedButton(
        onPressed: onTap,
        child: Row(spacing: 14, children: [
          Icon(icon, size: 30),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name, style: head(23, context.look.ink)),
              Text(what, style: context.text.bodySmall),
            ]),
          ),
        ]),
      );
}
