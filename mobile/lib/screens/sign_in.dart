import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../data/demo.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/mode.dart';
import '../ui/theme.dart';

class SignIn extends StatefulWidget {
  const SignIn({super.key});

  @override
  State<SignIn> createState() => _SignInState();
}

class _SignInState extends State<SignIn> {
  final _phone = TextEditingController(), _code = TextEditingController();
  String? _sentTo, _devCode, _problem;

  @override
  void dispose() {
    _phone.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final phone = phoneToWire(_phone.text);
    if (phone == null) return setState(() => _problem = 'اكتب رقم الموبايل كامل، مثال ٠١٠١٢٣٤٥٦٧٨');
    final code = await context.api.requestCode(phone);
    if (!mounted) return;
    setState(() {
      _problem = null;
      _sentTo = phone;
      _devCode = code;
      _code.clear();
    });
  }

  Future<void> _enter() => context.session.signIn(_sentTo!, latinDigits(_code.text));

  Future<void> _as(String phone) async {
    final code = await context.api.requestCode(phone);
    if (mounted) await context.session.signIn(phone, code!);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(shape: const Border(), actions: const [ModeButton(), SizedBox(width: 12)]),
        body: Screen(children: [
          const Brand(),
          const SizedBox(height: 2),
          Box(title: 'أهلًا بيك', children: context.session.demo ? _demo(context) : _real(context)),
          if (!context.session.demo)
            Text('الحسابات بالدعوة بس دلوقتي. لو معندكش حساب، كلّم اللي دعاك للتجربة.',
                textAlign: TextAlign.center, style: context.text.bodySmall),
        ]),
      );

  List<Widget> _demo(BuildContext context) => [
        const Note('كل البيانات وهمية ومفيش سيرفر.', title: 'نسخة عرض', icon: Icons.info_outline),
        Text('ادخل كـ', style: context.text.titleSmall),
        for (final (phone, name, what) in demoPeople) _Role(name: name, what: what, onTap: () => _as(phone)),
      ];

  List<Widget> _real(BuildContext context) => _sentTo == null
      ? [
          Text('اكتب رقمك، وهنبعت لك كود من ٦ أرقام.', style: context.text.bodySmall),
          Labeled('رقم الموبايل',
              child: TextField(
                controller: _phone,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                textAlign: TextAlign.end,
                autofillHints: const [AutofillHints.telephoneNumber],
                decoration: InputDecoration(
                    errorText: _problem, helperText: 'رقمك مش بيظهر لحد من غير موافقتك.'),
              )),
          ActionButton('ابعت لي الكود', _send),
        ]
      : [
          Text('بعتنالك كود على ${ltr(ar(_sentTo))}'),
          if (_devCode != null) Tag('نسخة تطوير، الكود: ${ar(_devCode)}', tone: Tone.wait),
          Labeled('الكود',
              child: TextField(
                controller: _code,
                autofocus: true,
                keyboardType: TextInputType.number,
                textDirection: TextDirection.ltr,
                textAlign: TextAlign.center,
                maxLength: 6,
                autofillHints: const [AutofillHints.oneTimeCode],
                inputFormatters: [FilteringTextInputFormatter.allow(RegExp('[0-9٠-٩۰-۹]'))],
                style: head(30).copyWith(letterSpacing: 8),
                decoration: const InputDecoration(counterText: ''),
              )),
          ListenableBuilder(
              listenable: _code,
              builder: (_, _) => ActionButton('دخول', _code.text.length == 6 ? _enter : null)),
          TextButton(onPressed: () => setState(() => _sentTo = null), child: const Text('غيّر الرقم أو اطلب كود جديد')),
        ];
}

class _Role extends StatelessWidget {
  const _Role({required this.name, required this.what, required this.onTap});
  final String name, what;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => OutlinedButton(
        onPressed: onTap,
        child: Row(spacing: 14, children: [
          Icon(switch (name) { 'مدرب' => Icons.search, 'ولي أمر' => Icons.person_outline, _ => Icons.home_work_outlined }, size: 30),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name, style: head(23, context.look.ink)),
              Text(what, style: context.text.bodySmall),
            ]),
          ),
        ]),
      );
}
