# SchoolHub desktop development

Production releases come from `main`. See the
[production versioning runbook](../../docs/runbooks/production-versioning.md)
for Windows setup builds, signed updates and release tags.

## Quick start: build and run the Windows executable

Use PowerShell from the repository root. Install Node.js 22 or later, pnpm
12.31.0, stable Rust with the `x86_64-pc-windows-msvc` target, Visual Studio
Build Tools with **Desktop development with C++**, WebView2 Runtime, Perl and
NASM. See the [Tauri Windows prerequisites][tauri-prereqs].

Install the workspace dependencies and choose the API origin that this
executable will use. The API origin must be bare HTTPS in production, without
`/api`; for a local debug executable, use `http://127.0.0.1:3001`.

```powershell
# Run from D:\Projects\schoolhub
pnpm install --frozen-lockfile --filter '@schoolhub/web...'
rustup target add x86_64-pc-windows-msvc

# Production executable: replace this with your deployed HTTPS API origin.
$env:SCHOOLHUB_API_ORIGIN = 'https://api.your-domain.com'
Set-Location apps/desktop
pnpm run build:windows
if ($LASTEXITCODE -ne 0) { throw 'Desktop executable build failed.' }
```

The build prints the full path to the standalone `.exe`. With the current
version (`0.1.0`), it is:

```powershell
.\src-tauri\target\x86_64-pc-windows-msvc\release\schoolHub-v0.1.0.exe
```

To run the newest version without editing the version in the command:

```powershell
$exe = Get-ChildItem .\src-tauri\target\x86_64-pc-windows-msvc\release\schoolHub-v*.exe |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $exe) { throw 'Build the executable first.' }
& $exe.FullName
```

The build script rebuilds the shared package and desktop frontend, then
compiles the Windows x64 Tauri shell. It creates a standalone executable; it
does not create an installer.

## Automated checks

Run these from the repository root before a release:

```powershell
pnpm --filter @schoolhub/desktop check
pnpm --filter @schoolhub/desktop test
pnpm --filter @schoolhub/web typecheck
pnpm --filter @schoolhub/web build
pnpm --filter @schoolhub/web build:desktop
```

Run the native Rust tests from the repository root as well:

```powershell
Set-Location apps/desktop/src-tauri
cargo test --locked --lib
Set-Location ../../..
```

`@schoolhub/desktop test` runs the isolated outbox spike tests. The Rust
command covers the native HTTP, saved-session, Windows credential-store and
SQLCipher tests. These automated checks do not replace launching the built
executable against a real API.

The web and desktop outputs are separate (`dist` / `dist-desktop`). The desktop
build checks that it includes every non-SuperAdmin route, including the public
school application form. All school portals are served from the same workspace
components. Select the school before opening `/apply`; admissions staff can also
copy the public application link from the desktop workspace. For deployments using another web domain, set
`VITE_SCHOOLHUB_WEB_DOMAIN` to the tenant root domain before building. Native
imports stay inside `apps/web/src/lib/platform/desktop/`.

### Generate the Windows setup installer

Keep the same PowerShell session open in `apps/desktop` and run the build with
NSIS bundling enabled:

```powershell
pnpm dlx '@tauri-apps/cli@2.12.6' build --ci --features shell --target x86_64-pc-windows-msvc -- --locked
Get-ChildItem '.\src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\*-setup.exe'
```

Run the generated `*-setup.exe` to install SchoolHub. Local builds are for
installation testing. Use the [production versioning runbook][release-guide]
to build and publish the signed updater artifacts for school installations.

### Build and test against a local API

Start PostgreSQL and run these commands in the first PowerShell window from the
repository root. `pnpm db:deploy` applies pending migrations without resetting
the local database; use the same `.env` as the API.

```powershell
pnpm db:deploy
pnpm --filter @schoolhub/api dev
```

Wait for the API to report ready, then use this second PowerShell window from
the repository root to build and launch a debug executable:

```powershell
$env:SCHOOLHUB_API_ORIGIN = 'http://127.0.0.1:3001'
Set-Location apps/desktop
pnpm run build:windows --debug
if ($LASTEXITCODE -ne 0) { throw 'Debug executable build failed.' }
$exe = Get-ChildItem .\src-tauri\target\x86_64-pc-windows-msvc\debug\schoolHub-v*.exe |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $exe) { throw 'Debug executable was not created.' }
& $exe.FullName
```

The debug executable talks directly to the local API. Confirm it with:

```powershell
curl.exe --noproxy "*" -i http://127.0.0.1:3001/api/health/ready
```

For the manual smoke test, select a school, sign in with a school account,
complete 2FA if enabled, then navigate through the pages available to that
role. Check one representative read and write workflow, upload and download a
file, print a report, and sign out. Repeat with accounts for other school
roles when checking role-specific pages. SuperAdmin pages are intentionally
not included in the desktop app.

### Build from Git Bash on Windows

If Tauri reports `cargo metadata ... program not found`, Git Bash may have
been opened before Rust was installed. Restart the app hosting the terminal
and run `cargo --version`. If Cargo is still missing, add the Rustup bin folder
to this shell's PATH. These commands start from `apps/desktop` with the local API
listening on port 3001.

