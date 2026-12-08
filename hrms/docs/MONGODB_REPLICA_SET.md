# Turning on MongoDB transactions (single-node replica set)

The backend uses MongoDB transactions for changes that touch several collections at once (for example approving a shift
change). Transactions need a **replica set**. The local MongoDB in this project is a **standalone** server, so today the
backend runs those changes as ordered steps that are safe to repeat instead. Nothing is broken without a replica set; this
only makes those changes all-or-nothing.

The backend never changes your MongoDB configuration. These steps are for you to run, when you choose.

## Before you start

- Take a backup: `mongodump --db buvvas_hrms --out C:\backup\buvvas_hrms-before-replset`
- You need an **Administrator** PowerShell. Plan a short downtime: MongoDB restarts.

## Steps (Windows service install)

1. Find the config file. It is usually `C:\Program Files\MongoDB\Server\<version>\bin\mongod.cfg`.
2. Open it as Administrator and add (or edit) the `replication` section:

   ```yaml
   replication:
     replSetName: rs0
   ```

3. Restart MongoDB:

   ```powershell
   net stop MongoDB
   net start MongoDB
   ```

4. Start the replica set once (only the first time):

   ```powershell
   mongosh --eval "rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] })"
   ```

   Wait a few seconds, then check that it says `PRIMARY`: `mongosh --eval "rs.status().members[0].stateStr"`

5. Update `MONGODB_URI` in `backend/.env` to name the replica set:

   ```
   MONGODB_URI=mongodb://localhost:27017/buvvas_hrms?replicaSet=rs0
   ```

6. Restart the backend (`npm run dev`). It detects the replica set on its own and starts using transactions.

## Undo

Remove the `replication` section, restart MongoDB, and take `?replicaSet=rs0` out of `MONGODB_URI`. Your data is untouched
either way.
