# Planta on Umbrel

The app uses the PostgreSQL that already runs on the Umbrel, with a database and a role of its own. Photos and PDFs are files in the data folder of the app.

## Install

1. Install Planta from the store. It waits until its database exists.
2. Copy the password of the app. Umbrel shows it when the app opens for the first time, and later in the menu of the app.
3. Make the database once. Open a terminal on the Umbrel, and write that password in place of `APP_PASSWORD`:

   ```
   docker exec -i postgresql psql -U postgres <<'SQL'
   CREATE ROLE planta LOGIN PASSWORD 'APP_PASSWORD';
   CREATE DATABASE planta OWNER planta;
   REVOKE CONNECT ON DATABASE planta FROM PUBLIC;
   SQL
   ```

   In pgAdmin, run the three lines one at a time. `CREATE DATABASE` does not work together with others.
4. Open `http://umbrel.local:8715`. The server finds the database within 30 seconds.
5. Make the first account. The code is the same password of the app.

Planta never needs the password of the database administrator.

## Without a connection

A page that is open goes on working without a connection, and joins the changes later.

At `http://umbrel.local:8715` a **closed** page does not open again without a connection. Browsers allow that only on an address with `https`. For the phone, put Planta behind an address with `https`, for example with Tailscale or a Cloudflare tunnel. A tunnel makes the login page public, so protect it with an access rule too.

Data belongs to one address. Choose the address before you begin. After a change of address, sign in again and open the shared home there.

## Backup

Two parts belong together: the database `planta` and the folder `data` of the app. The export in the home menu is a third way, and it holds everything in one file.

```
docker exec postgresql pg_dump -U postgres planta > planta.sql
```

After a restore, the devices bring back what is newer on them.

The server also keeps the last 50 versions of each home. The dialog *Shared home* downloads them.

## A new version

1. Change the version in `package.json` and in `zambon-planta/umbrel-app.yml`, and run `npm run check`.
2. Push a tag such as `v1.2.1`. The release workflow builds the image and writes the digest in its summary.
3. Put the version and the digest in `zambon-planta/docker-compose.yml`.
4. Copy the folder `zambon-planta` to the store.
