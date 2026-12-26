const assert = require("node:assert/strict");
const test = require("node:test");

const { ConnectionIntent } = require("playactor/dist/device/model");
const { DeviceStatus } = require("playactor/dist/discovery/model");
const { PlaystationAccessory } = require("../dist/playstationAccessory");

function createHarness(status, failures = {}) {
  const calls = [];
  const errors = [];

  const connection = {
    async startTitleId(id) {
      calls.push(["startTitleId", id]);
      if (failures.startTitleId) throw failures.startTitleId;
    },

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

  async function requestTitle() {
    accessory.deviceInformation.extras = {};
    accessory.titleIDs = ["CUSAXXXXXX", "CUSA12345"];
    await accessory.setTitleSwitchState(1);
    await completion;
  }

  return { accessory, calls, errors, request, requestTitle };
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

for (const [scenario, failures, expectedErrors] of [
  ["success", {}, []],
  ["launch failure", { startTitleId: new Error("launch failed") }, ["launch failed"]],
  [
    "launch and close failures",
    { startTitleId: new Error("launch failed"), close: new Error("close failed") },
    ["launch failed", "close failed"],
  ],
]) {
  test(`title switch closes once and releases locks on ${scenario}`,
    { timeout: 5000 }, async () => {
      const h = createHarness(DeviceStatus.AWAKE, failures);
      await h.requestTitle();

      assert.deepEqual(h.calls, [
        ["openConnection"],
        ["startTitleId", "CUSA12345"],
        ["close"],
      ]);
      assert.deepEqual(h.errors, expectedErrors);
      assert.equal(h.accessory.lockSetOn, false);
      assert.equal(h.accessory.lockUpdate, false);
    }
  );
}
