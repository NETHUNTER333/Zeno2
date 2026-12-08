import express from 'express';
import { sendNormalizedError } from './config';
import {
  isValidCoordinate,
  reverseGeocodeCoordinates,
  searchCitiesGeocoding,
} from './locationService';
import { resolveApproximateIpLocation } from './geolocationService';
import { getLiveWeatherReport } from './weatherService';

export function registerLocationWeatherRoutes(app: express.Express): void {
  app.get('/api/location/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const count = typeof req.query.count === 'string' ? Number(req.query.count) : 6;
      const countryCode = typeof req.query.countryCode === 'string' ? req.query.countryCode.trim() : undefined;
      if (q.length < 2) {
        return res.json({ success: true, results: [] });
      }
      const results = await searchCitiesGeocoding(q, Number.isFinite(count) ? count : 6, countryCode);
      return res.json({ success: true, results });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'location/search-failed', error?.message || 'Failed to search cities');
    }
  });

  app.get('/api/location/ip', async (req, res) => {
    try {
      const clientTz = typeof req.query.tz === 'string' ? req.query.tz.trim() : undefined;
      const location = await resolveApproximateIpLocation(req, clientTz);
      return res.json({ success: true, location });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'location/ip-failed', error?.message || 'Failed to resolve approximate location');
    }
  });

  app.post('/api/location/reverse-geocode', async (req, res) => {
    try {
      const { lat, lng, timezone } = req.body || {};
      if (!isValidCoordinate(lat, lng)) {
        return sendNormalizedError(
          res,
          400,
          'validation/missing-coords',
          'Valid latitude (-90..90) and longitude (-180..180) required'
        );
      }
      const locationInfo = await reverseGeocodeCoordinates(Number(lat), Number(lng), {
        fallbackTimezone: typeof timezone === 'string' ? timezone : undefined,
      });
      return res.json({ success: true, location: locationInfo });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'location/geocoding-failed', error?.message || 'Failed to reverse geocode');
    }
  });

  app.get('/api/weather', async (req, res) => {
    try {
      const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
      const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
      const city = typeof req.query.city === 'string' ? req.query.city.trim() : undefined;
      const region = typeof req.query.region === 'string' ? req.query.region.trim() : undefined;
      const country = typeof req.query.country === 'string' ? req.query.country.trim() : undefined;
      const countryCode = typeof req.query.countryCode === 'string' ? req.query.countryCode.trim() : undefined;
      const timezone = typeof req.query.timezone === 'string' ? req.query.timezone.trim() : undefined;
      const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';

      const hasCoords = isValidCoordinate(lat, lng);
      if (!hasCoords && !city) {
        return sendNormalizedError(res, 400, 'validation/missing-location', 'Valid coordinates (lat, lng) or city name required');
      }
      if ((lat !== undefined || lng !== undefined) && !hasCoords) {
        return sendNormalizedError(res, 400, 'validation/invalid-coords', 'Coordinates out of valid range');
      }

      const report = await getLiveWeatherReport({
        latitude: hasCoords ? lat : undefined,
        longitude: hasCoords ? lng : undefined,
        city,
        region,
        country,
        countryCode,
        timezone,
        bypassCache,
      });
      if (!report) {
        return sendNormalizedError(res, 404, 'weather/not-found', 'Weather data unavailable for requested location');
      }
      return res.json({ success: true, weather: report });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'weather/fetch-failed', error?.message || 'Failed to fetch weather');
    }
  });

  app.post('/api/weather', async (req, res) => {
    try {
      const { latitude, longitude, lat, lng, city, region, country, countryCode, timezone, bypassCache } = req.body || {};
      const resolvedLat = typeof latitude === 'number' ? latitude : typeof lat === 'number' ? lat : undefined;
      const resolvedLng = typeof longitude === 'number' ? longitude : typeof lng === 'number' ? lng : undefined;
      const hasCoords = isValidCoordinate(resolvedLat, resolvedLng);

      if ((resolvedLat !== undefined || resolvedLng !== undefined) && !hasCoords) {
        return sendNormalizedError(res, 400, 'validation/invalid-coords', 'Coordinates out of valid range');
      }
      if (!hasCoords && (!city || typeof city !== 'string' || !city.trim())) {
        return sendNormalizedError(res, 400, 'validation/missing-location', 'Valid coordinates or city name required');
      }

      const report = await getLiveWeatherReport({
        latitude: hasCoords ? resolvedLat : undefined,
        longitude: hasCoords ? resolvedLng : undefined,
        city: typeof city === 'string' ? city.trim() : undefined,
        region: typeof region === 'string' ? region.trim() : undefined,
        country: typeof country === 'string' ? country.trim() : undefined,
        countryCode: typeof countryCode === 'string' ? countryCode.trim() : undefined,
        timezone: typeof timezone === 'string' ? timezone.trim() : undefined,
        bypassCache: Boolean(bypassCache),
      });
      if (!report) {
        return sendNormalizedError(res, 404, 'weather/not-found', 'Weather data unavailable for requested location');
      }
      return res.json({ success: true, weather: report });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'weather/fetch-failed', error?.message || 'Failed to fetch weather');
    }
  });
}
