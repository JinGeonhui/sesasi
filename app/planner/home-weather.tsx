"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { usePreference } from "./preferences";
import { cities, type City } from "./weather-data";
import { getServerWeather, weatherResource } from "./weather-resource";

function useWeatherState() {
  const cityPreference = usePreference("sesasi.weather.city", "광주");
  const city = (Object.hasOwn(cities, cityPreference.value) ? cityPreference.value : "광주") as City;
  const weatherFeed = weatherResource("weather", city);
  const weather = useSyncExternalStore(weatherFeed.subscribe, weatherFeed.getSnapshot, getServerWeather);
  return { cityPreference, city, weatherFeed, weather };
}

const HomeWeatherContext = createContext<ReturnType<typeof useWeatherState> | null>(null);

export function HomeWeatherProvider({ children }: { children: ReactNode }) {
  const value = useWeatherState();
  return <HomeWeatherContext.Provider value={value}>{children}</HomeWeatherContext.Provider>;
}

export function useHomeWeather() {
  const weather = useContext(HomeWeatherContext);
  if (!weather) throw new Error("HomeWeatherProvider is required");
  return weather;
}
