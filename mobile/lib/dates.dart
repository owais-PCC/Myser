// Calendar dates are plain YYYY-MM-DD text, as in the API. A month is YYYY-MM.
import 'package:intl/intl.dart';

String isoDate(DateTime d) => DateFormat('yyyy-MM-dd', 'en_US').format(d);
String today() => isoDate(DateTime.now());
DateTime parseDate(String date) => DateTime.parse(date);

String addMonths(String month, int by) {
  final d = DateTime.parse('$month-01');
  return isoDate(DateTime(d.year, d.month + by)).substring(0, 7);
}

({String from, String to}) monthRange(String month) {
  final d = DateTime.parse('$month-01');
  return (from: '$month-01', to: isoDate(DateTime(d.year, d.month + 1, 0)));
}

String showMonth(String month) => DateFormat.yMMMM().format(DateTime.parse('$month-01'));

/// "Today", "Yesterday" or the date, with the year only when it isn't this year.
String showDay(String date) {
  final now = DateTime.now();
  if (date == isoDate(now)) return 'Today';
  if (date == isoDate(DateTime(now.year, now.month, now.day - 1))) return 'Yesterday';
  final d = DateTime.parse(date);
  return (d.year == now.year ? DateFormat.MMMEd() : DateFormat.yMMMEd()).format(d);
}

/// A date in a form or a report, always with its year.
String showDate(String date) => DateFormat.yMMMd().format(DateTime.parse(date));
String showShortMonth(String month) => DateFormat.MMM().format(DateTime.parse('$month-01'));

String addDays(String date, int days) {
  final d = DateTime.parse(date);
  return isoDate(DateTime(d.year, d.month, d.day + days));
}

typedef Period = ({String key, String label, String from, String to});

/// The periods a report can be opened for. The financial year starts in the month set for the books.
List<Period> periods(String now, int yearStart) {
  final month = now.substring(0, 7);
  Period span(String key, String label, String first, String last) => (key: key, label: label, from: '$first-01', to: monthRange(last).to);
  final thisYears = '${month.substring(0, 4)}-${'$yearStart'.padLeft(2, '0')}';
  final start = thisYears.compareTo(month) <= 0 ? thisYears : addMonths(thisYears, -12);
  return [
    span('month', 'This month', month, month),
    span('last-month', 'Last month', addMonths(month, -1), addMonths(month, -1)),
    span('3-months', 'Last 3 months', addMonths(month, -2), month),
    span('6-months', 'Last 6 months', addMonths(month, -5), month),
    span('12-months', 'Last 12 months', addMonths(month, -11), month),
    span('year', 'This financial year', start, addMonths(start, 11)),
    span('last-year', 'Last financial year', addMonths(start, -12), addMonths(start, -1)),
  ];
}
