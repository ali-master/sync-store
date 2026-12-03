import { Aes256Gcm, HkdfSha256 } from "@hpke/core";
import { XWing } from "@hpke/hybridkem-x-wing";
import { createOhttpClient, createStandardEncoding, ohttpFetch } from "@hpke/ohttp";

/** One pinned recipient per transport. hpke-js creates a new context for each exchange. */
export function createEncryptedFetch(apiBaseUrl: string, pin: string) {
  const kem = new XWing();
  const kdf = new HkdfSha256();
  const aead = new Aes256Gcm();
  const publicKey = Uint8Array.from(atob(pin), (char) => char.charCodeAt(0));
  if (publicKey.length !== kem.publicKeySize) throw new Error("Invalid X-Wing public key");
  const client = createOhttpClient({
    kem,
    kdf,
    aead,
    encoding: createStandardEncoding(),
    relayUrl: apiBaseUrl + "/transport/exchange",
    keyConfig: { keyId: 1, kem: kem.id, publicKey, cipherSuites: [{ kdf: kdf.id, aead: aead.id }] },
  });
  return (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    headers.set("x-sync-sent-at", String(Date.now()));
    return ohttpFetch(client, "https://sync-store.invalid/api/v1" + path, { ...init, headers });
  };
}
