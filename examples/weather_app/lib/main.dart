import 'package:flutter/material.dart';

import 'weather_models.dart';
import 'weather_service.dart';

void main() {
  runApp(const WeatherApp());
}

class WeatherApp extends StatelessWidget {
  const WeatherApp({super.key, this.repository, this.locationProvider, this.initialCity});

  final WeatherRepository? repository;
  final LocationProvider? locationProvider;
  final City? initialCity;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Météo Pro',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF2563EB),
          brightness: Brightness.light,
        ),
        useMaterial3: true,
        fontFamily: 'sans-serif',
      ),
      home: WeatherHomePage(
        repository: repository,
        locationProvider: locationProvider,
        initialCity: initialCity,
      ),
    );
  }
}

class WeatherHomePage extends StatefulWidget {
  const WeatherHomePage({super.key, this.repository, this.locationProvider, this.initialCity});

  final WeatherRepository? repository;
  final LocationProvider? locationProvider;
  final City? initialCity;

  @override
  State<WeatherHomePage> createState() => _WeatherHomePageState();
}

class _WeatherHomePageState extends State<WeatherHomePage> {
  static const _defaultCity = City(
    name: 'Abidjan',
    latitude: 5.34,
    longitude: -4.03,
    country: 'Côte d’Ivoire',
  );

  late final WeatherRepository _repository = widget.repository ?? WeatherRepository();
  late final LocationProvider _locationProvider =
      widget.locationProvider ?? GeolocatorLocationProvider();
  final _searchController = TextEditingController();

  WeatherBundle? _weather;
  List<City> _searchResults = const [];
  late City _lastCity = widget.initialCity ?? _defaultCity;
  String? _error;
  bool _loading = true;
  bool _searching = false;
  bool _locating = false;

