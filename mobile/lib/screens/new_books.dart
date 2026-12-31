import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../widgets.dart';

/// Countries offered, with the currency and first month of the financial year each suggests. Same as on the web.
const _countries = [
  ('PK', 'Pakistan', 'PKR', 7), ('AU', 'Australia', 'AUD', 7), ('CA', 'Canada', 'CAD', 1), ('FR', 'France', 'EUR', 1), //
  ('DE', 'Germany', 'EUR', 1), ('IN', 'India', 'INR', 4), ('IE', 'Ireland', 'EUR', 1), ('NZ', 'New Zealand', 'NZD', 4),
  ('SA', 'Saudi Arabia', 'SAR', 1), ('AE', 'United Arab Emirates', 'AED', 1), ('GB', 'United Kingdom', 'GBP', 4), ('US', 'United States', 'USD', 1),
];
const _currencies = {
  'PKR': 'Pakistani rupee', 'AUD': 'Australian dollar', 'USD': 'US dollar', 'EUR': 'Euro', 'GBP': 'British pound', //
  'AED': 'UAE dirham', 'SAR': 'Saudi riyal', 'INR': 'Indian rupee', 'CAD': 'Canadian dollar', 'NZD': 'New Zealand dollar',
};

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
  var _kind = EntityCreateKind.personal;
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
    if (mounted && match != null) setState(() {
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
      if (mounted) setState(() {
        _busy = false;
        _error = error;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final personal = _kind == EntityCreateKind.personal;
    final me = ref.watch(meProvider).value;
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
              Text(widget.first ? 'Set up your books. You can add more later.' : 'Kept separate from your others.'),
              SegmentedButton(
                segments: const [ButtonSegment(value: EntityCreateKind.personal, label: Text('Personal')), ButtonSegment(value: EntityCreateKind.business, label: Text('Business'))],
                selected: {_kind}, showSelectedIcon: false, onSelectionChanged: (s) => setState(() => _kind = s.first),
              ),
              TextField(
                controller: _name, maxLength: 100, textCapitalization: TextCapitalization.words,
                decoration: InputDecoration(labelText: 'Name', hintText: personal ? 'Personal' : 'Your business name', counterText: '', errorText: _missing ? 'Enter a name' : null),
              ),
              DropdownButtonFormField(
                key: ValueKey('country ${_country.$1}'), initialValue: _country, decoration: const InputDecoration(labelText: 'Country'), isExpanded: true,
                items: [for (final c in _countries) DropdownMenuItem(value: c, child: Text(c.$2))],
                onChanged: (c) => setState(() {
        _country = c!;
        _currency = c.$3;
      }),
              ),
              DropdownButtonFormField(
                key: ValueKey('currency $_currency'), initialValue: _currency, isExpanded: true,
                decoration: const InputDecoration(labelText: 'Currency', helperText: 'Used for all totals. You can still add accounts in other currencies.', helperMaxLines: 2),
                items: [for (final c in _currencies.entries) DropdownMenuItem(value: c.key, child: Text('${c.key} · ${c.value}', overflow: TextOverflow.ellipsis))],
                onChanged: (c) => setState(() => _currency = c!),
              ),
              Failure(_error),
              BusyButton(busy: _busy, onPressed: _save, child: Text(widget.first ? 'Start' : 'Create')),
            ]),
          ),
        ),
      ),
    );
  }
}
