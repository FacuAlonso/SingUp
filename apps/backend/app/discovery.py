from .config import env
"""Small UDP announcement for Stage launchers; no queue or account data is sent."""
import asyncio
import json
import logging
import os

REQUEST = b"SINGUP_DISCOVER_V1"


class DiscoveryProtocol(asyncio.DatagramProtocol):
    def __init__(self, http_port=8000):
        self.reply = json.dumps({"app": "SingUp", "protocol": 1, "port": http_port}, separators=(",", ":")).encode()

    def connection_made(self, transport):
        self.transport = transport

    def datagram_received(self, data, address):
        if data == REQUEST:
            self.transport.sendto(self.reply, address)
        elif data == b"PARTYK_DISCOVER_V1":
            self.transport.sendto(self.reply.replace(b'"SingUp"', b'"PARTYK"'), address)


async def start_discovery():
    if env("SINGUP_DISCOVERY_ENABLED", "0").lower() in {"0", "false", "no"}:
        return None
    try:
        port = int(env("SINGUP_DISCOVERY_PORT", "8001"))
        http_port = int(env("SINGUP_DISCOVERY_HTTP_PORT", "8000"))
        transport, _ = await asyncio.get_running_loop().create_datagram_endpoint(
            lambda: DiscoveryProtocol(http_port), local_addr=("0.0.0.0", port))
        return transport
    except (OSError, ValueError) as exc:
        logging.getLogger("singup.discovery").warning("Descubrimiento LAN no disponible; la conexión manual sigue funcionando: %s", exc)
        return None
