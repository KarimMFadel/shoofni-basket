import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/court.dart';
import '../ui/theme.dart';

/// The player card, new or being changed. Returns the player's id.
class PlayerForm extends StatefulWidget {
  const PlayerForm({this.player, super.key});
  final Player? player;

  @override
  State<PlayerForm> createState() => _PlayerFormState();
}

class _PlayerFormState extends State<PlayerForm> {
  final _form = GlobalKey<FormState>();
  late final Player? _old = widget.player;
  late final Map<String, TextEditingController> _text = {
    for (final (key, start) in [
      ('first_name', _old?.firstName),
      ('height', _old?.heightCm == null ? '' : ar(_old!.heightCm)),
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
  late DateTime? _birth = _old?.birthDate;
  late bool _heightUnknown = _old != null && _old.heightCm == null;
  late final Set<String> _days = {...?_old?.trainingDays};
  bool _tried = false, _typed = false;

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
      helpText: 'تاريخ ميلاد اللاعب',
    );
    if (day != null) setState(() => _birth = day);
  }

  Future<void> _save() async {
    final ok = _form.currentState!.validate();
    setState(() => _tried = true);
    if (!ok || [_position, _birth, _category, _registration].contains(null)) {
      context.say('فيه خانات محتاجة تتملي');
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
    final saved = _old == null ? await api.createPlayer(card) : await api.changePlayer(_old.id, card);
    navigator.pop(saved.id);
  }

  Widget _field(String key, String label, {String? hint, int max = 100, int lines = 1, bool needed = false}) => Labeled(label,
          child: TextFormField(
            controller: _text[key],
            maxLength: max,
            minLines: lines,
            maxLines: lines == 1 ? 1 : 5,
            decoration: InputDecoration(hintText: hint, counterText: ''),
            validator: needed ? (v) => v!.trim().isEmpty ? 'اكتب $label' : null : null,
          ));

  @override
  void setState(VoidCallback fn) {
    _typed = true;
    super.setState(fn);
  }

  @override
  Widget build(BuildContext context) => KeepTyped(typed: () => _typed, child: Scaffold(
        appBar: AppBar(title: Text(_old == null ? 'كارت لاعب جديد' : 'تعديل الكارت')),
        body: Form(
          key: _form,
          onChanged: () => _typed = true,
          child: Screen(
            bottom: ActionButton('احفظ الكارت', _save),
            children: [
              if (_old?.status == 'published')
                const Note('أي تعديل بيرجّع الكارت للمراجع قبل ما يظهر تاني.'),
              Box(title: 'اللاعب', children: [
                const Text('الاسم الأول بس. اسم العيلة ما بيتكتبش.'),
                Text('اللي بتكتبه بيتحفظ عندنا، ومفيش مدرب بيشوفه غير لما توافق على العرض والمراجع يراجعه. تقدر تمسحه في أي وقت.',
                    style: context.text.bodySmall),
                _field('first_name', 'الاسم الأول', max: 40, needed: true),
                PickField(
                    label: 'تاريخ الميلاد',
                    value: _birth == null ? null : shortDate(_birth!),
                    empty: 'اختار التاريخ',
                    icon: Icons.calendar_today_outlined,
                    onTap: _pickBirth,
                    error: _tried && _birth == null ? 'اختار تاريخ الميلاد' : null),
                Text('المدرب بيشوف السن بس، مش تاريخ الميلاد.', style: context.text.bodySmall),
                Pick(label: 'الفئة', options: categories, value: _category, onChanged: (v) => setState(() => _category = v), error: _tried && _category == null ? 'اختار بنين ولا بنات' : null),
              ]),
              Box(title: 'المركز', children: [
                Text('دوس على مكانه في الملعب', style: context.text.bodySmall),
                CourtPicker(
                    value: _position,
                    onChanged: (v) => setState(() {
                          _position = v;
                        })),
                if (_tried && _position == null) const Problem('اختار المركز على الملعب'),
                Pick(
                    label: 'مركز تاني',
                    optional: true,
                    options: {...positions}..remove(_position),
                    value: _second,
                    onChanged: (v) => setState(() => _second = v)),
              ]),
              Box(title: 'الجسم', children: [
                if (!_heightUnknown)
                  Labeled('الطول بالسنتي',
                      child: TextFormField(
                    controller: _text['height'],
                    keyboardType: TextInputType.number,
                    style: head(24, context.look.ink),
                    decoration: const InputDecoration(helperText: 'قيسه النهارده من غير جزمة'),
                    validator: (v) {
                      final n = int.tryParse(latinDigits(v!.trim()));
                      return n == null || n < 100 || n > 240 ? 'اكتب الطول بالسنتي، من ١٠٠ لـ ٢٤٠' : null;
                    },
                  )),
                Tick('مش عارف الطول', on: _heightUnknown, onChanged: (v) => setState(() => _heightUnknown = v)),
                Pick(label: 'الإيد الأساسية', optional: true, options: hands, value: _hand, onChanged: (v) => setState(() => _hand = v)),
              ]),
              Box(title: 'اللعب', children: [
                _field('experience', 'لعب فين وفي أنهي مواسم', hint: 'مثال: أكاديمية موسمين', max: 500, lines: 2, needed: true),
                Pick(
                    label: 'القيد في الاتحاد',
                    options: registrations,
                    value: _registration,
                    onChanged: (v) => setState(() => _registration = v),
                    error: _tried && _registration == null ? 'اختار حالة القيد' : null),
                _field('strength1', 'أقوى حاجة عنده'),
                _field('strength2', 'تاني أقوى حاجة'),
                _field('improving', 'حاجة بيشتغل على تحسينها', max: 200),
                _field('stats', 'إحصائيات (اختياري)', hint: 'الرقم والموسم ومين حسبه', max: 500),
                Pick(label: 'المعلومات دي من', options: sources, value: _source, onChanged: (v) => setState(() => _source = v)),
              ]),
              Box(title: 'المكان والمواعيد', children: [
                Labeled('المحافظة',
                    child: DropdownButtonFormField<String>(
                  initialValue: governorates.contains(_governorate) ? _governorate : null,
                  isExpanded: true,
                  hint: const Text('اختار المحافظة'),
                  items: [for (final g in governorates) DropdownMenuItem(value: g, child: Text(g))],
                  onChanged: (v) => _governorate = v,
                  validator: (v) => v == null ? 'اختار المحافظة' : null,
                )),
                _field('travel', 'يقدر يسافر لحد فين', max: 200),
                Text('الأيام المناسبة للتمرينة', style: context.text.titleSmall),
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
