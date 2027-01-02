import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../forms.dart';
import '../motion.dart';
import '../plan.dart';
import '../theme.dart';
import '../widgets.dart';

/// The plan to try for the free month: right after signing up, or to change it while it runs.
/// No prices and no way to pay, because the stores forbid it (ADR-042, ADR-048).
class PlansScreen extends ConsumerStatefulWidget {
  const PlansScreen({super.key, required this.first});
  final bool first;

  @override
  ConsumerState<PlansScreen> createState() => _PlansScreenState();
}

class _PlansScreenState extends ConsumerState<PlansScreen> with Working {
  /// The plan whose button was pressed.
  PlanId? _asked;

  Future<void> _start(PlanId plan, String name) async {
    setState(() => _asked = plan);
    final ok = await work(() => ref.read(apiProvider).plan.chooseTrialPlan(body: ChooseTrialPlanRequest(plan: plan)));
    if (!ok || !mounted) return;
    unawaited(HapticFeedback.mediumImpact());
    ref.invalidate(meProvider);
    if (!widget.first) done('You’re now trying $name');
  }

  @override
  Widget build(BuildContext context) {
    final me = ref.watch(meProvider).value;
    final now = me?.plan.plan?.toJson();
    // White text on the light, whatever the phone is set to.
    return Theme(
      data: theme(Brightness.dark),
      child: Builder(builder: (context) {
        final text = Theme.of(context).textTheme;
        final quiet = TextStyle(color: Colors.white.withValues(alpha: 0.8));
        return AnnotatedRegion(
          value: SystemUiOverlayStyle.light,
          child: Scaffold(
            body: LivingLight(
              Mood.forest,
              child: SafeArea(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                  child: Narrow(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
                      Align(
                        alignment: widget.first ? Alignment.centerRight : Alignment.centerLeft,
                        child: widget.first ? TextButton(onPressed: ref.read(sessionProvider.notifier).signOut, child: const Text('Sign out')) : const BackButton(),
                      ),
                      Enter(child: Semantics(header: true, child: Text(widget.first ? 'Choose a plan to try' : 'Change your plan', style: text.displaySmall))),
                      Enter(order: 1, child: Text(
                        widget.first ? 'Your first month is free. No card, nothing to pay, and nothing is charged when it ends.' : 'You can change as often as you like during your free month. It doesn’t end later or sooner.',
                        style: text.bodyLarge?.merge(quiet),
                      )),
                      for (final (i, p) in plans.indexed)
                        Enter(
                          order: 3 + i * 2,
                          child: Container(
                            padding: const EdgeInsets.all(20),
                            decoration: BoxDecoration(color: const Color(0xff07261e).withValues(alpha: 0.72), borderRadius: BorderRadius.circular(28), border: Border.all(color: Colors.white.withValues(alpha: p.id.toJson() == now ? 0.7 : 0.14))),
                            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                              Semantics(header: true, child: Text(p.name, style: text.headlineSmall)),
                              Text(p.text, style: quiet),
                              const SizedBox(height: 14),
                              for (final line in p.includes)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 7),
                                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
                                    const Padding(padding: EdgeInsets.only(top: 1), child: Icon(Icons.check_rounded, size: 18, color: Color(0xffa9ecd0))),
                                    Expanded(child: Text(line)),
                                  ]),
                                ),
                              const SizedBox(height: 10),
                              if (_asked == p.id) Padding(padding: const EdgeInsets.only(bottom: 10), child: Failure(error)),
                              if (p.id.toJson() == now)
                                Padding(padding: const EdgeInsets.symmetric(vertical: 14), child: Text('Your plan now', textAlign: TextAlign.center, style: text.titleMedium))
                              else
                                Semantics(
                                  label: widget.first ? 'Start free month with ${p.name}' : 'Change to ${p.name}', button: true, excludeSemantics: true, onTap: busy ? null : () => _start(p.id, p.name),
                                  child: Theme(
                                    data: Theme.of(context).copyWith(filledButtonTheme: FilledButtonThemeData(style: Theme.of(context).filledButtonTheme.style?.copyWith(backgroundColor: const WidgetStatePropertyAll(Colors.white), foregroundColor: const WidgetStatePropertyAll(Color(0xff0b3b2c))))),
                                    child: BusyButton(busy: busy && _asked == p.id, onPressed: busy ? null : () => _start(p.id, p.name), child: Text(widget.first ? 'Start free month' : 'Change to ${p.name}')),
                                  ),
                                ),
                            ]),
                          ),
                        ),
                      if (widget.first) Enter(order: 9, child: Text('You can change your plan at any time during the month. Were you invited to someone’s books? Then you don’t need a plan: open the link in your invitation.', style: quiet, textAlign: TextAlign.center)),
                    ]),
                  ),
                ),
              ),
            ),
          ),
        );
      }),
    );
  }
}
