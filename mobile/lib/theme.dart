// Material 3 with the web app's indigo (ADR-009) and the look of the phone app (ADR-030).
import 'package:material_ui/material_ui.dart';

class MoneyColors extends ThemeExtension<MoneyColors> {
  const MoneyColors({required this.moneyIn, required this.dock});
  final Color moneyIn;
  final Color dock;

  static MoneyColors of(BuildContext context) => Theme.of(context).extension<MoneyColors>()!;

  @override
  MoneyColors copyWith({Color? moneyIn, Color? dock}) => MoneyColors(moneyIn: moneyIn ?? this.moneyIn, dock: dock ?? this.dock);
  @override
  MoneyColors lerp(MoneyColors? other, double t) => other == null ? this : MoneyColors(moneyIn: Color.lerp(moneyIn, other.moneyIn, t)!, dock: Color.lerp(dock, other.dock, t)!);
}

ThemeData theme(Brightness brightness) {
  final light = brightness == Brightness.light;
  Color pick(int l, int d) => Color(0xff000000 | (light ? l : d));
  final (background, card, muted) = (pick(0xffffff, 0x0c0b14), pick(0xffffff, 0x181724), pick(0xf3f2f8, 0x1d1b2a));
  final (text, quiet, border) = (pick(0x15132b, 0xf5f4fb), pick(0x5f5c74, 0xaaa7bd), pick(0xe6e4ef, 0x2c2a3c));
  final (primary, accent, onAccent) = (pick(0x4338ca, 0x4f46e5), pick(0xeef2ff, 0x272554), pick(0x3730a3, 0xc7d2fe));
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xff4338ca), brightness: brightness).copyWith(
    primary: primary, onPrimary: Colors.white, primaryContainer: accent, onPrimaryContainer: onAccent,
    secondary: onAccent, secondaryContainer: accent, onSecondaryContainer: onAccent,
    surface: background, onSurface: text, onSurfaceVariant: quiet, outline: pick(0x8e8e97, 0x71717a), outlineVariant: border,
    surfaceContainerLowest: card, surfaceContainerLow: card, surfaceContainer: card, surfaceContainerHigh: card, surfaceContainerHighest: muted,
    surfaceTint: Colors.transparent, error: pick(0xb91c1c, 0xf87171),
  );
  final base = ThemeData(brightness: brightness, fontFamily: 'Geist').textTheme;
  TextStyle? tight(TextStyle? s, FontWeight weight, double spacing) => s?.copyWith(fontWeight: weight, letterSpacing: spacing);
  return ThemeData(
    fontFamily: 'Geist',
    textTheme: base.copyWith(
      displayLarge: tight(base.displayLarge, FontWeight.w600, -2.4), displayMedium: tight(base.displayMedium, FontWeight.w600, -1.8), displaySmall: tight(base.displaySmall, FontWeight.w600, -1.2),
      headlineLarge: tight(base.headlineLarge, FontWeight.w600, -1), headlineMedium: tight(base.headlineMedium, FontWeight.w600, -0.8), headlineSmall: tight(base.headlineSmall, FontWeight.w600, -0.5),
      titleLarge: tight(base.titleLarge, FontWeight.w600, -0.4), titleMedium: tight(base.titleMedium, FontWeight.w500, -0.1), titleSmall: tight(base.titleSmall, FontWeight.w600, 0),
      bodyLarge: tight(base.bodyLarge, FontWeight.w400, 0), bodyMedium: tight(base.bodyMedium, FontWeight.w400, 0), labelSmall: tight(base.labelSmall, FontWeight.w500, 0),
    ),
    colorScheme: scheme,
    scaffoldBackgroundColor: background,
    extensions: [MoneyColors(moneyIn: pick(0x047857, 0x34d399), dock: pick(0x15132b, 0x28263a))],
    appBarTheme: AppBarTheme(backgroundColor: Colors.transparent, scrolledUnderElevation: 0, centerTitle: false),
    cardTheme: CardThemeData(
      margin: EdgeInsets.zero, elevation: 0, color: muted, clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    ),
    dividerTheme: DividerThemeData(color: border, space: 1),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(64, 54), textStyle: const TextStyle(fontFamily: 'Geist', fontSize: 16, fontWeight: FontWeight.w600), shape: const StadiumBorder())),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(64, 50), foregroundColor: text, side: BorderSide(color: border), shape: const StadiumBorder())),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: onAccent)),
    inputDecorationTheme: InputDecorationTheme(filled: true, fillColor: muted, border: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide.none)),
    listTileTheme: ListTileThemeData(selectedColor: onAccent),
    chipTheme: ChipThemeData(iconTheme: IconThemeData(color: text), shape: const StadiumBorder(), side: BorderSide.none, color: WidgetStatePropertyAll(text.withValues(alpha: 0.07))),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: card, shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(32)))),
    snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, elevation: 0, backgroundColor: pick(0x15132b, 0x28263a), contentTextStyle: const TextStyle(fontFamily: 'Geist', color: Colors.white, fontWeight: FontWeight.w500), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20))),
  );
}
