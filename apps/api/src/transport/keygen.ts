import { writeFile } from "node:fs/promises";
import { XWing } from "@hpke/hybridkem-x-wing";

const path = process.argv[2];
if (!path) throw new Error("Usage: transport:keygen <new private key file>");
const kem = new XWing();
const pair = await kem.generateKeyPair();
const publicKey = Buffer.from(await kem.serializePublicKey(pair.publicKey)).toString("base64");
const seed = Buffer.from(await kem.serializePrivateKey(pair.privateKey));
try {
  await writeFile(path, seed, { mode: 0o600, flag: "wx" });
} finally {
  seed.fill(0);
}
console.log(publicKey);
