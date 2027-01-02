import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../currencies.dart';
import '../data.dart';
import '../forms.dart';
import '../motion.dart';
import '../widgets.dart';
import 'plans.dart';

/// Countries offered, with the currency and first month of the financial year each suggests. Same as on the web.
const _countries = [
  ('PK', 'Pakistan', 'PKR', 7), ('AU', 'Australia', 'AUD', 7), ('CA', 'Canada', 'CAD', 1), ('FR', 'France', 'EUR', 1), //
  ('DE', 'Germany', 'EUR', 1), ('IN', 'India', 'INR', 4), ('IE', 'Ireland', 'EUR', 1), ('NZ', 'New Zealand', 'NZD', 4),
  ('SA', 'Saudi Arabia', 'SAR', 1), ('AE', 'United Arab Emirates', 'AED', 1), ('GB', 'United Kingdom', 'GBP', 4), ('US', 'United States', 'USD', 1),
];
/// Sets up books: the first ones after signing up, or more later.
class NewBooksScreen extends ConsumerStatefulWidget {
  const NewBooksScreen({super.key, required this.first});
  final bool first;

  @override
  ConsumerState<NewBooksScreen> createState() => _NewBooksScreenState();
}

class _NewBooksScreenState extends ConsumerState<NewBooksScreen> {
  final _name = TextEditingController();
  final _key = newKey();
  late var _kind = widget.first && const [MyPlanPlan.solo, MyPlanPlan.business].contains(ref.read(meProvider).value?.plan.plan) ? EntityCreateKind.business : EntityCreateKind.personal;
  var _country = _countries.first;
  late var _currency = _country.$3;
  String _zone = 'UTC';
  bool _busy = false;
  bool _missing = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    unawaited(_guess());
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _guess() async {
    try {
      _zone = (await FlutterTimezone.getLocalTimezone()).identifier;
    } on PlatformException {
      return; // Can be changed in the settings on the website.
    }
    final code = switch (_zone) { 'Asia/Karachi' => 'PK', _ when _zone.startsWith('Australia/') => 'AU', _ => Intl.getCurrentLocale().split('_').last };
    final match = _countries.where((c) => c.$1 == code).firstOrNull;
    if (!mounted || match == null) return;
    setState(() {
      _country = match;
      _currency = match.$3;
    });
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    setState(() => _missing = name.isEmpty && _kind == EntityCreateKind.business);
    if (_missing) return;
    setState(() {
        _busy = true;
        _error = null;
      });
    try {
      await ref.read(booksProvider.notifier).create(EntityCreate(
        kind: _kind, name: name.isEmpty ? 'Personal' : name, country: _country.$1, baseCurrency: Currency(_currency), timezone: _zone, fiscalYearStartMonth: _country.$4,
      ), _key);
      if (mounted && !widget.first) Navigator.pop(context);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = error;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = ref.watch(meProvider).value;
    final trial = me?.plan.status == PlanStatus.trial;
    // The Home plan has no business books. Someone who wants them changes the plan first.
    final onlyPersonal = widget.first && trial && me?.plan.plan == MyPlanPlan.home;
    if (onlyPersonal) _kind = EntityCreateKind.personal;
    final personal = _kind == EntityCreateKind.personal;
    return Scaffold(
      appBar: AppBar(title: widget.first ? null : const Text('New books'), actions: [
        if (widget.first) TextButton(onPressed: ref.read(sessionProvider.notifier).signOut, child: const Text('Sign out')),
      ]),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Narrow(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 16, children: [
              if (widget.first) Text('Welcome, ${me?.name.split(' ').first ?? ''}', style: Theme.of(context).textTheme.headlineMedium),
              Text(widget.first ? 'First, a few words about you. Then we set up your books together.' : 'Kept separate from your others.'),
              if (!onlyPersonal) Toggle(options: {EntityCreateKind.personal: 'Personal', EntityCreateKind.business: 'Business'}, value: _kind, onChanged: (k) => setState(() => _kind = k)),
              TextField(
                controller: _name, maxLength: 100, textCapitalization: TextCapitalization.words,
                decoration: InputDecoration(labelText: 'Name', hintText: personal ? 'Personal' : 'Your business name', counterText: '', errorText: _missing ? 'Enter a name' : null),
              ),
              Chooser('Country', options: [for (final c in _countries) option(c, c.$2)], value: _country, onChanged: (c) => setState(() {
                _country = c;
                _currency = c.$3;
              })),
              Chooser('Currency', options: currencyOptions, value: _currency, onChanged: (c) => setState(() => _currency = c), help: 'Used for all totals. You can still add accounts in other currencies.'),
              Failure(_error),
              BusyButton(busy: _busy, onPressed: _save, child: Text(widget.first ? 'Continue' : 'Create')),
              if (widget.first && trial) TextButton(onPressed: () => openPage<void>(context, const PlansScreen(first: false)), child: const Text('Change plan')),
            ]),
          ),
        ),
      ),
    );
  }
}
