import 'dart:async';
import 'dart:convert';
import 'dart:io' show File;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:share_plus/share_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'local_notify.dart';

const String kAppName = 'Mcamara';
const String kCreator = 'Créé par Mcamara';
const List<String> kCurrencies = ['FG', 'FCA', 'USD', 'EUR'];
const List<String> kSubjects = [
  'Maths', 'Français', 'Anglais', 'Histoire-Géo', 'SVT', 'Physique',
  'Chimie', 'Informatique', 'EPS', 'Philosophie', 'Autre',
];

/// Free exchange rates (open.er-api.com) with a safe offline fallback.
const Map<String, double> kFallbackRates = {
  'USD': 1.0, 'EUR': 0.92, 'FG': 8600.0, 'FCA': 600.0,
};

class MoneyEntry {
  MoneyEntry({required this.id, required this.label, required this.amount, required this.currency, required this.date});
  final String id;
  String label;
  double amount;
  String currency;
  final DateTime date;

  Map<String, dynamic> toJson() => {'id': id, 'label': label, 'amount': amount, 'currency': currency, 'date': date.toIso8601String()};
  static MoneyEntry fromJson(Map<String, dynamic> j) => MoneyEntry(
        id: j['id'] as String,
        label: j['label'] as String,
        amount: (j['amount'] as num).toDouble(),
        currency: j['currency'] as String,
        date: DateTime.parse(j['date'] as String),
      );
}

class Objective {
  Objective({required this.id, required this.name, required this.target, required this.currency, required this.deadline, required this.saved});
  final String id;
  String name;
  double target;
  double saved;
  String currency;
  final DateTime deadline;

  int get daysLeft => deadline.difference(DateTime.now()).inDays;
  double get progress => target <= 0 ? 0 : (saved / target).clamp(0.0, 1.0);

  Map<String, dynamic> toJson() => {'id': id, 'name': name, 'target': target, 'saved': saved, 'currency': currency, 'deadline': deadline.toIso8601String()};
  static Objective fromJson(Map<String, dynamic> j) => Objective(
        id: j['id'] as String,
        name: j['name'] as String,
        target: (j['target'] as num).toDouble(),
        saved: (j['saved'] as num? ?? 0).toDouble(),
        currency: j['currency'] as String,
        deadline: DateTime.parse(j['deadline'] as String),
      );
}

class ScheduleItem {
  ScheduleItem({
    required this.id,
    required this.date,
    required this.time,
    required this.subject,
    required this.teacher,
    required this.place,
    required this.organization,
    required this.company,
    required this.activity,
    required this.event,
    required this.alarm,
  });
  final String id;
  final DateTime date;
  final String time;
  final String subject;
  final String teacher;
  final String place;
  final String organization;
  final String company;
  final String activity;
  final String event;
  final bool alarm;

  Map<String, dynamic> toJson() => {
        'id': id, 'date': date.toIso8601String(), 'time': time, 'subject': subject,
        'teacher': teacher, 'place': place, 'organization': organization,
        'company': company, 'activity': activity, 'event': event, 'alarm': alarm,
      };

  static ScheduleItem fromJson(Map<String, dynamic> j) => ScheduleItem(
        id: j['id'] as String,
        date: DateTime.parse(j['date'] as String),
        time: j['time'] as String,
        subject: j['subject'] as String? ?? '',
        teacher: j['teacher'] as String? ?? '',
        place: j['place'] as String? ?? '',
        organization: j['organization'] as String? ?? '',
        company: j['company'] as String? ?? '',
        activity: j['activity'] as String? ?? '',
        event: j['event'] as String? ?? '',
        alarm: j['alarm'] as bool? ?? false,
      );
}

enum LessonStatus { pasAJour, aJour, fini }

class Lesson {
  Lesson({required this.id, required this.subject, required this.photoPath, required this.status, required this.date});
  final String id;
  final String subject;
  final String photoPath;
  LessonStatus status;
  final DateTime date;

  Map<String, dynamic> toJson() => {'id': id, 'subject': subject, 'photoPath': photoPath, 'status': status.index, 'date': date.toIso8601String()};
  static Lesson fromJson(Map<String, dynamic> j) => Lesson(
        id: j['id'] as String,
        subject: j['subject'] as String,
        photoPath: j['photoPath'] as String,
        status: LessonStatus.values[j['status'] as int? ?? 0],
        date: DateTime.parse(j['date'] as String),
      );
}

