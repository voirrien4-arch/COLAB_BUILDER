import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:weather_app/main.dart';
import 'package:weather_app/weather_models.dart';
import 'package:weather_app/weather_service.dart';

import 'test_data.dart';

class FakeWeatherRepository extends WeatherRepository {
  FakeWeatherRepository() : super(MockClient((request) async => throw StateError('No network')));

  @override
  Future<List<City>> searchCities(String query) async {
    return const [
      City(name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'France'),
    ];
  }

  @override
  Future<WeatherBundle> fetchWeather(City city) async => sampleWeather(city);
}

class FakeLocationProvider implements LocationProvider {
  var calls = 0;

  @override
  Future<City> locate() async {
    calls++;
    return const City(name: 'Position actuelle', latitude: 5.34, longitude: -4.03);
  }
}

void main() {
  testWidgets('search, current conditions and seven-day forecast render', (tester) async {
    await tester.pumpWidget(WeatherApp(repository: FakeWeatherRepository()));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('current-city')), findsOneWidget);
    expect(find.text('Abidjan'), findsOneWidget);
    expect(find.text('Prochaines 24 heures'), findsOneWidget);
    expect(find.text('Prévisions sur 7 jours'), findsOneWidget);
    expect(find.text('Humidité'), findsOneWidget);
    expect(find.text('Vent'), findsWidgets);

    await tester.enterText(find.byKey(const Key('city-search-field')), 'Paris');
    await tester.tap(find.byKey(const Key('search-button')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('city-result-Paris')));
    await tester.pumpAndSettle();

    expect(find.text('Paris'), findsWidgets);
    expect(find.text('France'), findsOneWidget);
  });

  testWidgets('geolocation loads weather for the current position', (tester) async {
    final location = FakeLocationProvider();
    await tester.pumpWidget(
      WeatherApp(repository: FakeWeatherRepository(), locationProvider: location),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('location-button')));
    await tester.pumpAndSettle();

    expect(location.calls, 1);
    expect(find.text('Position actuelle'), findsOneWidget);
  });

  testWidgets('phone and desktop layouts do not overflow', (tester) async {
    for (final size in [const Size(390, 844), const Size(1280, 900)]) {
      await tester.binding.setSurfaceSize(size);
      await tester.pumpWidget(WeatherApp(repository: FakeWeatherRepository()));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    }
    await tester.binding.setSurfaceSize(null);
  });
}