```bash
export PATH="$(cygpath -u "$USERPROFILE")/.cargo/bin:$PATH"
hash -r
cargo --version
cargo metadata --manifest-path src-tauri/Cargo.toml --no-deps --format-version 1 > /dev/null

export SCHOOLHUB_API_ORIGIN=http://127.0.0.1:3001
pnpm.cmd run build:windows --debug
./src-tauri/target/x86_64-pc-windows-msvc/debug/schoolHub-v0.1.0.exe
```

To enter the desktop folder from the repository root, run `cd apps/desktop`.
From inside `apps`, run `cd desktop`. Git Bash uses forward slashes for these
paths and `export` to pass the API origin to Tauri and Cargo.

If `openssl-sys` reports `Can't locate Locale/Maketext/Simple.pm` and prints
module paths under `/usr/share/perl5`, it picked Git Bash's Perl. Point
OpenSSL at Strawberry Perl and verify the module before retrying the build.
Use the actual Strawberry Perl path from `where.exe perl` if it differs
from the example.

```bash
export OPENSSL_SRC_PERL='C:/Strawberry/perl/bin/perl.exe'
"$OPENSSL_SRC_PERL" -MLocale::Maketext::Simple -e 'print "Perl module OK\n"'
```

Keep the same shell open and rerun the build command. If the module check
fails with Strawberry Perl itself, repair the installation or install the
missing module using Strawberry Perl's CPAN client.

[tauri-prereqs]: https://v2.tauri.app/start/prerequisites/#windows
[release-guide]: ../../docs/runbooks/production-versioning.md

## Sign in and test

At launch, select the school code and sign in online. Rust handles the HTTP
connection, bearer token and short-lived 2FA cookie jar. Redirects and
SuperAdmin access are refused. On Windows, sign-in can optionally be saved in
Windows Credential Manager. Choose **Use saved sign-in** to validate the stored
credential online; **Forget saved sign-in** removes only that account's saved
credential. Passwords and 2FA challenge cookies are never saved. Other
operating systems do not have a saved-credential backend in this release.

The server enforces desktop session channels, subscription entitlements and a
minimum client version. Apply the session-channel database migration before
deploying the API, and enable desktop access on the school's plan or subscription
in SuperAdmin. Table reports print from the active desktop window. Use the
manual smoke test above to check print preview, file downloads and uploads on
the target Windows installation.

For development with an installed Tauri CLI, use `cargo tauri dev --features
shell` from this directory. Its frontend hook runs `dev:desktop`; debug builds
use loopback HTTP unless SCHOOLHUB_API_ORIGIN is set.

### Check the local API if sign-in cannot connect

The debug executable talks directly to the NestJS API. Start the API from the
repository root and keep it running alongside PostgreSQL.

```sh
pnpm --filter @schoolhub/api dev
```

From another terminal, check the API used by the desktop build.

```sh
curl.exe --noproxy "*" -i http://127.0.0.1:3001/api/health/ready
```

HTTP 200 with `"status":"ready"` confirms both the API and database are reachable.
Connection refusal means the API is stopped or listening on another port.
HTTP 503 means the API is running but its database check failed. Check the API
terminal for the startup or database error. If the port differs from the build's
`SCHOOLHUB_API_ORIGIN`, rebuild with the API's actual origin.

### Apply the local database migrations before signing in

If the API log reports Prisma `P2022` for `sessions.clientPlatform`, the API
can reach PostgreSQL but its schema is behind. Stop the local API, leave
PostgreSQL running, and apply the checked-in migrations from the repository
root using the same local `.env` as the API.

```sh
pnpm db:deploy
pnpm --filter @schoolhub/api dev
```

This applies pending migrations without resetting the database. Restart the
desktop sign-in after the API finishes starting.

## Native tests

From the repository root:

```sh
cd apps/desktop/src-tauri
cargo test --locked --lib
```

## Isolated feasibility experiments

From the repository root:

```sh
node apps/desktop/spike/check-config.mjs
node apps/desktop/spike/check-boundaries.mjs
node --test apps/desktop/spike/*.test.mjs
```

The outbox experiment uses plain SQLite, synthetic data and a synthetic server
model. Its 100 seeded child-process terminations test commit/retry boundaries;
it does not prove encrypted-store or real API crash safety. Separate Rust tests
cover native saved-session isolation and revocation, Windows credential storage, SQLCipher reopen, wrong-key handling and atomic outbox rollback,
plus native HTTP/cookie/header/token boundaries using a local fixture.

To exercise the candidate serialized cursor, install `psql` and use a disposable
PostgreSQL 16 database:

```sh
export DESKTOP_SPIKE_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/schoolhub_desktop_spike
python3 apps/desktop/spike/cursor-postgres.py
```

It creates and drops only a uniquely named test schema. The transactional
counter serializes writers so a later version cannot publish ahead of an
uncommitted earlier write. This remains a candidate; production write coverage,
contention, scope changes, pagination and snapshot consistency are unfinished.
