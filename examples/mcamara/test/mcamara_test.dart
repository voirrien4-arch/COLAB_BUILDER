import 'package:flutter_test/flutter_test.dart';
import 'package:mcamara/main.dart';

void main() {
  test('MoneyEntry round-trips through JSON', () {
    final entry = MoneyEntry(
      id: 'e1',
      label: 'wifi',
      amount: 100034,
      currency: 'FG',
      date: DateTime(2026, 12, 10, 9, 30),
    );
    final back = MoneyEntry.fromJson(
      (entry.toJson() as Map<String, dynamic>),
    );
    expect(back.label, 'wifi');
    expect(back.amount, 100034);
    expect(back.currency, 'FG');
  });

  test('Objective computes days left and progress', () {
    final o = Objective(
      id: 'o1',
      name: 'Vélo',
      target: 100000,
      currency: 'FG',
      deadline: DateTime.now().add(const Duration(days: 10)),
      saved: 25000,
    );
    expect(o.daysLeft, inInclusiveRange(9, 10));
    expect(o.progress, closeTo(0.25, 0.001));
  });

  test('converts FG to FCA with given rates', () {
    final services = McamaraServices();
    final rates = {'USD': 1.0, 'EUR': 0.9, 'FG': 8600.0, 'FCA': 600.0};
    final fca = services.convert(8600, 'FG', 'FCA', rates);
    expect(fca, closeTo(600, 0.01));
  });

  test('fallback rates stay consistent', () {
    expect(kFallbackRates.containsKey('FG'), isTrue);
    expect(kFallbackRates.containsKey('FCA'), isTrue);
  });
}
