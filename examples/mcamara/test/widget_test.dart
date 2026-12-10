// Replaces the flutter-create scaffold test (which expects a MyApp symbol)
// with model-level checks that run offline and deterministically.
import 'package:flutter_test/flutter_test.dart';
import 'package:mcamara/main.dart';

void main() {
  test('ScheduleItem round-trips through JSON with alarm', () {
    final item = ScheduleItem(
      id: 's1',
      date: DateTime(2026, 12, 15),
      time: '08:30',
      subject: 'Maths',
      teacher: 'M. Diallo',
      place: 'Lycée 1',
      organization: 'Collège',
      company: '',
      activity: 'Cours',
      event: 'Devoir',
      alarm: true,
    );
    final back = ScheduleItem.fromJson(item.toJson());
    expect(back.subject, 'Maths');
    expect(back.alarm, isTrue);
    expect(back.date.day, 15);
  });

  test('Lesson status flows from photo to finished', () {
    final lesson = Lesson(
      id: 'l1',
      subject: 'Maths',
      photoPath: '/tmp/lesson.jpg',
      status: LessonStatus.pasAJour,
      date: DateTime(2026, 12, 10),
    );
    expect(LessonStatus.values[lesson.toJson()['status'] as int], LessonStatus.pasAJour);
    lesson.status = LessonStatus.aJour;
    expect(lesson.toJson()['status'], 1);
    lesson.status = LessonStatus.fini;
    expect(lesson.toJson()['status'], 2);
  });

  test('kSubjects covers the lesson picker', () {
    expect(kSubjects, contains('Maths'));
    expect(kSubjects, contains('Autre'));
  });
}
