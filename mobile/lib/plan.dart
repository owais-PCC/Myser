import 'api/exports.dart';
import 'dates.dart';

/// What the app says about plans. It shows no prices and no way to buy: the
/// stores forbid selling outside their own payments (ADR-042).
String planLine(MyPlan plan) {
  final until = plan.endsAt == null ? '' : showDate(isoDate(plan.endsAt!.toLocal()));
  final name = switch (plan.plan) { MyPlanPlan.home => 'Home', MyPlanPlan.solo => 'Solo', MyPlanPlan.business => 'Business', _ => 'Your' };
  return switch (plan.status) {
    PlanStatus.super2 => 'Super user. You don’t need a plan.',
    PlanStatus.trial => 'Free month, until $until. Everything is included.',
    PlanStatus.paid when plan.card?.renews ?? false => '$name plan, renews on $until.',
    PlanStatus.paid => '$name plan, paid until $until.',
    PlanStatus.late2 when plan.card != null => 'The last card payment failed. You can add and change things until $until.',
    PlanStatus.late2 => '$name plan, no longer paid. You can add and change things until $until.',
    PlanStatus.ended when plan.plan == null => 'Your free month is over.',
    PlanStatus.ended => '$name plan, ended.',
    _ => 'No plan yet.',
  };
}

/// Why nothing can be added to these books, or that this will soon be so.
String? planNotice(MyPlan plan, Entity books, {DateTime? now}) {
  final owner = books.role == Role.owner;
  if (books.viewOnly == EntityViewOnly.people) return 'The plan of these books has room for fewer people, so you can only view them.';
  if (books.viewOnly != null) {
    if (!owner) return 'You can only view these books for now. An owner needs a plan that covers them.';
    final ended = plan.status == PlanStatus.ended || plan.status == PlanStatus.none;
    return '${ended ? planLine(plan) : 'Your plan doesn’t cover these books.'} You can still see everything, but not add or change it.';
  }
  final runsOut = plan.status == PlanStatus.trial || (plan.status == PlanStatus.paid && !(plan.card?.renews ?? false));
  final soon = plan.endsAt != null && plan.endsAt!.difference(now ?? DateTime.now()).inDays < 7;
  return owner && (plan.status == PlanStatus.late2 || (runsOut && soon)) ? planLine(plan) : null;
}