  @override
  void initState() {
    super.initState();
    _loadCity(_lastCity);
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadCity(City city) async {
    setState(() {
      _lastCity = city;
      _loading = true;
      _error = null;
      _searchResults = const [];
    });
    try {
      final weather = await _repository.fetchWeather(city);
      if (!mounted) return;
      setState(() => _weather = weather);
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _search() async {
    final query = _searchController.text.trim();
    if (query.length < 2) {
      setState(() => _error = 'Saisissez au moins deux caractères pour rechercher une ville.');
      return;
    }
    setState(() {
      _searching = true;
      _error = null;
    });
    try {
      final cities = await _repository.searchCities(query);
      if (!mounted) return;
      setState(() {
        _searchResults = cities;
        if (cities.isEmpty) _error = 'Aucune ville trouvée pour « $query ».';
      });
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  Future<void> _locate() async {
    setState(() {
      _locating = true;
      _error = null;
    });
    try {
      final city = await _locationProvider.locate();
      await _loadCity(city);
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    return Scaffold(
      body: Container(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [
              colorScheme.primaryContainer.withValues(alpha: 0.75),
              const Color(0xFFF8FAFC),
              const Color(0xFFE0F2FE),
            ],
          ),
        ),
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 1180),
              child: SelectionArea(
                child: ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    _buildHeader(context),
                    const SizedBox(height: 20),
                    _buildSearch(context),
                    if (_searching || _loading) ...[
                      const SizedBox(height: 12),
                      const LinearProgressIndicator(minHeight: 3),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: 16),
                      _buildError(context),
                    ],
                    if (_searchResults.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      _buildSearchResults(context),
                    ],
                    const SizedBox(height: 20),
                    if (_weather != null)
                      _buildWeather(context, _weather!)
                    else if (!_loading)
                      const Padding(
                        padding: EdgeInsets.all(48),
                        child: Center(child: Text('Choisissez une ville pour consulter la météo.')),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildHeader(BuildContext context) {
    return Row(
      children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.primary,
            borderRadius: BorderRadius.circular(16),
          ),
          child: const Icon(Icons.cloud, color: Colors.white, size: 30),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Météo Pro',
                style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                  fontWeight: FontWeight.w800,
                  color: const Color(0xFF0F172A),
                ),
              ),
              const Text('Conditions actuelles et prévisions, partout dans le monde.'),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildSearch(BuildContext context) {
    final field = TextField(
      key: const Key('city-search-field'),
      controller: _searchController,
      textInputAction: TextInputAction.search,
      onSubmitted: (_) => _search(),
      decoration: InputDecoration(
        labelText: 'Rechercher une ville',
        hintText: 'Paris, Abidjan, New York…',
        prefixIcon: const Icon(Icons.search),
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
      ),
    );
    final searchButton = FilledButton.icon(
      key: const Key('search-button'),
      onPressed: _searching ? null : _search,
      icon: const Icon(Icons.travel_explore),
      label: const Text('Rechercher'),
      style: FilledButton.styleFrom(minimumSize: const Size(0, 54)),
    );
    final locationButton = OutlinedButton.icon(
      key: const Key('location-button'),
      onPressed: _locating ? null : _locate,
      icon: _locating
          ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
          : const Icon(Icons.my_location),
      label: const Text('Ma position'),
      style: OutlinedButton.styleFrom(minimumSize: const Size(0, 54)),
    );
    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth < 720) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              field,
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(child: searchButton),
                  const SizedBox(width: 10),
                  Expanded(child: locationButton),
                ],
              ),
            ],
          );
        }
        return Row(
          children: [
            Expanded(child: field),
            const SizedBox(width: 10),
            searchButton,
            const SizedBox(width: 10),
            locationButton,
          ],
        );
      },
    );
  }

  Widget _buildSearchResults(BuildContext context) {
    return _WeatherCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Résultats', style: Theme.of(context).textTheme.titleMedium),
          const Divider(),
          for (final city in _searchResults)
            ListTile(
              key: Key('city-result-${city.name}'),
              leading: const Icon(Icons.location_on_outlined),
              title: Text(city.name),
              subtitle: Text(city.subtitle),
              onTap: () {
                _searchController.text = city.name;
                _loadCity(city);
              },
            ),
        ],
      ),
    );
  }

  Widget _buildError(BuildContext context) {
    return Card(
      color: Theme.of(context).colorScheme.errorContainer,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            const Icon(Icons.error_outline),
            const SizedBox(width: 12),
            Expanded(child: Text(_error!)),
            TextButton(
              key: const Key('retry-button'),
              onPressed: () => _loadCity(_lastCity),
              child: const Text('Réessayer'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildWeather(BuildContext context, WeatherBundle weather) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _CurrentWeatherCard(weather: weather),
        const SizedBox(height: 24),
        const _SectionTitle(title: 'Prochaines 24 heures', icon: Icons.schedule),
        const SizedBox(height: 12),
        SizedBox(
          height: 164,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: weather.hourly.length,
            separatorBuilder: (context, index) => const SizedBox(width: 10),
            itemBuilder: (context, index) => _HourlyCard(weather: weather.hourly[index]),
          ),
        ),
        const SizedBox(height: 24),
        const _SectionTitle(title: 'Prévisions sur 7 jours', icon: Icons.calendar_month),
        const SizedBox(height: 12),
        LayoutBuilder(
          builder: (context, constraints) {
            final width = constraints.maxWidth >= 900
                ? (constraints.maxWidth - 30) / 4
                : constraints.maxWidth >= 540
                ? (constraints.maxWidth - 20) / 3
                : (constraints.maxWidth - 10) / 2;
            return Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                for (final day in weather.daily)
                  SizedBox(width: width, child: _DailyCard(weather: day)),
              ],
            );
          },
        ),
        const SizedBox(height: 20),
        Center(
          child: Text(
            'Données météo : Open-Meteo • Prévisions actualisées à chaque recherche',
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ),
      ],
    );
  }
}

class _WeatherCard extends StatelessWidget {
  const _WeatherCard({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Card(
      elevation: 1,
      color: Colors.white.withValues(alpha: 0.92),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      child: Padding(padding: const EdgeInsets.all(18), child: child),
    );
  }
}

class _CurrentWeatherCard extends StatelessWidget {
  const _CurrentWeatherCard({required this.weather});

  final WeatherBundle weather;

