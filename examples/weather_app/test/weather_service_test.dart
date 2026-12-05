import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:weather_app/weather_models.dart';
import 'package:weather_app/weather_service.dart';

import 'test_data.dart';

void main() {
  test('geocoding and forecast parse real API shapes', () async {
    final client = MockClient((request) async {
      if (request.url.host == 'geocoding-api.open-meteo.com') {
        expect(request.url.queryParameters['name'], 'Abidjan');
        return http.Response(
          jsonEncode({
            'results': [
              {
                'name': 'Abidjan',
                'latitude': 5.34,
                'longitude': -4.03,
                'country': 'Côte d’Ivoire',
                'admin1': 'Lagunes',
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      }
      expect(request.url.host, 'api.open-meteo.com');
      expect(request.url.queryParameters['forecast_days'], '7');
      return http.Response(
        jsonEncode(forecastJson()),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );
    });
    final repository = WeatherRepository(client);

    final cities = await repository.searchCities('Abidjan');
    expect(cities, hasLength(1));
    expect(cities.single.country, 'Côte d’Ivoire');

    final weather = await repository.fetchWeather(cities.single);
    expect(weather.current.temperature, 28.4);
    expect(weather.current.humidity, 76);
    expect(weather.hourly, hasLength(24));
    expect(weather.hourly.first.time.hour, 12);
    expect(weather.daily, hasLength(7));
  });

  test('short city queries do not call the network', () async {
    var calls = 0;
    final repository = WeatherRepository(
      MockClient((request) async {
        calls++;
        return http.Response('{}', 200);
      }),
    );
    expect(await repository.searchCities(' A '), isEmpty);
    expect(calls, 0);
  });

  test('HTTP failures become useful service errors', () async {
    final repository = WeatherRepository(MockClient((request) async => http.Response('', 503)));
    expect(
      () => repository.fetchWeather(const City(name: 'Paris', latitude: 48.85, longitude: 2.35)),
      throwsA(
        isA<WeatherServiceException>().having(
          (error) => error.message,
          'message',
          contains('503'),
        ),
      ),
    );
  });
}
