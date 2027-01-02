// Material 3 in forest and mint (ADR-031), with the look of the phone app (ADR-030).
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

class MoneyColors extends ThemeExtension<MoneyColors> {
  const MoneyColors({required this.moneyIn, required this.dock, required this.income, required this.spending});
  final Color moneyIn, dock;

  /// The two colours of the charts. Checked to stay apart for colour-blind eyes.
  final Color income, spending;

  static MoneyColors of(BuildContext context) => Theme.of(context).extension<MoneyColors>()!;

  @override
  MoneyColors copyWith() => this;
  @override
  MoneyColors lerp(MoneyColors? other, double t) => other == null || t < 0.5 ? this : other;
}

/// The clock and battery at the top, readable on a page of this brightness. Pages on the dark light say so themselves.
SystemUiOverlayStyle signs(Brightness page) {
  final sign = page == Brightness.light ? Brightness.dark : Brightness.light;
  return SystemUiOverlayStyle(statusBarColor: Colors.transparent, statusBarIconBrightness: sign, statusBarBrightness: page);
}

ThemeData theme(Brightness brightness) {
  final light = brightness == Brightness.light;
  Color pick(int l, int d) => Color(0xff000000 | (light ? l : d));
  final (background, card, muted) = (pick(0xffffff, 0x0a100e), pick(0xffffff, 0x141d1a), pick(0xf1f5f2, 0x1a2521));
  final (text, quiet, border) = (pick(0x0f1f1a, 0xf2f7f4), pick(0x57665f, 0xa3b3ab), pick(0xe1e8e4, 0x2a3732));
  final (primary, accent, onAccent) = (pick(0x0b6649, 0x12805c), pick(0xe3f5ec, 0x10382b), pick(0x0b5a41, 0xa9ecd0));
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xff0b6649), brightness: brightness).copyWith(
    primary: primary, onPrimary: Colors.white, primaryContainer: accent, onPrimaryContainer: onAccent,
    secondary: onAccent, secondaryContainer: accent, onSecondaryContainer: onAccent,
    surface: background, onSurface: text, onSurfaceVariant: quiet, outline: pick(0x84918b, 0x6d7a74), outlineVariant: border,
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
    extensions: [MoneyColors(moneyIn: pick(0x047857, 0x34d399), dock: pick(0x0b211b, 0x22302b), income: pick(0x1f9d6f, 0x1fa877), spending: pick(0xc2622d, 0xd9793a))],
    appBarTheme: AppBarTheme(backgroundColor: Colors.transparent, systemOverlayStyle: signs(brightness), scrolledUnderElevation: 0, centerTitle: false),
    cardTheme: CardThemeData(
      margin: EdgeInsets.zero, elevation: 0, color: muted, clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    ),
    dividerTheme: DividerThemeData(color: border, space: 1),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(64, 54), textStyle: const TextStyle(fontFamily: 'Geist', fontSize: 16, fontWeight: FontWeight.w600), shape: const StadiumBorder())),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(64, 50), foregroundColor: text, side: BorderSide(color: border), shape: const StadiumBorder())),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: onAccent)),
    inputDecorationTheme: InputDecorationTheme(filled: true, floatingLabelStyle: WidgetStateTextStyle.resolveWith((s) => TextStyle(fontFamily: 'Geist', color: s.contains(WidgetState.error) ? pick(0xb91c1c, 0xf87171) : s.contains(WidgetState.focused) ? onAccent : quiet)), fillColor: text.withValues(alpha: 0.06), border: UnderlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide.none)),
    listTileTheme: ListTileThemeData(selectedColor: onAccent),
    chipTheme: ChipThemeData(iconTheme: IconThemeData(color: text), shape: const StadiumBorder(), side: BorderSide.none, color: WidgetStatePropertyAll(text.withValues(alpha: 0.07))),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: card, shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(32)))),
    snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, elevation: 0, backgroundColor: pick(0x0b211b, 0x22302b), contentTextStyle: const TextStyle(fontFamily: 'Geist', color: Colors.white, fontWeight: FontWeight.w500), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20))),
  );
}

/// For fields without a label, such as a search: the text stands in the middle.
const noLabel = OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(18)), borderSide: BorderSide.none);