class Store extends ChangeNotifier {
  Store(this._prefs);

  final SharedPreferences _prefs;
  List<MoneyEntry> entries = [];
  List<Objective> objectives = [];
  List<ScheduleItem> schedule = [];
  List<Lesson> lessons = [];
  bool remindersEnabled = true;
  bool weekly = false;
  int reminderHour = 20;

  Future<void> load() async {
    entries = _loadList('mcamara_entries', MoneyEntry.fromJson);
    objectives = _loadList('mcamara_objectives', Objective.fromJson);
    schedule = _loadList('mcamara_schedule', ScheduleItem.fromJson);
    lessons = _loadList('mcamara_lessons', Lesson.fromJson);
    remindersEnabled = _prefs.getBool('mcamara_reminders') ?? true;
    weekly = _prefs.getBool('mcamara_weekly') ?? false;
    reminderHour = _prefs.getInt('mcamara_hour') ?? 20;
  }

  List<T> _loadList<T>(String key, T Function(Map<String, dynamic>) fromJson) {
    final raw = _prefs.getString(key);
    if (raw == null || raw.isEmpty) return [];
    try {
      final list = (jsonDecode(raw) as List).cast<Map<String, dynamic>>();
      return list.map(fromJson).toList();
    } on FormatException {
      return [];
    }
  }

  Future<void> _save(String key, List<Map<String, dynamic>> data) async {
    await _prefs.setString(key, jsonEncode(data));
    notifyListeners();
  }

  Future<void> addEntry(MoneyEntry e) async {
    entries.insert(0, e);
    await _save('mcamara_entries', entries.map((e) => e.toJson()).toList());
  }

  Future<void> removeEntry(String id) async {
    entries.removeWhere((e) => e.id == id);
    await _save('mcamara_entries', entries.map((e) => e.toJson()).toList());
  }

  double totalFor(String currency) =>
      entries.where((e) => e.currency == currency).fold(0, (sum, e) => sum + e.amount);

  Future<void> addObjective(Objective o) async {
    objectives.insert(0, o);
    await _save('mcamara_objectives', objectives.map((o) => o.toJson()).toList());
  }

  Future<void> removeObjective(String id) async {
    objectives.removeWhere((o) => o.id == id);
    await _save('mcamara_objectives', objectives.map((o) => o.toJson()).toList());
  }

  Future<void> contribute(String id, double amount) async {
    for (final o in objectives) {
      if (o.id == id) o.saved += amount;
    }
    await _save('mcamara_objectives', objectives.map((o) => o.toJson()).toList());
  }

  Future<void> addSchedule(ScheduleItem s) async {
    schedule.insert(0, s);
    await _save('mcamara_schedule', schedule.map((s) => s.toJson()).toList());
  }

  Future<void> removeSchedule(String id) async {
    schedule.removeWhere((s) => s.id == id);
    await _save('mcamara_schedule', schedule.map((s) => s.toJson()).toList());
  }

  Future<void> addLesson(Lesson l) async {
    lessons.insert(0, l);
    await _save('mcamara_lessons', lessons.map((l) => l.toJson()).toList());
  }

  Future<void> updateLesson(String id, LessonStatus status) async {
    for (final l in lessons) {
      if (l.id == id) l.status = status;
    }
    await _save('mcamara_lessons', lessons.map((l) => l.toJson()).toList());
  }

  Future<void> removeLesson(String id) async {
    lessons.removeWhere((l) => l.id == id);
    await _save('mcamara_lessons', lessons.map((l) => l.toJson()).toList());
  }

  Future<void> setReminderSettings({bool? enabled, bool? isWeekly, int? hour}) async {
    remindersEnabled = enabled ?? remindersEnabled;
    weekly = isWeekly ?? weekly;
    reminderHour = hour ?? reminderHour;
    await _prefs.setBool('mcamara_reminders', remindersEnabled);
    await _prefs.setBool('mcamara_weekly', weekly);
    await _prefs.setInt('mcamara_hour', reminderHour);
    notifyListeners();
  }
}

