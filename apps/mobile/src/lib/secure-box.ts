import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * One AES-encrypted AsyncStorage entry whose key lives in SecureStore. `read`
 * returns null when there is nothing, or nothing that can be decrypted.
 */
export function secureBox(storageKey: string, secretKey: string) {
  return {
    async read(): Promise<string | null> {
      const raw = await AsyncStorage.getItem(storageKey);
      if (!raw) return null;
      const secret = await SecureStore.getItemAsync(secretKey);
      if (!secret) return null;
      const key = await AESEncryptionKey.import(secret, "base64");
      const bytes = await aesDecryptAsync(AESSealedData.fromCombined(raw), key);
      return new TextDecoder().decode(bytes);
    },
    async write(value: string): Promise<void> {
      const secret = await SecureStore.getItemAsync(secretKey);
      const key = secret
        ? await AESEncryptionKey.import(secret, "base64")
        : await AESEncryptionKey.generate(AESKeySize.AES256);
      if (!secret)
        await SecureStore.setItemAsync(secretKey, await key.encoded("base64"));
      const sealed = await aesEncryptAsync(
        new TextEncoder().encode(value),
        key,
      );
      await AsyncStorage.setItem(storageKey, await sealed.combined("base64"));
    },
    async clear(): Promise<void> {
      await Promise.allSettled([
        AsyncStorage.removeItem(storageKey),
        SecureStore.deleteItemAsync(secretKey),
      ]);
    },
  };
}
