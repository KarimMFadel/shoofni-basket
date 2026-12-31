import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../data/demo.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/court.dart';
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
        body: SafeArea(
          child: Screen(children: [
            const SizedBox(height: 28),
            const Align(alignment: AlignmentDirectional.centerStart, child: CourtBadge('point_guard', size: 84)),
            Text('كشاف السلة', style: context.text.headlineSmall),
            Text('ملف واضح لكل لاعب، ودعوة لتمرينة بتأكيد النادي وموافقة ولي الأمر.', style: context.text.bodyLarge),
            const SizedBox(height: 8),
            if (context.session.demo) ..._demo(context) else ..._real(context),
          ]),
        ),
      );

  List<Widget> _demo(BuildContext context) => [
        const Tag('نسخة عرض: كل البيانات وهمية ومفيش سيرفر', tone: Tone.wait),
        Text('ادخل كـ', style: context.text.titleMedium),
        for (final (phone, name, what) in demoPeople)
          Box(onTap: () => _as(phone), children: [
            Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(name, style: context.text.titleMedium),
                  Text(what, style: context.text.bodySmall),
                ]),
              ),
              const Icon(Icons.chevron_right, color: Court.quiet),
            ]),
          ]),
      ];

  List<Widget> _real(BuildContext context) => _sentTo == null
      ? [
          TextField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            textDirection: TextDirection.ltr,
            autofillHints: const [AutofillHints.telephoneNumber],
            decoration: InputDecoration(
                labelText: 'رقم الموبايل', errorText: _problem, helperText: 'هنبعتلك كود من ٦ أرقام'),
          ),
          ActionButton('ابعت الكود', _send),
          Text('الحسابات بالدعوة بس دلوقتي. لو معندكش حساب، كلّم اللي دعاك للتجربة.', style: context.text.bodySmall),
        ]
      : [
          Text('كتبنالك كود على ${ltr(ar(_sentTo))}', style: context.text.bodyLarge),
          if (_devCode != null) Tag('نسخة تطوير، الكود: ${ar(_devCode)}', tone: Tone.wait),
          TextField(
            controller: _code,
            autofocus: true,
            keyboardType: TextInputType.number,
            textDirection: TextDirection.ltr,
            textAlign: TextAlign.center,
            maxLength: 6,
            autofillHints: const [AutofillHints.oneTimeCode],
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp('[0-9٠-٩۰-۹]'))],
            style: const TextStyle(fontSize: 26, letterSpacing: 8),
            decoration: const InputDecoration(labelText: 'الكود', counterText: ''),
          ),
          ListenableBuilder(
              listenable: _code,
              builder: (_, _) => ActionButton('دخول', _code.text.length == 6 ? _enter : null)),
          TextButton(onPressed: () => setState(() => _sentTo = null), child: const Text('غيّر الرقم أو اطلب كود جديد')),
        ];
}