class AppMessage {
  static String daily(Store store) {
    final ideas = <String>[
      'Objectif le plus proche : ${store.objectives.isEmpty ? 'aucun objectif pour le moment' : store.objectives.first.name} '
          '(${store.objectives.isEmpty ? '' : '${store.objectives.first.daysLeft} jours restants'}).',
      'Solde FG : ${store.totalFor('FG')} — Solde FCA : ${store.totalFor('FCA')}.',
      '${store.lessons.where((l) => l.status == LessonStatus.pasAJour).length} leçon(s) non à jour à photographier aujourd\'hui.',
      '${store.schedule.length} activité(s) dans ton emploi du temps. Consulte-les !',
      'Petit geste du jour : ajoute une écriture pour garder ta caisse claire.',
    ];
    ideas.shuffle();
    return ideas.first;
  }
}

class CountryInfo {
  CountryInfo({required this.country, required this.flag, required this.currency});
  final String country;
  final String flag;
  final String currency;
}

class McamaraServices {
  static const _geoUrl = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
  static const _ratesUrl = 'https://open.er-api.com/v6/latest/USD';

  Future<CountryInfo?> detectCountry() async {
    try {
      final permission = await Geolocator.checkPermission();
      var ok = permission == LocationPermission.whileInUse || permission == LocationPermission.always;
      if (!ok) {
        ok = await Geolocator.requestPermission() == LocationPermission.whileInUse ||
            await Geolocator.requestPermission() == LocationPermission.always;
      }
      if (!ok) return null;
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.low),
      ).timeout(const Duration(seconds: 20));
      final uri = Uri.parse('$_geoUrl?latitude=${pos.latitude}&longitude=${pos.longitude}&localityLanguage=fr');
      final resp = await http.get(uri).timeout(const Duration(seconds: 15));
      if (resp.statusCode != 200) return null;
      final data = jsonDecode(resp.body) as Map<String, dynamic>;
      final country = data['countryName'] as String? ?? '';
      final code = data['countryCode'] as String? ?? '';
      return CountryInfo(
        country: country,
        flag: code.length == 2
            ? String.fromCharCode(code.codeUnitAt(0) + 127397) + String.fromCharCode(code.codeUnitAt(1) + 127397)
            : '',
        currency: code == 'GN' ? 'FG' : (code == 'CI' ? 'FCA' : ''),
      );
    } on Exception {
      return null;
    }
  }

  Future<Map<String, double>> rates() async {
    try {
      final resp = await http.get(Uri.parse(_ratesUrl)).timeout(const Duration(seconds: 15));
      if (resp.statusCode == 200) {
        final data = jsonDecode(resp.body) as Map<String, dynamic>;
        final rates = data['rates'] as Map<String, dynamic>?;
        if (rates != null) {
          return {
            'USD': 1.0,
            'EUR': (rates['EUR'] as num?)?.toDouble() ?? kFallbackRates['EUR']!,
            'FG': (rates['GNF'] as num?)?.toDouble() ?? kFallbackRates['FG']!,
            'FCA': (rates['XAF'] as num?)?.toDouble() ?? kFallbackRates['FCA']!,
          };
        }
      }
    } on Exception {
      // offline fallback below
    }
    return kFallbackRates;
  }

  double convert(double amount, String from, String to, Map<String, double> rates) {
    final usd = amount / (rates[from] ?? 1);
    return usd * (rates[to] ?? 1);
  }
}

