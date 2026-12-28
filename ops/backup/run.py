"""CARDS daily, reconcile and read-only dry-run jobs. Configuration: backup.env.example."""
import fcntl
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
HUB = "https://backup.starikam.org/api/v1/backup"
NAME = re.compile(r"cards-postgres-([0-9]{8}T[0-9]{6})([0-9]{9})?Z")
ENV = os.environ
DELIVERY = {0: "delivered", 10: "accepted", 11: "pending", 20: "administrator-required",
            75: "busy-or-temporary", 1: "check-key-archive-or-Hub-response"}


def number(name, default, maximum=1000000):
    raw = ENV.get(name, str(default))
    if not re.fullmatch("[1-9][0-9]{0,8}", raw) or int(raw) > maximum:
        raise ValueError(name)
    return int(raw)


def run(args, seconds=30):
    # Bound the whole process group, including pipelines started by the Bash tools.
    result = subprocess.run(["timeout", "-k", "5s", str(seconds), *args],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return (75 if result.returncode in (124, 137) else result.returncode), result.stdout.strip()


def create(root):
    project = ENV["CARDS_PROJECT"]
    service = ENV["CARDS_POSTGRES_SERVICE"]
    database = ENV["CARDS_DATABASE"]
    config, env_file = ENV["CARDS_COMPOSE_FILE"], ENV["CARDS_COMPOSE_ENV"]
    if not all(Path(p).is_absolute() and Path(p).is_file() for p in (config, env_file)):
        raise ValueError("Compose paths")
    if not all(re.fullmatch("[a-z0-9][a-z0-9_-]*", v) for v in (service, project)):
        raise ValueError("Compose identity")
    if not re.fullmatch("[a-z_][a-z0-9_]{0,62}", database) or not ENV["AGE_RECIPIENT"].startswith("age1"):
        raise ValueError("database or recipient")
    rc, value = run(["docker", "compose", "-f", config, "--env-file", env_file,
                     "-p", project, "ps", "--status", "running", "-q", service])
    if rc or not re.fullmatch(b"[0-9a-f]{64}", value):
        raise ValueError("expected one running PostgreSQL service")
    container = value.decode()
    fmt = ('{{index .Config.Labels "com.docker.compose.project"}} '
           '{{index .Config.Labels "com.docker.compose.service"}} {{.State.Health.Status}}')
    rc, labels = run(["docker", "inspect", "--format", fmt, container])
    if rc or labels != f"{project} {service} healthy".encode():
        raise ValueError("Compose labels or health")
    rc, db = run(["docker", "exec", container, "printenv", "POSTGRES_DB"])
    if rc or db != database.encode():
        raise ValueError("PostgreSQL database identity")
    rc, result = run(["bash", HERE / "backup.sh", "--print-name", container, database,
                      root, ENV["AGE_RECIPIENT"]], 7200)
    if rc or not NAME.fullmatch(result.decode()):
        raise ValueError("backup producer")
    return root / result.decode()


def created(path):
    match = NAME.fullmatch(path.name)
    if not match:
        raise ValueError("backup name")
    date = datetime.strptime(match[1], "%Y%m%dT%H%M%S").replace(tzinfo=timezone.utc)
    return int(date.timestamp())


def private(path, directory=False):
    info = path.lstat()
    expected = stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode) and info.st_nlink == 1
    if not expected or info.st_uid != os.geteuid() or info.st_mode & 0o077:
        raise ValueError("ownership or file type")
    return info


