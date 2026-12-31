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