class McamaraApp extends StatelessWidget {
  const McamaraApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: kAppName,
      theme: ThemeData(colorSchemeSeed: const Color(0xFF0B7A4B), useMaterial3: true),
      home: const HomePage(),
    );
  }
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  late Store _store;
  late McamaraServices _services;
  Map<String, double> _rates = kFallbackRates;
  CountryInfo? _country;
  bool _loaded = false;
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    _services = McamaraServices();
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    final prefs = await SharedPreferences.getInstance();
    _store = Store(prefs);
    await _store.load();
    _rates = await _services.rates();
    _country = await _services.detectCountry();
    await notifyInit();
    await notifyRequestPermission();
    await _rescheduleReminders();
    if (mounted) setState(() => _loaded = true);
  }

  Future<void> _rescheduleReminders() async {
    await notifyCancelAll();
    if (!_store.remindersEnabled) return;
    final body = AppMessage.daily(_store);
    if (_store.weekly) {
      await notifyScheduleWeekly(1, kAppName, body, DateTime.monday, _store.reminderHour, 0);
    } else {
      await notifyScheduleDaily(1, kAppName, body, _store.reminderHour, 0);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_loaded) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final pages = [
      BankTab(store: _store, services: _services, rates: _rates, country: _country),
      TasksTab(store: _store),
      ObjectivesTab(store: _store, onSaved: _rescheduleReminders),
      ScheduleTab(store: _store),
      LessonsTab(store: _store),
      SettingsTab(store: _store, onReminders: _rescheduleReminders),
    ];
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(_tabTitle(_tab), style: const TextStyle(fontSize: 18)),
            Text(_country == null
                ? kCreator
                : '${_country!.flag} ${_country!.country} — $kCreator', style: const TextStyle(fontSize: 11)),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Partager Mcamara',
            icon: const Icon(Icons.share),
            onPressed: () => Share.share(
              'Découvrez $kAppName : banque locale multi-devises (FG, FCA), objectifs, '
              'emploi du temps et leçons en photo. $kCreator',
            ),
          ),
        ],
      ),
      body: pages[_tab],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.account_balance), label: 'Banque'),
          NavigationDestination(icon: Icon(Icons.checklist), label: 'Tâches'),
          NavigationDestination(icon: Icon(Icons.flag), label: 'Objectifs'),
          NavigationDestination(icon: Icon(Icons.schedule), label: 'Emploi'),
          NavigationDestination(icon: Icon(Icons.photo_camera), label: 'Leçons'),
          NavigationDestination(icon: Icon(Icons.settings), label: 'Réglages'),
        ],
      ),
    );
  }

  String _tabTitle(int i) => const ['Ma caisse', 'Mes tâches', 'Mes objectifs', 'Emploi du temps', 'Mes leçons', 'Réglages'][i];
}

String _fmt(double v) => NumberFormat.decimalPattern('fr').format(v);

class BankTab extends StatelessWidget {
  const BankTab({super.key, required this.store, required this.services, required this.rates, required this.country});
  final Store store;
  final McamaraServices services;
  final Map<String, double> rates;
  final CountryInfo? country;

  Future<void> _add(BuildContext context) async {
    final label = TextEditingController();
    final amount = TextEditingController();
    var currency = 'FG';
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(ctx).viewInsets.bottom + 16),
        child: StatefulBuilder(
          builder: (ctx, setSheet) => Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: label, decoration: const InputDecoration(labelText: 'Libellé (ex : wifi)')),
              TextField(controller: amount, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Montant (ex : 100034)')),
              DropdownButtonFormField<String>(
                initialValue: currency,
                decoration: const InputDecoration(labelText: 'Devise'),
                items: kCurrencies.map((c) => DropdownMenuItem(value: c, child: Text(c))).toList(),
                onChanged: (v) => setSheet(() => currency = v ?? 'FG'),
              ),
              const SizedBox(height: 12),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Enregistrer')),
            ],
          ),
        ),
      ),
    );
    final value = double.tryParse(amount.text.replaceAll(',', '.')) ?? 0;
    if (ok == true && label.text.trim().isNotEmpty && value > 0) {
      await store.addEntry(MoneyEntry(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        label: label.text.trim(),
        amount: value,
        currency: currency,
        date: DateTime.now(),
      ));
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (country != null)
          Card(
            child: ListTile(
              leading: Text(country!.flag, style: const TextStyle(fontSize: 28)),
              title: Text('Vous êtes en ${country!.country}'),
              subtitle: Text(country!.currency.isEmpty ? 'Devise locale détectée automatiquement' : 'Devise conseillée : ${country!.currency}'),
            ),
          ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Solde par devise', style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 12,
                  children: [for (final c in kCurrencies) Chip(label: Text('$c ${_fmt(store.totalFor(c))}'))],
                ),
                const SizedBox(height: 8),
                Text(
                  'FG en FCA : ${_fmt(services.convert(store.totalFor('FG'), 'FG', 'FCA', rates))} — '
                  'FCA en FG : ${_fmt(services.convert(store.totalFor('FCA'), 'FCA', 'FG', rates))}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ),
          ),
        ),
        FilledButton.icon(onPressed: () => _add(context), icon: const Icon(Icons.add), label: const Text('Nouvelle écriture / tâche')),
        const SizedBox(height: 8),
        for (final e in store.entries)
          Card(
            child: ListTile(
              title: Text(e.label),
              subtitle: Text(DateFormat('dd/MM/yyyy à HH:mm', 'fr').format(e.date)),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text('${e.currency} ${_fmt(e.amount)}', style: const TextStyle(fontWeight: FontWeight.bold)),
                  IconButton(
                    icon: const Icon(Icons.delete_outline),
                    onPressed: () => store.removeEntry(e.id),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class TasksTab extends StatelessWidget {
  const TasksTab({super.key, required this.store});
  final Store store;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text('Une tâche est une écriture avec un montant — ex : wifi = 100034 FG.'),
        const SizedBox(height: 8),
        if (store.entries.isEmpty) const Text('Aucune tâche. Va dans « Banque » pour en créer.'),
        for (final e in store.entries)
          CheckboxListTile(
            value: false,
            onChanged: (_) => store.removeEntry(e.id),
            title: Text(e.label),
            subtitle: Text('${e.currency} ${_fmt(e.amount)}'),
          ),
      ],
    );
  }
}

