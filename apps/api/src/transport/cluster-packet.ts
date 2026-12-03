import { Decoder, Encoder, PacketType, type Packet } from "socket.io-parser";
import { openValue, protectsTenant, sealValue } from "../modules/db/value-cipher";

const sealedEvent = "__sync_store_sealed_event";

/** Keep sensitive values out of the durable Redis Stream while preserving the public Socket.IO protocol. */
export function clusterPacket(tenant: string, name: string, data: unknown) {
  return protectsTenant(tenant)
    ? [sealedEvent, tenant, sealValue(tenant, JSON.stringify([name, data]))]
    : [name, data];
}

class ClientPacketEncoder extends Encoder {
  override encode(packet: Packet) {
    if (
      packet.nsp === "/sync" &&
      packet.type === PacketType.EVENT &&
      packet.data?.[0] === sealedEvent
    ) {
      const [, tenant, ciphertext] = packet.data;
      if (typeof ciphertext !== "string" || !ciphertext.startsWith("ssenc1."))
        throw new Error("Unsealed cluster payload");
      return super.encode({ ...packet, data: JSON.parse(openValue(tenant, ciphertext)) });
    }
    return super.encode(packet);
  }
}
export const clusterParser = { Encoder: ClientPacketEncoder, Decoder };
