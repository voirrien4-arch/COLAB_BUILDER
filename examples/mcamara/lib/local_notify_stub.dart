/// Stub used on platforms without local-notification support (web, Windows).
library;

Future<void> notifyInit() async {}

Future<void> notifyRequestPermission() async {}

Future<void> notifyShow(int id, String title, String body) async {}

Future<void> notifyScheduleDaily(
  int id,
  String title,
  String body,
  int hour,
  int minute,
) async {}

Future<void> notifyScheduleWeekly(
  int id,
  String title,
  String body,
  int weekday,
  int hour,
  int minute,
) async {}

Future<void> notifyScheduleOnce(
  int id,
  String title,
  String body,
  DateTime at,
) async {}

Future<void> notifyCancel(int id) async {}

Future<void> notifyCancelAll() async {}
