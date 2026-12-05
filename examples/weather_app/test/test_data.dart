import 'package:weather_app/weather_models.dart';

Map<String, dynamic> forecastJson() {
  final start = DateTime(2026, 1, 1);
  return {
    'current': {
      'time': '2026-01-01T12:00',
      'temperature_2m': 28.4,
      'relative_humidity_2m': 76,
      'apparent_temperature': 31.2,
      'precipitation': 0.4,
      'weather_code': 2,
      'wind_speed_10m': 13.5,
    },
    'hourly': {
      'time': List.generate(
        48,
        (index) => start.add(Duration(hours: index)).toIso8601String(),
      ),
      'temperature_2m': List.generate(48, (index) => 20.0 + index / 4),
      'precipitation_probability': List.generate(48, (index) => index % 101),
      'weather_code': List.generate(48, (index) => index % 4),
    },
    'daily': {
      'time': List.generate(7, (index) => start.add(Duration(days: index)).toIso8601String()),
      'weather_code': [0, 1, 2, 3, 61, 80, 95],
      'temperature_2m_max': [30.0, 31.0, 29.0, 28.0, 27.0, 30.0, 29.0],
      'temperature_2m_min': [22.0, 22.5, 21.0, 21.5, 20.0, 22.0, 21.0],
      'precipitation_probability_max': [0, 10, 20, 30, 70, 60, 80],
      'wind_speed_10m_max': [10.0, 12.0, 14.0, 15.0, 18.0, 11.0, 20.0],
    },
  };
}

WeatherBundle sampleWeather(City city) {
  return WeatherBundle(
    city: city,
    current: CurrentWeather.fromJson(forecastJson()['current'] as Map<String, dynamic>),
    hourly: List.generate(
      24,
      (index) => HourlyWeather(
        time: DateTime(2026, 1, 1, 12 + index),
        temperature: 24.0 + index / 4,
        precipitationProbability: index,
        weatherCode: index % 4,
      ),
    ),
    daily: List.generate(
      7,
      (index) => DailyWeather(
        date: DateTime(2026, 1, 1 + index),
        minimumTemperature: 21,
        maximumTemperature: 30,
        precipitationProbability: index * 10,
        windSpeed: 12,
        weatherCode: index % 4,
      ),
    ),
  );
}