@contextmanager
def locked(path):
    info = private(path, directory=True)
    fd = os.open(path, os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if not os.path.samestat(info, os.fstat(fd)):
            raise ValueError("directory replaced")
        yield
    finally:
        os.close(fd)


def inspect_backup(path, verify):
    archive = path / (path.name + ".dump.age")
    sidecar = path / (archive.name + ".sha256")
    metadata = path / "delivery.json"
    files = set(path.iterdir())
    if files not in ({archive, sidecar}, {archive, sidecar, metadata}):
        raise ValueError("unexpected contents")
    size = private(archive).st_size
    if private(sidecar).st_size != len(archive.name) + 67:
        raise ValueError("checksum length")
    checksum = sidecar.read_bytes()
    sha = checksum[:64].decode("ascii")
    if not re.fullmatch("[0-9a-f]{64}", sha) or checksum != f"{sha}  {archive.name}\n".encode():
        raise ValueError("checksum format")
    with archive.open("rb") as stream:
        if size <= 32 or stream.read(32) != b"age-encryption.org/v1\n-> X25519 ":
            raise ValueError("archive format")
        if verify:
            stream.seek(0)
            digest = hashlib.sha256()
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
            if digest.hexdigest() != sha:
                raise ValueError("checksum mismatch")
    if metadata not in files:
        return "local", 0
    if private(metadata).st_size > 4096:
        raise ValueError("oversized metadata")
    data = json.loads(metadata.read_bytes())
    if (not isinstance(data, dict) or data.get("accepted") is not True
            or data.get("base") != HUB or data.get("filename") != archive.name
            or data.get("sha256") != sha or data.get("size") != size
            or type(data.get("duplicate")) is not bool
            or not re.fullmatch("[A-Za-z0-9][A-Za-z0-9_-]{0,127}", data.get("backup_id", ""))):
        raise ValueError("delivery metadata")
    state = data.get("state")
    if state == "delivered":
        confirmed = data.get("confirmed_at", 0)  # Older confirmations have no recorded time.
        if (data.get("status") != "ok" or data.get("queued") is not False
                or type(confirmed) is not int or not 0 <= confirmed <= time.time()):
            raise ValueError("unconfirmed delivery")
        return state, confirmed
    if state not in ("accepted", "pending", "failed"):
        raise ValueError("unknown state")
    return state, 0


def deliver(path, deadline):
    if not Path(ENV.get("BACKUP_HUB_KEY_FILE", "")).is_absolute():
        print("WARNING configure an absolute Backup Hub key file path")
        return 1
    for script in ("upload.sh", "check-delivery.sh"):
        if script == "upload.sh" and (path / "delivery.json").exists():
            continue
        remaining = min(int(deadline - time.monotonic()), number("HUB_TIMEOUT_SECONDS", 300, 3600))
        if remaining < 1:
            return 75
        code, _ = run(["bash", HERE / script, path], remaining)
        if script == "upload.sh" and code in (10, 11):
            continue
        return code if code in DELIVERY else 1


def reconcile(root, jobs, deadline, enabled):
    # Rotate the starting point so a long-lived failure cannot starve later jobs.
    if not enabled:
        jobs = [path for path in jobs if any(path.glob(".hub.*"))]
    cursor = root / ".reconcile-cursor"
    last = ""
    if os.path.lexists(cursor):
        if private(cursor).st_size >= 100:
            raise ValueError("invalid reconciliation cursor")
        last = cursor.read_text()
        if not NAME.fullmatch(last):
            raise ValueError("invalid reconciliation cursor")
    jobs.sort(key=lambda p: (p.name <= last, p.name))
    result = 0
    for path in jobs[:number("RECONCILE_LIMIT", 10, 1000)]:
        if time.monotonic() >= deadline:
            return 75
        with tempfile.NamedTemporaryFile(dir=root, delete=False, mode="w") as temp:
            temp.write(path.name)
        os.replace(temp.name, cursor)
        if any(path.glob(".hub.*")):
            remaining = max(1, int(deadline - time.monotonic()))
            code, _ = run(["bash", HERE / "hub.sh", "--recover", path], remaining)
            if code:
                print(f"{path.name} staging busy or ambiguous; review before retry")
                result = 75 if code == 75 else 1
                continue
            print(f"{path.name} recovered Hub staging")
            try:
                with locked(path):
                    state, _ = inspect_backup(path, verify=False)
            except (OSError, ValueError, TypeError, RecursionError):
                print(f"{path.name} unavailable after staging recovery; review manually")
                result = 1
                continue
            if state in ("delivered", "failed"):
                continue
        if not enabled:
            continue
        code = deliver(path, deadline)
        print(f"{path.name} delivery={DELIVERY[code]}")
        if code and result in (0, 10, 11):
            result = code
    return result


def inventory(root, mode, now, report=True):
    jobs = []
    confirmed = []
    last_delivery = latest = invalid = failed = delayed = busy = 0
    delay = number("DELIVERY_WARN_HOURS", 24) * 3600
    for path in root.iterdir():
        if path.name.startswith(".cards-incomplete."):
            if report:
                print("WARNING incomplete backup staging preserved; review manually")
            continue
        if not path.name.startswith("cards-postgres-"):
            continue
        try:
            stamp = created(path)
            if stamp > now:
                raise ValueError("future timestamp")
            private(path, directory=True)
            if not report and any(path.glob(".hub.*")):
                jobs.append(path)
                continue
            with locked(path):
                state, observed = inspect_backup(path, verify=mode != "reconcile")
        except BlockingIOError:
            busy += 1
            continue
        except (OSError, ValueError, TypeError, RecursionError):
            invalid += 1
            if report:
                print("WARNING invalid or incomplete backup preserved; inspect storage")
            continue
        latest = max(latest, stamp)
        if state == "delivered":
            confirmed.append((stamp, path))
            last_delivery = max(last_delivery, observed)
        else:
            delayed += now - stamp >= delay
            if state == "failed":
                failed += 1
            else:
                jobs.append(path)
    if not report:
        return jobs, confirmed, 0
    if not latest or now - latest >= number("BACKUP_WARN_HOURS", 36) * 3600:
        print("WARNING no recent successful local backup; check daily job")
    if delayed:
        print(f"WARNING prolonged delivery delays={delayed}")
    if failed:
        print(f"WARNING administrator intervention required={failed}")
    observed = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(last_delivery)) if last_delivery else "unknown"
    print(f"outstanding={len(jobs) + failed} invalid={invalid} busy={busy} last_confirmed={observed}")
    return jobs, confirmed, 1 if invalid else 20 if failed else 75 if busy else 0


