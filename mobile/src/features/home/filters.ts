// H2 feed filters. Client-only state that survives restarts (AsyncStorage).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { FeedFilters } from '@/api/topics';

export type Filters = { language: string | null; category: string | null; state: string | null; availableNow: boolean; ageMin: number | null; ageMax: number | null };
export const NO_FILTERS: Filters = { language: null, category: null, state: null, availableNow: false, ageMin: null, ageMax: null };
export const AGE_MIN = 18;
export const AGE_MAX = 60;

type FilterState = { filters: Filters; set: (filters: Filters) => void; reset: () => void };

export const useFilters = create<FilterState>()(
  persist(
    (set) => ({
      filters: NO_FILTERS,
      set: (filters) => set({ filters }),
      reset: () => set({ filters: NO_FILTERS }),
    }),
    { name: 'shypy.feed.filters', storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ filters: s.filters }) },
  ),
);

/** State and age range need ShyPy Plus: they are left out of the request for free members. */
export function toQuery(f: Filters, plus: boolean): FeedFilters {
  return { language: f.language, category: f.category, availableNow: f.availableNow, state: plus ? f.state : null, ageMin: plus ? f.ageMin : null, ageMax: plus ? f.ageMax : null };
}

/** How many filters are on (drives the dot on the filter icon). */
export function activeCount(f: Filters, plus: boolean): number {
  return Number(!!f.language) + Number(!!f.category) + Number(f.availableNow) + (plus ? Number(!!f.state) + Number(f.ageMin !== null || f.ageMax !== null) : 0);
}
