import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/court.dart';
import '../ui/theme.dart';

/// The player card, new or being changed. Returns the player's id.
class PlayerForm extends StatefulWidget {
  const PlayerForm({this.player, this.birth, super.key});
  final Player? player;

  /// For a player's own first card: the date the guardian agreed to.
  final DateTime? birth;

  @override
  State<PlayerForm> createState() => _PlayerFormState();
}

class _PlayerFormState extends State<PlayerForm> {
  final _form = GlobalKey<FormState>();
  late final Player? _old = widget.player;
  late final Map<String, TextEditingController> _text = {
    for (final (key, start) in [
      ('first_name', _old?.firstName ?? (_mine ? context.session.me!.name : null)),
      ('height', _old?.heightCm == null ? '' : digits(_old!.heightCm)),
      ('experience', _old?.experience),
      ('travel', _old?.travel),
      ('strength1', _old?.strengths.elementAtOrNull(0)),
      ('strength2', _old?.strengths.elementAtOrNull(1)),
      ('improving', _old?.improving),
      ('stats', _old?.stats),
    ])
      key: TextEditingController(text: start ?? ''),
  };
  late String? _position = _old?.position,
      _second = _old?.secondPosition,
      _category = _old?.category,
      _hand = _old?.dominantHand,
      _registration = _old?.registration,
      _governorate = _old?.governorate,
      _source = _old?.source ?? 'player';
  late DateTime? _birth = _old?.birthDate ?? widget.birth;
  late bool _heightUnknown = _old != null && _old.heightCm == null;
  late final Set<String> _days = {...?_old?.trainingDays};
  bool _tried = false, _typed = false;

  /// The player fills in their own card. The birth date is the guardian's to change.
  late final bool _mine = context.session.me!.isPlayer;

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  String _value(String key) => _text[key]!.text.trim();

  Future<void> _pickBirth() async {
    final now = DateTime.now();
    final day = await showDatePicker(
      context: context,
      initialDate: _birth ?? DateTime(now.year - 14),
      firstDate: DateTime(now.year - 18, now.month, now.day + 1),
      lastDate: DateTime(now.year - 6, now.month, now.day),
      initialDatePickerMode: DatePickerMode.year,
      helpText: _mine ? t('تاريخ ميلادك', 'Your date of birth') : t('تاريخ ميلاد اللاعب', "The player's date of birth"),
    );
    if (day != null) setState(() => _birth = day);
  }

  Future<void> _save() async {
    final ok = _form.currentState!.validate();
    setState(() => _tried = true);
    if (!ok || [_position, _birth, _category, _registration].contains(null)) {
      context.say(t('فيه خانات محتاجة تتملي', 'Some fields still need filling in'));
      return showProblem(context);
    }
    final api = context.api, navigator = Navigator.of(context);
    final tall = _heightUnknown ? null : int.parse(latinDigits(_value('height')));
    final card = {
      'first_name': _value('first_name'),
      'birth_date': wireDate(_birth!),
      'category': _category,
      'position': _position,
      if (_second != null && _second != _position) 'second_position': _second,
      'height_cm': tall,
      // Measuring again starts today; an unchanged height keeps its old date.
      if (tall != null)
        'height_measured_on': tall == _old?.heightCm ? _old?.heightMeasuredOn ?? wireDate(DateTime.now()) : wireDate(DateTime.now()),
      if (_hand != null) 'dominant_hand': _hand,
      'experience': _value('experience'),
      'registration': _registration,
      'governorate': _governorate,
      'travel': _value('travel'),
      'training_days': [for (final d in days.keys) if (_days.contains(d)) d],
      'strengths': [for (final k in ['strength1', 'strength2']) if (_value(k).isNotEmpty) _value(k)],
      'improving': _value('improving'),
      'stats': _value('stats'),
      'information_source': _source,
    };
    final old = _old;
    if (old != null && old.status != 'draft' && (old.firstName != card['first_name'] || !_mine && wireDate(old.birthDate) != card['birth_date'] || old.category != _category)) {
      final yes = await sure(context,
          title: t('تحفظ التغيير ده؟', 'Save this change?'),
          body: _mine
              ? t('غيّرت الاسم أو الفئة. ممكن المراجع يحتاج يكلّم ولي أمرك تاني، وساعتها الدعوات بتتلغي، حتى اللي اتوافق عليها.',
                  'You changed the name or the category. The reviewer may need to call your guardian again, and then the invitations are cancelled, also the accepted ones.')
              : t('غيّرت الاسم أو تاريخ الميلاد أو الفئة. ممكن المراجع يحتاج يكلّمك تاني، وساعتها الدعوات بتتلغي، حتى اللي وافقت عليها.',
                  'You changed the name, the date of birth or the category. The reviewer may need to call you again, and then the invitations are cancelled, also the ones you accepted.'),
          yes: t('احفظ', 'Save'));
      if (!yes || !mounted) return;
    }
    try {
      final saved = _old == null ? await api.createPlayer(card) : await api.changePlayer(_old.id, card);
      navigator.pop(saved.id);
    } on ApiError catch (e) {
      if (!_mine || e.code != 'guardian_only') rethrow;
      final now = _old == null ? (await api.mySignUp()).birthDate : (await api.player(_old.id)).birthDate;
      if (!mounted) return;
      setState(() => _birth = now ?? _birth);
      context.say(t('ولي أمرك صحح تاريخ ميلادك. راجعه واحفظ تاني.', 'Your guardian corrected your date of birth. Check it and save again.'));
    }
  }

