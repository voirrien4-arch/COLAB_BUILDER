class City {
  const City({
    required this.name,
    required this.latitude,
    required this.longitude,
    this.country = '',
    this.region = '',
  });

  final String name;
  final double latitude;
  final double longitude;
  final String country;
  final String region;

  factory City.fromGeocodingJson(Map<String, dynamic> json) {
    return City(
      name: json['name'] as String,
      latitude: (json['latitude'] as num).toDouble(),
      longitude: (json['longitude'] as num).toDouble(),
      country: json['country'] as String? ?? '',
      region: json['admin1'] as String? ?? '',
    );
  }

  String get subtitle => [region, country].where((part) => part.isNotEmpty).join(', ');
}

class CurrentWeather {
  const CurrentWeather({
    required this.time,
    required this.temperature,
    required this.apparentTemperature,
    required this.humidity,
    required this.precipitation,
    required this.windSpeed,
    required this.weatherCode,
  });

  final DateTime time;
  final double temperature;
  final double apparentTemperature;
  final int humidity;
  final double precipitation;
  final double windSpeed;
  final int weatherCode;

  factory CurrentWeather.fromJson(Map<String, dynamic> json) {
    return CurrentWeather(
      time: DateTime.parse(json['time'] as String),
      temperature: (json['temperature_2m'] as num).toDouble(),
      apparentTemperature: (json['apparent_temperature'] as num).toDouble(),
      humidity: (json['relative_humidity_2m'] as num).toInt(),
      precipitation: (json['precipitation'] as num).toDouble(),
      windSpeed: (json['wind_speed_10m'] as num).toDouble(),
      weatherCode: (json['weather_code'] as num).toInt(),
    );
  }
}

class HourlyWeather {
  const HourlyWeather({
    required this.time,
    required this.temperature,
    required this.precipitationProbability,
    required this.weatherCode,
  });

  final DateTime time;
  final double temperature;
  final int precipitationProbability;
  final int weatherCode;
}

class DailyWeather {
  const DailyWeather({
    required this.date,
    required this.minimumTemperature,
    required this.maximumTemperature,
    required this.precipitationProbability,
    required this.windSpeed,
    required this.weatherCode,
  });

  final DateTime date;
  final double minimumTemperature;
  final double maximumTemperature;
  final int precipitationProbability;
  final double windSpeed;
  final int weatherCode;
}

class WeatherBundle {
  const WeatherBundle({
    required this.city,
    required this.current,
    required this.hourly,
    required this.daily,
  });

  final City city;
  final CurrentWeather current;
  final List<HourlyWeather> hourly;
  final List<DailyWeather> daily;
}
