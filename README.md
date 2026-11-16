# Clinic Appointment Manager

The project includes two separate implementations. The web application is the
recommended deployment target: Node.js serves the UI and API, and SQLite stores
users, patients, doctors, and appointments. The JavaFX desktop application is a
separate MySQL client; the two applications do not share data.

## Web application

Requirements: Node.js 22.5 or newer. The app uses the built-in `node:sqlite`
module and has no npm dependencies.

### Start locally

The supplied `clinic.db` is intentionally ignored by Git because it contains
personal patient information. Keep it local and back it up securely. To start
with a new database, set two distinct initial passwords (at least 12
characters), choose a local database path, and start the server:

```powershell
$env:CLINIC_ADMIN_PASSWORD = Read-Host "Initial admin password"
$env:CLINIC_RECEPTION_PASSWORD = Read-Host "Initial receptionist password"
$env:CLINIC_DB_PATH = "$PWD\data\clinic.db"
New-Item -ItemType Directory -Force .\data | Out-Null
npm.cmd start
```

Open <http://localhost:8080>. `PORT` controls the listening port. If no
`CLINIC_DB_PATH` is set, the app uses `clinic.db` in the project directory.
An empty database is initialized with synthetic sample patients and accounts
whose passwords are taken from the two environment variables. New account
passwords are stored using scrypt. Existing SHA-256 password hashes remain
supported for compatibility with the supplied local database.

### Deployment

Deploy the Node.js app to a host that supports a persistent writable volume.
Mount the volume at `/data`, set `CLINIC_DB_PATH=/data/clinic.db`, and configure
`CLINIC_ADMIN_PASSWORD` and `CLINIC_RECEPTION_PASSWORD` as separate host-managed
secrets. Set the start command to `npm start`; the server listens on the host's
`PORT` and binds to `0.0.0.0`. Do not deploy or upload the supplied `clinic.db`.
The app initializes a fresh database with synthetic demo records.
Use a single app instance because login sessions are held in memory.
Initialization passwords are used only when the persistent database has no
users; changing the host secrets later does not change existing account
passwords.

The repository does not include credentials, a hosted database, or a provider
configuration. Add the project to a provider account that offers persistent
volumes before deploying; configure secrets and volume settings in that
provider's dashboard, not in source files.

## JavaFX desktop application (optional)

The desktop version requires JDK 17+, Maven, and MySQL. Run `schema.sql` in
MySQL, configure `CLINIC_DB_URL`, `CLINIC_DB_USER`, and `CLINIC_DB_PASSWORD`,
then run:

```powershell
mvn.cmd javafx:run
```

The schema creates synthetic sample clinic records but does not insert login
credentials. Create users locally with passwords you choose, for example:

```sql
INSERT INTO users (username, password_hash, role)
VALUES ('admin', SHA2('<choose a local password>', 256), 'ADMIN');
```

Do not replace the placeholder with a real password in a committed SQL file.
The desktop and web databases are independent.

## Project layout

- `server.js`: Node.js HTTP server, API, and SQLite initialization.
- `public/`: browser interface and styles.
- `clinic.db`: supplied local database; excluded from Git.
- `schema.sql`: additive MySQL schema for the optional JavaFX version.
- `src/main/java/clinic/`: JavaFX sources.
- `compiled-reference/`: supplied compiled reference files; excluded from Git.
- `target/`: Maven build output; excluded from Git.

Never commit patient data, database files, passwords, API keys, `.env` files,
or deployment secrets. The included sample records are for development only.
