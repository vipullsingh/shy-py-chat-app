// Small key-value storage helpers.
// `secure` keeps tokens in the keychain / keystore on devices and falls back to AsyncStorage on web.
// `prefs` is for non-secret preferences (theme, language, filters).
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const useSecure = Platform.OS !== 'web';

export const secure = {
  async get(key: string): Promise<string | null> {
    try {
      return useSecure ? await SecureStore.getItemAsync(key) : await AsyncStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    try {
      if (useSecure) await SecureStore.setItemAsync(key, value);
      else await AsyncStorage.setItem(key, value);
    } catch {
      // Storage can fail on locked devices. The session then lasts for this run only.
    }
  },
  async remove(key: string): Promise<void> {
    try {
      if (useSecure) await SecureStore.deleteItemAsync(key);
      else await AsyncStorage.removeItem(key);
    } catch {
      // Nothing to clean up.
    }
  },
};

export const prefs = {
  async get(key: string): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    try {
      await AsyncStorage.setItem(key, value);
    } catch {
      // Preferences are best effort.
    }
  },
  async getJSON<T>(key: string): Promise<T | null> {
    const raw = await prefs.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },
  async setJSON(key: string, value: unknown): Promise<void> {
    await prefs.set(key, JSON.stringify(value));
  },
  async remove(key: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      // Nothing to clean up.
    }
  },
};
