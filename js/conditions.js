// Live sea conditions from Open-Meteo (https://open-meteo.com, CC BY 4.0). No key needed.
// Only the coordinates are sent. Nothing about the visitor or the plan is.
export const PLACES = Object.freeze({
  chennai: { name: "Chennai, India", latitude: 13.1, longitude: 80.4 },
  kochi: { name: "Kochi, India", latitude: 9.9, longitude: 76.1 },
  goa: { name: "Goa, India", latitude: 15.4, longitude: 73.6 },
  lisbon: { name: "Lisbon, Portugal", latitude: 38.6, longitude: -9.5 },
  cairns: { name: "Cairns, Australia", latitude: -16.7, longitude: 146.0 },
  monterey: { name: "Monterey Bay, USA", latitude: 36.7, longitude: -122.0 },
  bergen: { name: "Bergen, Norway", latitude: 60.3, longitude: 4.7 },
});

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), credentials: "omit" });
  if (!response.ok) {
    throw new Error(`status ${response.status}`);
  }
  return response.json();
}

/** Read the sea now at one position. Returns plan changes, or {ok: false, reason}. */
export async function readConditions({ place, latitude, longitude }) {
  const known = PLACES[place];
  const lat = known ? known.latitude : latitude;
  const lon = known ? known.longitude : longitude;
  if (typeof lat !== "number" || typeof lon !== "number") {
    return { ok: false, field: "place", reason: "Give a listed place, or both a latitude and a longitude." };
  }
  const at = `latitude=${lat}&longitude=${lon}`;
  let sea;
  let air;
  try {
    [sea, air] = await Promise.all([
      getJson(`https://marine-api.open-meteo.com/v1/marine?${at}&current=sea_surface_temperature,wave_height,ocean_current_velocity`),
      getJson(`https://api.open-meteo.com/v1/forecast?${at}&current=wind_speed_10m&wind_speed_unit=ms`),
    ]);
  } catch (error) {
    return { ok: false, reason: `Live sea data could not be read (${error.message}). The plan was not changed.` };
  }
  const now = sea.current || {};
  if (typeof now.sea_surface_temperature !== "number" || typeof now.wave_height !== "number") {
    return { ok: false, field: "place", reason: "There is no sea data at that position. It may be on land." };
  }
  const changes = { temperature: now.sea_surface_temperature, waves: now.wave_height };
  if (typeof now.ocean_current_velocity === "number") {
    changes.current = Math.round((now.ocean_current_velocity / 3.6) * 100) / 100; // km/h to m/s
  }
  if (typeof air.current?.wind_speed_10m === "number") {
    changes.wind = air.current.wind_speed_10m;
  }
  return {
    ok: true,
    changes,
    source: {
      place: known ? known.name : `${lat}, ${lon}`,
      time_utc: now.time,
      provider: "Open-Meteo",
      note: "Temperature is at the sea surface. Deep water is usually colder. Salinity is not measured here.",
    },
  };
}