  Widget _field(String key, String label, {String? hint, int max = 100, int lines = 1, bool needed = false}) => Labeled(label,
          child: TextFormField(
            controller: _text[key],
            maxLength: max,
            minLines: lines,
            maxLines: lines == 1 ? 1 : 5,
            decoration: InputDecoration(hintText: hint, counterText: ''),
            validator: needed ? (v) => v!.trim().isEmpty ? t('اكتب $label', 'Fill this in') : null : null,
          ));

  @override
  void setState(VoidCallback fn) {
    _typed = true;
    super.setState(fn);
  }

  @override
  Widget build(BuildContext context) => KeepTyped(typed: () => _typed, child: Scaffold(
        appBar: AppBar(title: Text(_old == null ? _mine ? t('كارتي', 'My card') : t('كارت لاعب جديد', 'New player card') : t('تعديل الكارت', 'Edit card'))),
        body: Form(
          key: _form,
          onChanged: () => _typed = true,
          child: Screen(
            bottom: ActionButton(t('احفظ الكارت', 'Save card'), _save),
            children: [
              if (_old?.status == 'published')
                Note(t('أي تعديل بيرجّع الكارت للمراجع قبل ما يظهر تاني.', 'After any change, the card goes back to the reviewer before coaches can see it again.')),
              Box(title: t('اللاعب', 'Player'), children: [
                Text(t('الاسم الأول بس. اسم العيلة ما بيتكتبش.', "First name only. Don't write the family name.")),
                Text(_mine
                    ? t('اللي بتكتبه بيتحفظ عندنا وولي أمرك بيشوفه، ومفيش مدرب بيشوفه غير لما ولي أمرك يوافق على العرض والمراجع يراجعه.', 'We store what you write and your guardian can see it. No coach sees it until your guardian agrees to show it and the reviewer has checked it.')
                    : t('اللي بتكتبه بيتحفظ عندنا، ومفيش مدرب بيشوفه غير لما توافق على العرض والمراجع يراجعه. تقدر تمسحه في أي وقت.', 'We store what you write, and no coach sees it until you agree to show it and the reviewer has checked it. You can delete it at any time.'),
                    style: context.text.bodySmall),
                if (_mine) Text(keepSafe, style: context.text.bodySmall),
                _field('first_name', t('الاسم الأول', 'First name'), max: 40, needed: true),
                if (_mine && _birth != null)
                  Facts([(t('تاريخ الميلاد', 'Date of birth'), shortDate(_birth!)), (t('لو غلط', 'If it is wrong'), t('ولي أمرك يصححه من حسابه', 'Your guardian corrects it from their account'))])
                else PickField(
                    label: t('تاريخ الميلاد', 'Date of birth'),
                    value: _birth == null ? null : shortDate(_birth!),
                    empty: t('اختار التاريخ', 'Choose the date'),
                    icon: Icons.calendar_today_outlined,
                    onTap: _pickBirth,
                    error: _tried && _birth == null ? t('اختار تاريخ الميلاد', 'Choose the date of birth') : null),
                Text(t('المدرب بيشوف السن بس، مش تاريخ الميلاد.', 'Coaches see only the age, not the date of birth.'), style: context.text.bodySmall),
                Pick(label: t('الفئة', 'Category'), options: categories, value: _category, onChanged: (v) => setState(() => _category = v), error: _tried && _category == null ? t('اختار بنين ولا بنات', 'Choose boys or girls') : null),
              ]),
              Box(title: t('المركز', 'Position'), children: [
                Text(_mine ? t('دوس على مكانك في الملعب', 'Press your place on the court') : t('دوس على مكانه في الملعب', 'Press the place on the court'), style: context.text.bodySmall),
                CourtPicker(
                    value: _position,
                    onChanged: (v) => setState(() {
                          _position = v;
                        })),
                if (_tried && _position == null) Problem(t('اختار المركز على الملعب', 'Choose the position on the court')),
                Pick(
                    label: t('مركز تاني', 'Second position'),
                    optional: true,
                    options: {...positions}..remove(_position),
                    value: _second,
                    onChanged: (v) => setState(() => _second = v)),
              ]),
              Box(title: t('الجسم', 'Body'), children: [
                if (!_heightUnknown)
                  Labeled(t('الطول بالسنتي', 'Height in cm'),
                      child: TextFormField(
                    controller: _text['height'],
                    keyboardType: TextInputType.number,
                    style: head(24, context.look.ink),
                    decoration: InputDecoration(helperText: t('قيسه النهارده من غير جزمة', 'Measure it today, without shoes')),
                    validator: (v) {
                      final n = int.tryParse(latinDigits(v!.trim()));
                      return n == null || n < 100 || n > 240 ? t('اكتب الطول بالسنتي، من ١٠٠ لـ ٢٤٠', 'Write the height in cm, from 100 to 240') : null;
                    },
                  )),
                Tick(t('مش عارف الطول', "I don't know the height"), on: _heightUnknown, onChanged: (v) => setState(() => _heightUnknown = v)),
                Pick(label: t('الإيد الأساسية', 'Main hand'), optional: true, options: hands, value: _hand, onChanged: (v) => setState(() => _hand = v)),
              ]),
              Box(title: t('اللعب', 'Playing'), children: [
                _field('experience', _mine ? t('لعبت فين وفي أنهي مواسم', 'Where you have played, and which seasons') : t('لعب فين وفي أنهي مواسم', 'Where the player has played, and which seasons'), hint: t('مثال: أكاديمية موسمين', 'Example: an academy, two seasons'), max: 500, lines: 2, needed: true),
                Pick(
                    label: t('القيد في الاتحاد', 'Federation registration'),
                    options: registrations,
                    value: _registration,
                    onChanged: (v) => setState(() => _registration = v),
                    error: _tried && _registration == null ? t('اختار حالة القيد', 'Choose the registration') : null),
                _field('strength1', _mine ? t('أقوى حاجة عندك', 'Your main strength') : t('أقوى حاجة عنده', 'Main strength')),
                _field('strength2', t('تاني أقوى حاجة', 'Second strength')),
                _field('improving', _mine ? t('حاجة بتشتغل على تحسينها', 'Something you are working on') : t('حاجة بيشتغل على تحسينها', 'Something the player is working on'), max: 200),
                _field('stats', t('إحصائيات (اختياري)', 'Statistics (optional)'), hint: t('الرقم والموسم ومين حسبه', 'The number, the season and who counted it'), max: 500),
                Pick(label: t('المعلومات دي من', 'This information is from'), options: sources, value: _source, onChanged: (v) => setState(() => _source = v)),
              ]),
              Box(title: t('المكان والمواعيد', 'Place and days'), children: [
                Labeled(t('المحافظة', 'Governorate'),
                    child: DropdownButtonFormField<String>(
                  initialValue: governorates.containsKey(_governorate) ? _governorate : null,
                  isExpanded: true,
                  hint: Text(t('اختار المحافظة', 'Choose the governorate')),
                  items: [for (final g in governorates.keys) DropdownMenuItem(value: g, child: Text(placeName(g)))],
                  onChanged: (v) => _governorate = v,
                  validator: (v) => v == null ? t('اختار المحافظة', 'Choose the governorate') : null,
                )),
                _field('travel', _mine ? t('تقدر تسافر لحد فين', 'How far can you travel?') : t('يقدر يسافر لحد فين', 'How far can the player travel?'), max: 200),
                Text(t('الأيام المناسبة للتمرينة', 'Days that suit a tryout'), style: context.text.titleSmall),
                Wrap(spacing: 10, runSpacing: 10, children: [
                  for (final MapEntry(:key, :value) in days.entries)
                    Choice(value,
                        on: _days.contains(key),
                        onChanged: (on) => setState(() => on ? _days.add(key) : _days.remove(key))),
                ]),
              ]),
            ],
          ),
        ),
      ));
}
