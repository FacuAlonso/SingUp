import json
from app.discovery import DiscoveryProtocol, REQUEST


def test_discovery_only_answers_exact_request_and_never_advertises_private_data():
    replies = []
    class Transport:
        def sendto(self, data, address):
            replies.append((json.loads(data), address))
    protocol = DiscoveryProtocol(8010)
    protocol.connection_made(Transport())
    protocol.datagram_received(b"noise", ("127.0.0.1", 1234))
    assert not replies
    protocol.datagram_received(REQUEST, ("127.0.0.1", 1234))
    assert replies == [({"app": "SingUp", "protocol": 1, "port": 8010}, ("127.0.0.1", 1234))]
