/// Real local notifications on Android/iOS via flutter_local_notifications 23.x
/// (fully named-parameter API).
library;

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/data/latest.dart' as tz;
import 'package:timezone/timezone.dart' as tzlib;

final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();
bool _initialized = false;

Future<void> _ensureInit() async {
  if (_initialized) return;
  tz.initializeTimeZones();
  await _plugin.initialize(
    settings: const InitializationSettings(
      android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      iOS: DarwinInitializationSettings(),
    ),
  );
  _initialized = true;
}

Future<void> notifyInit() => _ensureInit();

Future<void> notifyRequestPermission() async {
  await _ensureInit();
  await _plugin
      .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
      ?.requestNotificationsPermission();
  await _plugin
      .resolvePlatformSpecificImplementation<IOSFlutterLocalNotificationsPlugin>()
      ?.requestPermissions(alert: true, badge: true, sound: true);
}

Future<void> notifyShow(int id, String title, String body) async {
  await _ensureInit();
  const details = NotificationDetails(
    android: AndroidNotificationDetails('mcamara', 'Mcamara', importance: Importance.high),
    iOS: DarwinNotificationDetails(),
  );
  await _plugin.show(id: id, title: title, body: body, notificationDetails: details);
}

Future<void> notifyScheduleDaily(
  int id,
  String title,
  String body,
  int hour,
  int minute,
) async {
  await _ensureInit();
  final now = tzlib.TZDateTime.now(tzlib.local);
  var at = tzlib.TZDateTime(tzlib.local, now.year, now.month, now.day, hour, minute);
  if (at.isBefore(now)) at = at.add(const Duration(days: 1));
  const details = NotificationDetails(
    android: AndroidNotificationDetails('mcamara_daily', 'Rappel quotidien Mcamara'),
    iOS: DarwinNotificationDetails(),
  );
  await _plugin.zonedSchedule(
    id: id,
    title: title,
    body: body,
    scheduledDate: at,
    notificationDetails: details,
    androidScheduleMode: AndroidScheduleMode.exactAllowWhileIdle,
    matchDateTimeComponents: DateTimeComponents.time,
  );
}

Future<void> notifyScheduleWeekly(
  int id,
  String title,
  String body,
  int weekday,
  int hour,
  int minute,
) async {
  await _ensureInit();
  final now = tzlib.TZDateTime.now(tzlib.local);
  var at = tzlib.TZDateTime(tzlib.local, now.year, now.month, now.day, hour, minute);
  while (at.weekday != weekday || at.isBefore(now)) {
    at = at.add(const Duration(days: 1));
  }
  const details = NotificationDetails(
    android: AndroidNotificationDetails('mcamara_weekly', 'Rappel hebdomadaire Mcamara'),
    iOS: DarwinNotificationDetails(),
  );
  await _plugin.zonedSchedule(
    id: id,
    title: title,
    body: body,
    scheduledDate: at,
    notificationDetails: details,
    androidScheduleMode: AndroidScheduleMode.exactAllowWhileIdle,
    matchDateTimeComponents: DateTimeComponents.dayOfWeekAndTime,
  );
}

Future<void> notifyScheduleOnce(int id, String title, String body, DateTime at) async {
  await _ensureInit();
  final tzAt = tzlib.TZDateTime.from(at, tzlib.local);
  const details = NotificationDetails(
    android: AndroidNotificationDetails('mcamara_once', 'Alarme Mcamara'),
    iOS: DarwinNotificationDetails(),
  );
  await _plugin.zonedSchedule(
    id: id,
    title: title,
    body: body,
    scheduledDate: tzAt,
    notificationDetails: details,
    androidScheduleMode: AndroidScheduleMode.exactAllowWhileIdle,
  );
}

Future<void> notifyCancel(int id) async {
  await _ensureInit();
  await _plugin.cancel(id: id);
}

Future<void> notifyCancelAll() async {
  await _ensureInit();
  await _plugin.cancelAll();
}