  @override
  Widget build(BuildContext context) {
    final current = weather.current;
    return _WeatherCard(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final summary = Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.place, color: Theme.of(context).colorScheme.primary),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      weather.city.name,
                      key: const Key('current-city'),
                      style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ),
              if (weather.city.subtitle.isNotEmpty) Text(weather.city.subtitle),
              const SizedBox(height: 16),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${current.temperature.round()}°',
                    style: Theme.of(context).textTheme.displayLarge?.copyWith(
                      fontWeight: FontWeight.w300,
                      color: Theme.of(context).colorScheme.primary,
                    ),
                  ),
                  const SizedBox(width: 18),
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Icon(weatherIcon(current.weatherCode), size: 52),
                  ),
                ],
              ),
              Text(
                weatherDescription(current.weatherCode),
                style: Theme.of(context).textTheme.titleLarge,
              ),
              Text('Ressenti ${current.apparentTemperature.round()}°C'),
            ],
          );
          final metrics = Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _Metric(
                icon: Icons.water_drop_outlined,
                label: 'Humidité',
                value: '${current.humidity} %',
              ),
              _Metric(
                icon: Icons.air,
                label: 'Vent',
                value: '${current.windSpeed.toStringAsFixed(1)} km/h',
              ),
              _Metric(
                icon: Icons.umbrella_outlined,
                label: 'Précipitations',
                value: '${current.precipitation.toStringAsFixed(1)} mm',
              ),
            ],
          );
          if (constraints.maxWidth >= 760) {
            return Row(
              children: [
                Expanded(child: summary),
                SizedBox(width: 340, child: metrics),
              ],
            );
          }
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [summary, const SizedBox(height: 20), metrics],
          );
        },
      ),
    );
  }
}

class _Metric extends StatelessWidget {
  const _Metric({required this.icon, required this.label, required this.value});

  final IconData icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minWidth: 145),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHighest.withValues(alpha: 0.55),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon),
          const SizedBox(width: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: Theme.of(context).textTheme.bodySmall),
              Text(value, style: Theme.of(context).textTheme.titleMedium),
            ],
          ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle({required this.title, required this.icon});

  final String title;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icon),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            title,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
          ),
        ),
      ],
    );
  }
}

class _HourlyCard extends StatelessWidget {
  const _HourlyCard({required this.weather});

  final HourlyWeather weather;

  @override
  Widget build(BuildContext context) {
    return _WeatherCard(
      child: SizedBox(
        width: 74,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text('${weather.time.hour.toString().padLeft(2, '0')} h'),
            const SizedBox(height: 8),
            Icon(weatherIcon(weather.weatherCode)),
            const SizedBox(height: 8),
            Text(
              '${weather.temperature.round()}°C',
              style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            Text(
              '${weather.precipitationProbability} % pluie',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }
}

class _DailyCard extends StatelessWidget {
  const _DailyCard({required this.weather});

  final DailyWeather weather;

  static const _weekdays = ['', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];

  @override
  Widget build(BuildContext context) {
    return _WeatherCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '${_weekdays[weather.date.weekday]} ${weather.date.day}/${weather.date.month}',
            style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 10),
          Icon(weatherIcon(weather.weatherCode), size: 30),
          const SizedBox(height: 10),
          Text('${weather.maximumTemperature.round()}° / ${weather.minimumTemperature.round()}°'),
          Text('Pluie ${weather.precipitationProbability} %'),
          Text('Vent ${weather.windSpeed.toStringAsFixed(0)} km/h'),
        ],
      ),
    );
  }
}

IconData weatherIcon(int code) {
  if (code == 0) return Icons.wb_sunny_outlined;
  if (code <= 2) return Icons.cloud_outlined;
  if (code <= 48) return Icons.foggy;
  if (code <= 67 || (code >= 80 && code <= 82)) return Icons.umbrella_outlined;
  if (code <= 77 || code == 85 || code == 86) return Icons.ac_unit;
  if (code >= 95) return Icons.thunderstorm_outlined;
  return Icons.cloud_outlined;
}

String weatherDescription(int code) {
  const descriptions = <int, String>{
    0: 'Ciel dégagé',
    1: 'Plutôt dégagé',
    2: 'Partiellement nuageux',
    3: 'Couvert',
    45: 'Brouillard',
    48: 'Brouillard givrant',
    51: 'Bruine légère',
    53: 'Bruine modérée',
    55: 'Bruine dense',
    61: 'Pluie légère',
    63: 'Pluie modérée',
    65: 'Pluie forte',
    71: 'Neige légère',
    73: 'Neige modérée',
    75: 'Neige forte',
    80: 'Averses légères',
    81: 'Averses modérées',
    82: 'Averses violentes',
    95: 'Orage',
    96: 'Orage avec grêle',
    99: 'Orage violent avec grêle',
  };
  return descriptions[code] ?? 'Conditions changeantes';
}
