import 'package:flutter_test/flutter_test.dart';
import 'package:smart_quest/core/config.dart';
import 'package:smart_quest/core/engine.dart';

void main() {
  test('level thresholds match the spec', () {
    expect(levelFor(0).name, 'Beginner');
    expect(levelFor(499).name, 'Beginner');
    expect(levelFor(500).name, 'Explorer');
    expect(levelFor(1500).name, 'Smart Learner');
    expect(levelFor(3000).name, 'Genius');
    expect(levelFor(6000).name, 'Mastermind');
    expect(levelFor(10000).name, 'Legend');
    expect(nextLevel(10000), isNull);
  });

  test('rupiah formatting', () {
    expect(rupiah(10000), 'Rp10.000');
    expect(rupiah(100000), 'Rp100.000');
    expect(rupiah(0), 'Rp0');
  });

  test('day key uses Asia/Jakarta (UTC+7)', () {
    // 2026-12-15 18:00 UTC is already 16 Dec in Jakarta.
    final ms = DateTime.utc(2026, 12, 15, 18).millisecondsSinceEpoch;
    expect(dayKeyOf(ms), '2026-12-16');
  });

  test('week starts on Monday', () {
    // Wed 16 Dec 2026 noon Jakarta -> Monday 14 Dec 00:00 Jakarta
    final wed = DateTime.utc(2026, 12, 16, 5).millisecondsSinceEpoch;
    final mon = DateTime.utc(2026, 12, 13, 17).millisecondsSinceEpoch;
    expect(weekStartMs(wed), mon);
  });

  test('uuid looks like a v4 uuid and is unique', () {
    final a = newUuid();
    expect(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$').hasMatch(a), isTrue);
    expect(newUuid(), isNot(a));
  });
}
