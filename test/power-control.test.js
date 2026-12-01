const assert = require("node:assert/strict");
const test = require("node:test");

const { ConnectionIntent } = require("playactor/dist/device/model");
const { DeviceStatus } = require("playactor/dist/discovery/model");
const { PlaystationAccessory } = require("../dist/playstationAccessory");

function createHarness(status, failures = {}) {
  const calls = [];
  const errors = [];

  const connection = {
    async standby() {
      calls.push(["standby"]);
      if (failures.standby) {
        throw failures.standby;
      }
    },

    async close() {
      calls.push(["close"]);
      if (failures.close) {
        throw failures.close;
      }
    },
  };

  const device = {
    async wake() {
      calls.push(["wake"]);
      if (failures.wake) {
        throw failures.wake;
      }
    },

    async openConnection(...args) {
      calls.push(["openConnection", ...args]);
      if (failures.openConnection) {
        throw failures.openConnection;
      }
      return connection;
    },
  };

  const accessory = Object.create(
    PlaystationAccessory.prototype
  );

  accessory.deviceInformation = { status };
  accessory.lockSetOn = false;
  accessory.lockUpdate = false;
  accessory.kLockTimeout = 20000;

  accessory.log = {
    debug() {},
    info() {},
    error(message) {
      errors.push(message);
    },
  };

  accessory.discoverDevice = async () => device;
  accessory.notifyCharacteristicsUpdate = () => {
    calls.push(["notify"]);
  };

  const originalReleaseLocks = accessory.releaseLocks.bind(
    accessory
  );

  let complete;

  const completion = new Promise((resolve) => {
    complete = resolve;
  });

  accessory.releaseLocks = () => {
    originalReleaseLocks();
    complete();
  };

  async function request(value) {
    await accessory.setOn(value);
    await completion;
  }

  return { accessory, calls, errors, request };
}

test("wake does not open a Remote Play connection",
  { timeout: 5000 }, async () => {
    const h = createHarness(DeviceStatus.STANDBY);

    await h.request(1);

    assert.deepEqual(h.calls, [["wake"]]);
  }
);

test("standby opens a connection with explicit standby intent",
  { timeout: 5000 }, async () => {
    const h = createHarness(DeviceStatus.AWAKE);

    await h.request(0);

    assert.deepEqual(h.calls[0], [
      "openConnection",
      { intent: ConnectionIntent.STANDBY },
    ]);
  }
);

test("successful standby closes the connection",
  { timeout: 5000 }, async () => {
    const h = createHarness(DeviceStatus.AWAKE);

    await h.request(0);

    assert.deepEqual(h.calls.map(([name]) => name), [
      "openConnection",
      "standby",
      "close",
    ]);
  }
);

test("failed standby still closes the connection",
  { timeout: 5000 }, async () => {
    const h = createHarness(DeviceStatus.AWAKE, {
      standby: new Error("standby failed"),
    });

    await h.request(0);

    assert.deepEqual(h.calls.map(([name]) => name), [
      "openConnection",
      "standby",
      "close",
    ]);

    assert.deepEqual(h.errors, ["standby failed"]);
  }
);

test("failed connection establishment releases locks",
  { timeout: 5000 }, async () => {
    const h = createHarness(DeviceStatus.AWAKE, {
      openConnection: new Error("connection failed"),
    });

    await h.request(0);

    assert.equal(h.accessory.lockSetOn, false);
    assert.equal(h.accessory.lockUpdate, false);
    assert.deepEqual(h.errors, ["connection failed"]);
    assert.deepEqual(h.calls.map(([name]) => name), [
      "openConnection",
    ]);
  }
);

test("already awake does not issue a power command",
  { timeout: 5000 }, async () => {
    const h = createHarness(DeviceStatus.AWAKE);

    await h.request(1);

    assert.deepEqual(h.calls, [["notify"]]);
  }
);

test("already in standby does not issue a power command",
  { timeout: 5000 }, async () => {
    const h = createHarness(DeviceStatus.STANDBY);

    await h.request(0);

    assert.deepEqual(h.calls, [["notify"]]);
  }
);

test("failed standby releases command and polling locks",
  { timeout: 5000 }, async () => {
    const h = createHarness(DeviceStatus.AWAKE, {
      standby: new Error("standby failed"),
    });

    await h.request(0);

    assert.equal(h.accessory.lockSetOn, false);
    assert.equal(h.accessory.lockUpdate, false);
    assert.deepEqual(h.errors, ["standby failed"]);
  }
);
