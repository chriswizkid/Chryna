const { randomUUID } = require("node:crypto");
const { getDatabase } = require("../database/mongo");

const LOCK_ID = "chryna-bot-runtime";
const LEASE_MS = 60_000;
const RENEW_INTERVAL_MS = 20_000;

async function acquireRuntimeLock(onLost) {
  const collection = getDatabase().collection("runtime_locks");
  const owner = randomUUID();
  const now = new Date();

  try {
    const result = await collection.findOneAndUpdate(
      {
        _id: LOCK_ID,
        $or: [
          { owner },
          { leaseUntil: { $lte: now } },
          { leaseUntil: { $exists: false } }
        ]
      },
      {
        $set: {
          owner,
          leaseUntil: new Date(now.getTime() + LEASE_MS),
          updatedAt: now
        }
      },
      { upsert: true, returnDocument: "after" }
    );

    const document = result?.value || result;
    if (!document || document.owner !== owner) {
      throw new Error("Could not verify ownership of the Chryna runtime lock.");
    }
  } catch (error) {
    if (error?.code === 11000) {
      throw new Error("Another Chryna bot instance already holds the runtime lock.");
    }
    throw error;
  }

  console.log("[Chryna] Acquired the single-instance runtime lock.");
  let released = false;
  let lost = false;

  const heartbeat = setInterval(async () => {
    if (released || lost) return;
    try {
      const result = await collection.updateOne(
        { _id: LOCK_ID, owner },
        {
          $set: {
            leaseUntil: new Date(Date.now() + LEASE_MS),
            updatedAt: new Date()
          }
        }
      );

      if (result.matchedCount !== 1) {
        lost = true;
        clearInterval(heartbeat);
        console.error("[Chryna] Runtime lock ownership was lost. Stopping this instance.");
        if (typeof onLost === "function") await onLost();
      }
    } catch (error) {
      // A temporary database/network failure is not proof that another instance owns the lock.
      console.error("[Chryna] Runtime lock heartbeat failed; will retry:", error.message);
    }
  }, RENEW_INTERVAL_MS);

  heartbeat.unref?.();

  return async function releaseRuntimeLock() {
    if (released) return;
    released = true;
    clearInterval(heartbeat);
    await collection.deleteOne({ _id: LOCK_ID, owner }).catch((error) => {
      console.error("[Chryna] Could not release runtime lock cleanly:", error.message);
    });
    console.log("[Chryna] Released the runtime lock.");
  };
}

module.exports = { acquireRuntimeLock };
