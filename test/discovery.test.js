const assert = require("node:assert/strict");
const dgram = require("node:dgram");
const { once } = require("node:events");
const test = require("node:test");
const { DiscoveryVersions } = require("playactor/dist/discovery/model");
const { UdpDiscoveryNetworkFactory } = require("playactor/dist/discovery/udp");

test("closed discovery sessions stop receiving packets on a shared socket", { timeout: 5000 }, async (t) => {
  const loopback = "127.0.0.1";
  const peer = dgram.createSocket("udp4");
  peer.bind(0, loopback);
  await once(peer, "listening");
  t.after(() => peer.close());

  const factory = new UdpDiscoveryNetworkFactory(peer.address().port, DiscoveryVersions.PS5);
  const config = { localBindPort: 0, localBindAddress: loopback };
  let onPacket;
  const received = new Promise((resolve) => { onPacket = resolve; });
  const active = factory.createRawMessages(config, onPacket);
  t.after(() => active.close());

  let staleCalls = 0;
  for (let i = 0; i < 5; i++) {
    const session = factory.createRawMessages(config, () => { staleCalls++; });
    session.close();
  }

  const ping = once(peer, "message");
  await active.ping(loopback);
  const [, sender] = await ping;
  peer.send("reply", sender.port, sender.address);
  assert.equal((await received).toString(), "reply");
  assert.equal(staleCalls, 0);
});
