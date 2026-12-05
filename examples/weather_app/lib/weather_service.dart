import 'dart:convert';

import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;

import 'weather_models.dart';

class WeatherServiceException implements Exception {
  const WeatherServiceException(this.message);

  final String message;

  @override
  String toString() => message;
}

class WeatherRepository {
  WeatherRepository([http.Client? client]) : _client = client ?? http.Client();

  final http.Client _client;

  Future<List<City>> searchCities(String query) async {
    final trimmed = query.trim();
    if (trimmed.length < 2) {
      return const [];
    }
    final uri = Uri.https('geocoding-api.open-meteo.com', '/v1/search', {
      'name': trimmed,
      'count': '8',
      'language': 'fr',
      'format': 'json',
    });
    final json = await _getJson(uri);
    final results = json['results'] as List<dynamic>? ?? const [];
    return results
        .map((item) => City.fromGeocodingJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<WeatherBundle> fetchWeather(City city) async {
    final uri = Uri.https('api.open-meteo.com', '/v1/forecast', {
      'latitude': city.latitude.toString(),
      'longitude': city.longitude.toString(),
      'current': [
        'temperature_2m',
        'relative_humidity_2m',
        'apparent_temperature',
        'precipitation',
        'weather_code',
        'wind_speed_10m',
      ].join(','),
      'hourly': ['temperature_2m', 'precipitation_probability', 'weather_code'].join(','),
      'daily': [
        'weather_code',
        'temperature_2m_max',
        'temperature_2m_min',
        'precipitation_probability_max',
        'wind_speed_10m_max',
      ].join(','),
      'forecast_days': '7',
      'timezone': 'auto',
    });
    final json = await _getJson(uri);
    final current = CurrentWeather.fromJson(json['current'] as Map<String, dynamic>);
    final hourlyJson = json['hourly'] as Map<String, dynamic>;
    final hourlyTimes = hourlyJson['time'] as List<dynamic>;
    final temperatures = hourlyJson['temperature_2m'] as List<dynamic>;
    final precipitation = hourlyJson['precipitation_probability'] as List<dynamic>;
    final hourlyCodes = hourlyJson['weather_code'] as List<dynamic>;
    final allHourly = <HourlyWeather>[];
    for (var index = 0; index < hourlyTimes.length; index++) {
      final time = DateTime.parse(hourlyTimes[index] as String);
      if (time.isBefore(current.time)) {
        continue;
      }
      allHourly.add(
        HourlyWeather(
          time: time,
          temperature: (temperatures[index] as num).toDouble(),
          precipitationProbability: (precipitation[index] as num?)?.toInt() ?? 0,
          weatherCode: (hourlyCodes[index] as num).toInt(),
        ),
      );
    }

    final dailyJson = json['daily'] as Map<String, dynamic>;
    final dates = dailyJson['time'] as List<dynamic>;
    final daily = <DailyWeather>[];
    for (var index = 0; index < dates.length && index < 7; index++) {
      daily.add(
        DailyWeather(
          date: DateTime.parse(dates[index] as String),
          minimumTemperature: (dailyJson['temperature_2m_min'][index] as num).toDouble(),
          maximumTemperature: (dailyJson['temperature_2m_max'][index] as num).toDouble(),
          precipitationProbability:
              (dailyJson['precipitation_probability_max'][index] as num?)?.toInt() ?? 0,
          windSpeed: (dailyJson['wind_speed_10m_max'][index] as num).toDouble(),
          weatherCode: (dailyJson['weather_code'][index] as num).toInt(),
        ),
      );
    }
    return WeatherBundle(
      city: city,
      current: current,
      hourly: allHourly.take(24).toList(),
      daily: daily,
    );
  }

  Future<Map<String, dynamic>> _getJson(Uri uri) async {
    try {
      final response = await _client.get(uri).timeout(const Duration(seconds: 20));
      if (response.statusCode != 200) {
        throw WeatherServiceException('Le service météo a répondu HTTP ${response.statusCode}.');
      }
      return jsonDecode(response.body) as Map<String, dynamic>;
    } on WeatherServiceException {
      rethrow;
    } catch (error) {
      throw WeatherServiceException('Connexion au service météo impossible: $error');
    }
  }
}

abstract interface class LocationProvider {
  Future<City> locate();
}

class GeolocatorLocationProvider implements LocationProvider {
  @override
  Future<City> locate() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw const WeatherServiceException('Activez le service de localisation de votre appareil.');
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) {
      throw const WeatherServiceException('Autorisez la localisation pour utiliser cette fonction.');
    }
    final position = await Geolocator.getCurrentPosition(
      locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium),
    );
    return City(
      name: 'Position actuelle',
      latitude: position.latitude,
      longitude: position.longitude,
    );
  }
}