class ObjectivesTab extends StatefulWidget {
  const ObjectivesTab({super.key, required this.store, required this.onSaved});
  final Store store;
  final Future<void> Function() onSaved;

  @override
  State<ObjectivesTab> createState() => _ObjectivesTabState();
}

class _ObjectivesTabState extends State<ObjectivesTab> {
  Future<void> _add() async {
    final name = TextEditingController();
    final target = TextEditingController();
    var currency = 'FG';
    DateTime deadline = DateTime.now().add(const Duration(days: 30));
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(16),
        child: StatefulBuilder(
          builder: (ctx, setSheet) => Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: name, decoration: const InputDecoration(labelText: 'Objectif (ex : acheter un vélo)')),
              TextField(controller: target, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Montant cible')),
              DropdownButtonFormField<String>(
                initialValue: currency,
                items: kCurrencies.map((c) => DropdownMenuItem(value: c, child: Text(c))).toList(),
                onChanged: (v) => setSheet(() => currency = v ?? 'FG'),
                decoration: const InputDecoration(labelText: 'Devise'),
              ),
              Row(
                children: [
                  Expanded(child: Text('Échéance : ${DateFormat('dd/MM/yyyy').format(deadline)}')),
                  TextButton(
                    onPressed: () async {
                      final d = await showDatePicker(
                        context: ctx,
                        firstDate: DateTime.now(),
                        lastDate: DateTime.now().add(const Duration(days: 3650)),
                        initialDate: deadline,
                      );
                      if (d != null) setSheet(() => deadline = d);
                    },
                    child: const Text('Choisir'),
                  ),
                ],
              ),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Créer l\'objectif')),
            ],
          ),
        ),
      ),
    );
    final value = double.tryParse(target.text.replaceAll(',', '.')) ?? 0;
    if (ok == true && name.text.trim().isNotEmpty && value > 0) {
      await widget.store.addObjective(Objective(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        name: name.text.trim(),
        target: value,
        currency: currency,
        deadline: deadline,
        saved: 0,
      ));
      await widget.onSaved();
    }
  }

  Future<void> _contribute(Objective o) async {
    final controller = TextEditingController();
    final value = await showDialog<double>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Ajouter à « ${o.name} »'),
        content: TextField(controller: controller, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Montant mis de côté')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Annuler')),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, double.tryParse(controller.text.replaceAll(',', '.'))),
            child: const Text('Ajouter'),
          ),
        ],
      ),
    );
    if (value != null && value > 0) {
      await widget.store.contribute(o.id, value);
      await widget.onSaved();
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        FilledButton.icon(onPressed: _add, icon: const Icon(Icons.add), label: const Text('Nouvel objectif')),
        const SizedBox(height: 8),
        for (final o in store.objectives)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(child: Text(o.name, style: const TextStyle(fontWeight: FontWeight.bold))),
                      Text(
                        o.daysLeft < 0 ? 'échu' : '${o.daysLeft} jour(s)',
                        style: TextStyle(color: o.daysLeft < 7 ? Colors.red : Colors.green),
                      ),
                      IconButton(icon: const Icon(Icons.delete_outline), onPressed: () => store.removeObjective(o.id)),
                    ],
                  ),
                  LinearProgressIndicator(value: o.progress),
                  Text('${o.currency} ${_fmt(o.saved)} / ${_fmt(o.target)}'),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(onPressed: () => _contribute(o), child: const Text('Mettre de côté')),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class ScheduleTab extends StatelessWidget {
  const ScheduleTab({super.key, required this.store});
  final Store store;

  Future<void> _add(BuildContext context) async {
    final subject = TextEditingController();
    final teacher = TextEditingController();
    final place = TextEditingController();
    final organization = TextEditingController();
    final company = TextEditingController();
    final activity = TextEditingController();
    final event = TextEditingController();
    TimeOfDay time = const TimeOfDay(hour: 8, minute: 0);
    DateTime date = DateTime.now();
    var alarm = true;
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(ctx).viewInsets.bottom + 16),
        child: StatefulBuilder(
          builder: (ctx, setSheet) => SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: subject, decoration: const InputDecoration(labelText: 'Matière / cours')),
                TextField(controller: teacher, decoration: const InputDecoration(labelText: 'Prof / encadrant')),
                TextField(controller: place, decoration: const InputDecoration(labelText: 'École / lieu')),
                TextField(controller: organization, decoration: const InputDecoration(labelText: 'Établissement')),
                TextField(controller: company, decoration: const InputDecoration(labelText: 'Société')),
                TextField(controller: activity, decoration: const InputDecoration(labelText: 'Activité')),
                TextField(controller: event, decoration: const InputDecoration(labelText: 'Événement')),
                Row(
                  children: [
                    Expanded(
                      child: Text('Date : ${DateFormat('dd/MM/yyyy').format(date)} à ${time.format(ctx)}'),
                    ),
                    TextButton(
                      onPressed: () async {
                        final d = await showDatePicker(context: ctx, firstDate: DateTime(2020), lastDate: DateTime(2100), initialDate: date);
                        if (d != null) setSheet(() => date = d);
                      },
                      child: const Text('Date'),
                    ),
                    TextButton(
                      onPressed: () async {
                        final t = await showTimePicker(context: ctx, initialTime: time);
                        if (t != null) setSheet(() => time = t);
                      },
                      child: const Text('Heure'),
                    ),
                  ],
                ),
                SwitchListTile(title: const Text('Alarme'), value: alarm, onChanged: (v) => setSheet(() => alarm = v)),
                FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Enregistrer')),
              ],
            ),
          ),
        ),
      ),
    );
    if (ok == true) {
      final item = ScheduleItem(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        date: date,
        time: time.format(context),
        subject: subject.text.trim(),
        teacher: teacher.text.trim(),
        place: place.text.trim(),
        organization: organization.text.trim(),
        company: company.text.trim(),
        activity: activity.text.trim(),
        event: event.text.trim(),
        alarm: alarm,
      );
      await store.addSchedule(item);
      if (alarm && !kIsWeb) {
        final at = DateTime(date.year, date.month, date.day, time.hour, time.minute);
        if (at.isAfter(DateTime.now())) {
          final title = item.subject.isEmpty ? 'Rappel Mcamara' : item.subject;
          final body = [item.place, item.teacher, item.activity, item.event].where((s) => s.isNotEmpty).join(' — ');
          await notifyScheduleOnce(at.millisecondsSinceEpoch % 1000000, title, body.isEmpty ? title : body, at);
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        FilledButton.icon(onPressed: () => _add(context), icon: const Icon(Icons.add), label: const Text('Nouvelle séance / activité')),
        const SizedBox(height: 8),
        for (final s in store.schedule)
          Card(
            child: ListTile(
              leading: Icon(s.alarm ? Icons.alarm : Icons.event_note),
              title: Text([
                if (s.subject.isNotEmpty) s.subject,
                if (s.activity.isNotEmpty) s.activity,
                if (s.event.isNotEmpty) s.event,
              ].join(' · ')),
              subtitle: Text([
                DateFormat('dd/MM/yyyy', 'fr').format(s.date),
                if (s.time.isNotEmpty) s.time,
                if (s.place.isNotEmpty) s.place,
                if (s.organization.isNotEmpty) s.organization,
                if (s.company.isNotEmpty) s.company,
                if (s.teacher.isNotEmpty) 'Prof : ${s.teacher}',
              ].join(' — ')),
              trailing: IconButton(icon: const Icon(Icons.delete_outline), onPressed: () => store.removeSchedule(s.id)),
            ),
          ),
      ],
    );
  }
}