def retention(confirmed, now, keep, delete):
    cutoff = now - number("RETENTION_DAYS", 7) * 86400
    eligible = removed = 0
    for stamp, path in sorted(confirmed, reverse=True)[keep:]:
        if stamp >= cutoff:
            continue
        eligible += 1
        if not delete:
            print(f"dry-run eligible={path.name}")
            continue
        with locked(path):
            if inspect_backup(path, verify=True)[0] != "delivered":
                continue
            archive = path / (path.name + ".dump.age")
            for item in (archive, path / (archive.name + ".sha256"), path / "delivery.json"):
                item.unlink()
            path.rmdir()
            removed += 1
    print(f"retention eligible={eligible} removed={removed} confirmed_kept={len(confirmed) - removed}")


def main(mode):
    keep = number("MIN_CONFIRMED", 3)
    if keep < 3:
        print("MIN_CONFIRMED must be at least 3")
        return 1
    root = Path(ENV["BACKUP_DIR"])
    if not root.is_absolute() or root.resolve() != root or HERE.parents[1] in (root, *root.parents):
        raise ValueError("unsafe storage directory")
    private(root, directory=True)
    # Separate from backup.sh's destination lock and hub.sh's per-archive locks.
    with open(__file__, "rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | (0 if mode == "daily" else fcntl.LOCK_NB))
        started = time.monotonic()
        disk = shutil.disk_usage(root)
        used = 100 * (disk.total - disk.free) // disk.total
        print(f"disk_used={used}%")
        if used >= number("DISK_WARN_PERCENT", 80, 100):
            print("WARNING disk usage high; provision additional backup space")
        enabled = ENV.get("HUB_ENABLED", "false") == "true"
        code = 0
        if mode == "daily":
            if disk.free < number("MIN_FREE_MIB", 1024) * 1048576:
                print("Backup failed: insufficient free disk space")
                return 1
            path = create(root)
            with locked(path):
                inspect_backup(path, verify=False)
                size = (path / (path.name + ".dump.age")).stat().st_size
            print(f"backup={path.name} bytes={size} duration={time.monotonic()-started:.1f}s")
            if enabled:
                code = deliver(path, time.monotonic() + 1200)
                print(f"delivery={DELIVERY[code]}")
        if mode == "reconcile":
            jobs, _, _ = inventory(root, mode, int(time.time()), report=False)
            code = reconcile(root, jobs, started + number("RECONCILE_SECONDS", 1200, 1350), enabled)
        if not enabled:
            print("Hub disabled; local archives preserved")
        now = int(time.time())
        _, confirmed, status = inventory(root, mode, now)
        if mode == "reconcile":
            return status or code
        delete = False
        if mode == "daily" and ENV.get("DELETE_CONFIRMED") == "true":
            if not enabled:
                print("Deletion skipped: Hub disabled")
            elif code:
                print(f"Deletion skipped: current delivery={DELIVERY[code]}")
            # Daily inventory verifies the archive checksum and delivery metadata under lock.
            elif not any(backup == path for _, backup in confirmed):
                print("Deletion skipped: current backup or delivery unverified")
                code = 1
            else:
                delete = True
        retention(confirmed, now, keep, delete)
        return status or code


if __name__ == "__main__":
    os.umask(0o077)
    if len(sys.argv) != 2 or sys.argv[1] not in ("daily", "reconcile", "dry-run"):
        sys.exit("Usage: run.py daily|reconcile|dry-run")
    try:
        sys.exit(main(sys.argv[1]))
    except BlockingIOError:
        print("Backup job busy; retry later.")
        sys.exit(75)
    except (KeyError, OSError, ValueError, TypeError):
        sys.exit("Backup job failed: check configuration, disk, Compose identity and script permissions.")
