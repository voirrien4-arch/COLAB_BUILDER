/// Platform dispatch: real notifications on Android/iOS, no-op elsewhere.
library;

export 'local_notify_stub.dart'
    if (dart.library.android) 'local_notify_mobile.dart'
    if (dart.library.ios) 'local_notify_mobile.dart';