class LessonsTab extends StatefulWidget {
  const LessonsTab({super.key, required this.store});
  final Store store;

  @override
  State<LessonsTab> createState() => _LessonsTabState();
}

class _LessonsTabState extends State<LessonsTab> {
  String _selectedSubject = kSubjects.first;

  Future<void> _takePhoto() async {
    final picker = ImagePicker();
    XFile? photo;
    try {
      photo = await picker.pickImage(source: ImageSource.camera, imageQuality: 80);
    } on Exception {
      photo = await picker.pickImage(source: ImageSource.gallery, imageQuality: 80);
    }
    if (photo == null || !mounted) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('Quelle matière n\'est pas à jour ?'),
          content: DropdownButtonFormField<String>(
            initialValue: _selectedSubject,
            items: kSubjects.map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
            onChanged: (v) => setDialog(() => _selectedSubject = v ?? kSubjects.first),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Annuler')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Ajouter la leçon')),
          ],
        ),
      ),
    );
    if (ok == true) {
      await widget.store.addLesson(Lesson(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        subject: _selectedSubject,
        photoPath: photo!.path,
        status: LessonStatus.pasAJour,
        date: DateTime.now(),
      ));
    }
  }

  Future<void> _cycle(Lesson l) async {
    final next = switch (l.status) {
      LessonStatus.pasAJour => LessonStatus.aJour,
      LessonStatus.aJour => LessonStatus.fini,
      LessonStatus.fini => LessonStatus.pasAJour,
    };
    await widget.store.updateLesson(l.id, next);
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        FilledButton.icon(onPressed: _takePhoto, icon: const Icon(Icons.photo_camera), label: const Text('Photographier une leçon')),
        const SizedBox(height: 8),
        const Text('Clique une leçon pour la faire passer : non à jour → à jour → fini.'),
        const SizedBox(height: 8),
        for (final l in widget.store.lessons)
          Card(
            child: ListTile(
              leading: kIsWeb
                  ? const Icon(Icons.image)
                  : (File(l.photoPath).existsSync()
                      ? Image.file(File(l.photoPath), width: 56, height: 56, fit: BoxFit.cover)
                      : const Icon(Icons.broken_image)),
              title: Text('Matière : ${l.subject}'),
              subtitle: Text(switch (l.status) {
                LessonStatus.pasAJour => 'Non à jour',
                LessonStatus.aJour => 'À jour',
                LessonStatus.fini => 'Fini',
              }),
              onTap: () => _cycle(l),
              trailing: IconButton(icon: const Icon(Icons.delete_outline), onPressed: () => widget.store.removeLesson(l.id)),
            ),
          ),
      ],
    );
  }
}

