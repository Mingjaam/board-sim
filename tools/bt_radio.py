"""Virtual Bluetooth radio for the board lab.

Every board that has Bluetooth connects here (TCP, HCI H4 packets). Each
connection becomes one Bluetooth controller; all controllers share one
simulated radio link, so boards can discover, pair with and talk to each other.
Uses the Bumble library's virtual controller.

  python tools/bt_radio.py <port>
"""
import asyncio, logging, sys

from bumble.controller import Controller
from bumble.link import LocalLink
from bumble.core import PhysicalTransport
from bumble.transport.common import PacketParser


class Link(LocalLink):
    """LocalLink labels LE data with the sender's random address, but a host that
    connected with its public address is known to the other side by that one.
    Deliver under whichever address the receiving controller has a connection for."""

    def send_acl_data(self, sender_controller, destination_address, transport, data):
        if transport == PhysicalTransport.LE:
            dest = self.find_le_controller(destination_address)
            if dest is not None:
                for addr in (sender_controller.random_address, sender_controller.public_address):
                    if addr in dest.le_connections:
                        asyncio.get_running_loop().call_soon(dest.on_link_acl_data, addr, transport, data)
                        return
        super().send_acl_data(sender_controller, destination_address, transport, data)


class Sink:
    def __init__(self, writer):
        self.writer = writer

    def on_packet(self, packet):
        if not self.writer.is_closing():
            self.writer.write(bytes(packet))


class Source:
    def __init__(self):
        self.parser = PacketParser()

    def set_packet_sink(self, sink):
        self.parser.set_packet_sink(sink)


async def main(port):
    link = Link()

    async def serve(reader, writer):
        ctl = None
        try:
            line = (await reader.readline()).decode().strip()          # "ADDR aa:bb:cc:dd:ee:ff"
            addr = line.split()[1].upper()
            src = Source()
            ctl = Controller('board-' + addr, host_source=src, host_sink=Sink(writer), link=link, public_address=addr)
            # The library's controller stays LE-only: switching its classic (BR/EDR) side on makes the
            # boards' kernels send set-up commands it does not implement, and hci0 then fails to come up.
            print('controller up', addr, flush=True)
            while True:
                data = await reader.read(4096)
                if not data:
                    break
                src.parser.feed_data(data)
        except Exception as e:                                         # one board must not take the radio down
            print('controller error', repr(e), flush=True)
        finally:
            if ctl is not None:
                link.remove_controller(ctl)
            writer.close()
            print('controller down', flush=True)

    server = await asyncio.start_server(serve, '127.0.0.1', port)
    print('bt radio listening', port, flush=True)
    async with server:
        await server.serve_forever()


if __name__ == '__main__':
    logging.basicConfig(level=logging.WARNING)
    asyncio.run(main(int(sys.argv[1])))