class SettingsTab extends StatelessWidget {
  const SettingsTab({super.key, required this.store, required this.onReminders});
  final Store store;
  final Future<void> Function() onReminders;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Rappels', style: TextStyle(fontWeight: FontWeight.bold)),
                SwitchListTile(
                  title: const Text('Activer les messages du programme'),
                  value: store.remindersEnabled,
                  onChanged: (v) async {
                    await store.setReminderSettings(enabled: v);
                    await onReminders();
                  },
                ),
                SwitchListTile(
                  title: const Text('Chaque semaine (sinon chaque jour)'),
                  value: store.weekly,
                  onChanged: store.remindersEnabled
                      ? (v) async {
                          await store.setReminderSettings(isWeekly: v);
                          await onReminders();
                        }
                      : null,
                ),
                ListTile(
                  title: Text('Heure du rappel : ${store.reminderHour}h00'),
                  trailing: const Icon(Icons.access_time),
                  onTap: () async {
                    final t = await showTimePicker(
                      context: context,
                      initialTime: TimeOfDay(hour: store.reminderHour, minute: 0),
                    );
                    if (t != null) {
                      await store.setReminderSettings(hour: t.hour);
                      await onReminders();
                    }
                  },
                ),
              ],
            ),
          ),
        ),
        Card(
          child: ListTile(
            leading: const Icon(Icons.share),
            title: const Text('Partager Mcamara'),
            subtitle: const Text(kCreator),
            onTap: () => Share.share('Découvrez $kAppName ! $kCreator'),
          ),
        ),
      ],
    );
  }
}

void main() {
  runApp(const McamaraApp());
}
